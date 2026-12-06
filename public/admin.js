const $ = (id) => document.getElementById(id);
let pending = null;

async function api(url, method = 'GET', body) {
  const res = await fetch(url, { method, headers: { 'X-Booth': '1', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  if (!res.ok) { alert(`Gagal (${res.status}). File mungkin terlalu besar.`); throw new Error(res.status); }
  return res.json();
}
const readFile = (file) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(file); });

// cari area transparan pada gambar: setiap area menjadi satu slot foto
function findSlots(img) {
  const w = img.width, h = img.height;
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  const data = x.getImageData(0, 0, w, h).data;
  const seen = new Uint8Array(w * h);
  const empty = (i) => data[i * 4 + 3] < 40;
  const slots = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || !empty(start)) continue;
    let minX = w, minY = h, maxX = 0, maxY = 0, size = 0;
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop(), px = i % w, py = (i / w) | 0;
      size++;
      minX = Math.min(minX, px); maxX = Math.max(maxX, px);
      minY = Math.min(minY, py); maxY = Math.max(maxY, py);
      for (const n of [px > 0 ? i - 1 : -1, px < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (n >= 0 && n < w * h && !seen[n] && empty(n)) { seen[n] = 1; stack.push(n); }
      }
    }
    if (size > w * h * 0.02) slots.push({ x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 });
  }
  // urut per baris, lalu kiri ke kanan
  return slots.sort((a, b) => (Math.abs(a.y - b.y) > Math.min(a.h, b.h) / 2 ? a.y - b.y : a.x - b.x));
}

async function readFrame(file) {
  const image = await readFile(file);
  const img = new Image();
  img.src = image;
  await img.decode();
  return { img, image, width: img.width, height: img.height, slots: findSlots(img) };
}

// banyak file: deteksi dan tambahkan satu per satu, lalu tampilkan ringkasannya
async function addMany(files) {
  const report = [];
  $('preview').width = 0;
  for (const [i, file] of files.entries()) {
    $('found').textContent = `Memproses ${i + 1} dari ${files.length}: ${file.name}`;
    const name = file.name.replace(/\.png$/i, '');
    try {
      const { img, ...frame } = await readFrame(file);
      if (!frame.slots.length) { report.push(`✖ ${name}: tidak ada kotak transparan, dilewati`); continue; }
      await api('/api/frames', 'POST', { ...frame, name });
      report.push(`✔ ${name}: ${frame.slots.length} foto`);
    } catch (e) { console.error(e); report.push(`✖ ${name}: gagal`); }
  }
  $('frameFile').value = '';
  $('found').textContent = report.join('\n');
  refresh();
}

$('frameFile').onchange = async () => {
  const files = [...$('frameFile').files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const file = files[0];
  pending = null; $('addFrame').disabled = true;
  if (!file) return;
  if (files.length > 1) return addMany(files);
  const { img, image, slots } = await readFrame(file);
  const p = $('preview');
  p.width = img.width; p.height = img.height;
  const x = p.getContext('2d');
  x.drawImage(img, 0, 0);
  x.font = `bold ${img.width / 10}px Georgia`;
  slots.forEach((s, i) => {
    x.fillStyle = '#2f6f6a99'; x.fillRect(s.x, s.y, s.w, s.h);
    x.fillStyle = '#fff'; x.fillText(i + 1, s.x + s.w / 2, s.y + s.h / 2);
  });
  $('found').textContent = slots.length ? `Terdeteksi ${slots.length} slot foto.` : 'Tidak ada area transparan. Pastikan PNG punya lubang transparan.';
  if (slots.length) { pending = { image, width: img.width, height: img.height, slots }; $('addFrame').disabled = false; }
};

$('addFrame').onclick = async () => {
  await api('/api/frames', 'POST', { ...pending, name: $('frameName').value });
  $('frameName').value = $('frameFile').value = ''; $('found').textContent = 'Desain ditambahkan.';
  $('preview').width = 0; $('addFrame').disabled = true;
  refresh();
};

$('stickerFile').onchange = async () => {
  for (const f of $('stickerFile').files) await api('/api/stickers', 'POST', { image: await readFile(f) });
  $('stickerFile').value = '';
  refresh();
};

function list(box, kind, items) {
  box.textContent = '';
  for (const item of items) {
    const card = Object.assign(document.createElement('div'), { className: 'pick' });
    const img = Object.assign(document.createElement('img'), { src: item.url, alt: item.name || 'stiker' });
    img.style.cssText = 'max-width:100%;max-height:160px';
    const del = Object.assign(document.createElement('button'), { textContent: 'Hapus' });
    del.onclick = async () => { if (confirm('Hapus?')) { await api(`/api/${kind}/${item.id}`, 'DELETE'); refresh(); } };
    card.append(img, Object.assign(document.createElement('div'), { textContent: item.name || '' }), del);
    box.append(card);
  }
}
async function refresh() {
  const c = await api('/api/config');
  for (const k of ['name', 'minutes', 'countdown']) $('form').elements[k].value = c.settings[k];
  const select = $('form').elements.ip;
  select.replaceChildren(new Option('Otomatis', ''), ...c.addresses.map((a) => new Option(`${a.name}: ${a.ip}`, a.ip)));
  select.value = c.addresses.some((a) => a.ip === c.settings.ip) ? c.settings.ip : '';
  $('qrInfo').textContent = `QR sekarang memakai alamat ${c.qrIp}`;
  list($('frames'), 'frames', c.frames);
  list($('stickers'), 'stickers', c.stickers);
}
$('form').onsubmit = async (e) => {
  e.preventDefault();
  await api('/api/settings', 'POST', Object.fromEntries(new FormData($('form'))));
  alert('Tersimpan');
  refresh();
};
refresh();
