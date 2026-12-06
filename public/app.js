const $ = (id) => document.getElementById(id);
const FILTERS = [
  ['Asli', 'none'], ['Hitam putih', 'grayscale(1) contrast(1.1)'], ['Sepia', 'sepia(.85)'],
  ['Pudar 70an', 'sepia(.35) saturate(1.3) contrast(.9) brightness(1.08)'], ['Hangat', 'sepia(.2) saturate(1.5)'],
  ['Noir', 'grayscale(1) contrast(1.6) brightness(.9)'],
];
const CLIP_SECONDS = 3; // lama video live yang direkam setelah foto dijepret
let config, stream, S = null, tick;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const show = (id) => document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('on', s.id === id));
const loadImage = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
const blobOf = (canvas) => new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.93));
const makeCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
function button(label, onClick, cls = '') {
  const b = Object.assign(document.createElement('button'), { textContent: label, className: cls, onclick: onClick });
  return b;
}
async function api(url, options = {}) {
  const res = await fetch(url, { ...options, headers: { 'X-Booth': '1', ...options.headers } });
  if (!res.ok) throw new Error(`Server menolak (${res.status})`);
  return res.json();
}

// ---------- gambar strip ----------
function cover(ctx, src, sw, sh, r, mirror) {
  const scale = Math.max(r.w / sw, r.h / sh);
  const cw = r.w / scale, ch = r.h / scale;
  ctx.save();
  ctx.translate(r.x + r.w / 2, r.y + r.h / 2);
  if (mirror) ctx.scale(-1, 1);
  ctx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, -r.w / 2, -r.h / 2, r.w, r.h);
  ctx.restore();
}

// sources[i] = foto (canvas) atau video untuk slot ke-i
function compose(ctx, t, sources, filter, stickers, overlay) {
  ctx.fillStyle = t.bg || '#fff';
  ctx.fillRect(0, 0, t.width, t.height);
  t.slots.forEach((slot, i) => {
    const src = sources[i];
    if (!src) { ctx.fillStyle = '#8886'; ctx.fillRect(slot.x, slot.y, slot.w, slot.h); return; }
    const isVideo = src instanceof HTMLVideoElement;
    ctx.filter = filter;
    cover(ctx, src, isVideo ? src.videoWidth || 1 : src.width, isVideo ? src.videoHeight || 1 : src.height, slot, isVideo);
    ctx.filter = 'none';
  });
  if (overlay) ctx.drawImage(overlay, 0, 0, t.width, t.height);
  for (const s of stickers) {
    const h = s.size * s.img.height / s.img.width;
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.rot);
    ctx.drawImage(s.img, -s.size / 2, -h / 2, s.size, h);
    ctx.restore();
  }
}

// ---------- stiker bawaan ----------
function badge(text, color) {
  const c = makeCanvas(300, 140), x = c.getContext('2d');
  x.fillStyle = color; x.beginPath(); x.roundRect(6, 6, 288, 128, 30); x.fill();
  x.strokeStyle = '#fff3da'; x.lineWidth = 8; x.stroke();
  x.fillStyle = '#fff3da'; x.font = 'italic bold 56px Georgia'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 150, 72, 260);
  return c.toDataURL();
}
function emoji(char) {
  const c = makeCanvas(160, 160), x = c.getContext('2d');
  x.font = '120px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(char, 80, 90);
  return c.toDataURL();
}
const builtinStickers = () => [
  badge('GROOVY', '#b5472f'), badge('BESTIE', '#2f6f6a'), badge('SMILE!', '#d99a2b'),
  ...['⭐', '❤️', '🌼', '🕶️', '👑', '🎀', '📼', '✨'].map(emoji),
];

// ---------- alur sesi ----------
async function loadConfig() {
  config = await api('/api/config');
  document.title = $('title').textContent = config.settings.name;
  $('info').textContent = `1 sesi = ${config.settings.minutes} menit`;
}

async function startCamera() {
  if (stream?.active) return;
  stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 }, facingMode: 'user' }, audio: false });
  $('video').srcObject = stream;
  await $('video').play();
}

$('start').onclick = () => {
  $('whoForm').reset();
  $('whoError').textContent = '';
  show('who');
  $('whoForm').elements.nama.focus();
};
$('whoCancel').onclick = () => show('home');

$('whoForm').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('whoForm').elements.nama.value.trim();
  const phone = $('whoForm').elements.telp.value.replace(/\D/g, '');
  if (!/[\p{L}\p{N}]/u.test(name)) return ($('whoError').textContent = 'Nama belum diisi.');
  if (phone.length < 8 || phone.length > 15) return ($('whoError').textContent = 'Nomor telepon harus 8 sampai 15 angka.');
  const submit = e.submitter;
  if (submit) submit.disabled = true;
  try { await loadConfig(); await startCamera(); }
  catch (err) { return alert('Kamera atau server bermasalah: ' + err.message); }
  finally { if (submit) submit.disabled = false; }
  S = { name, phone, shots: [], clips: [], stickers: [], filter: 'none', selected: null, active: 0, busy: false };
  const box = $('templates');
  box.textContent = '';
  let n = 0, group;
  const frames = [...(config.frames.length ? config.frames : BUILTIN)].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  for (const t of frames) {
    const card = Object.assign(document.createElement('div'), { className: 'pick' });
    const c = makeCanvas(t.width, t.height);
    const overlay = t.url ? await loadImage(t.url) : null;
    compose(c.getContext('2d'), t, [], 'none', [], overlay);
    card.append(c, Object.assign(document.createElement('div'), { textContent: `${t.name} (${t.slots.length} foto)` }));
    card.onclick = () => { if (!swiped) chooseTemplate(t, overlay); };
    if (n++ % 3 === 0) box.append(group = Object.assign(document.createElement('div'), { className: 'page' }));
    group.append(card);
  }
  goPage(0);
  show('choose');
};
$('cancel').onclick = reset;

// geser (sentuh atau tarik mouse): 3 frame per halaman
let page = 0, swipeX = null, swiped = false;
function goPage(n) {
  const total = $('templates').children.length;
  page = Math.min(total - 1, Math.max(0, n));
  $('templates').style.transform = `translateX(${-100 * page}%)`;
  $('pageInfo').textContent = `${page + 1} / ${total}`;
  $('prevPage').disabled = page === 0;
  $('nextPage').disabled = page === total - 1;
}
$('prevPage').onclick = () => goPage(page - 1);
$('nextPage').onclick = () => goPage(page + 1);
$('viewport').onpointerdown = (e) => { swipeX = e.clientX; swiped = false; };
window.addEventListener('pointerup', (e) => {
  if (swipeX === null) return;
  const moved = e.clientX - swipeX;
  swipeX = null;
  if (Math.abs(moved) > 40) { swiped = true; goPage(page + (moved < 0 ? 1 : -1)); }
});
window.addEventListener('pointercancel', () => { swipeX = null; });

function chooseTemplate(t, overlay) {
  S.t = t; S.overlay = overlay;
  S.deadline = Date.now() + config.settings.minutes * 60000;
  $('timer').style.display = 'block';
  clearInterval(tick);
  tick = setInterval(updateTimer, 250);
  updateTimer();
  selectSlot(0);
  show('shoot');
}

function updateTimer() {
  const left = Math.max(0, Math.ceil((S.deadline - Date.now()) / 1000));
  $('timer').textContent = `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  $('timer').classList.toggle('low', left <= 30);
  if (left === 0 && !S.busy) timeUp();
}
function timeUp() {
  if (!S.shots.some(Boolean)) return reset();
  finish();
}

function selectSlot(i) {
  S.active = i;
  const slot = S.t.slots[i];
  const cam = $('cam');
  cam.style.aspectRatio = `${slot.w} / ${slot.h}`;
  cam.style.width = `min(760px, 100%, calc(62vh * ${slot.w / slot.h}))`;
  $('shotLabel').textContent = `Foto ${i + 1} dari ${S.t.slots.length}`;
  $('snap').textContent = S.shots[i] ? '↺ Ulangi foto ini' : '📷 Ambil foto';
  $('next').disabled = S.t.slots.some((_, n) => !S.shots[n]);
}

// strip di samping kamera: slot yang sedang difoto menampilkan kamera langsung
function drawStripLive() {
  const c = $('stripLive'), t = S.t;
  if (c.width !== t.width || c.height !== t.height) { c.width = t.width; c.height = t.height; }
  const x = c.getContext('2d');
  const sources = t.slots.map((_, i) => (i === S.active && (S.busy || !S.shots[i]) ? $('video') : S.shots[i]));
  compose(x, t, sources, 'none', [], S.overlay);
  const a = t.slots[S.active];
  x.strokeStyle = '#ffcc33'; x.lineWidth = t.width * 0.02;
  x.strokeRect(a.x, a.y, a.w, a.h);
}
$('stripLive').onclick = (e) => {
  if (S.busy) return;
  const p = point(e, $('stripLive'));
  const i = S.t.slots.findIndex((s) => p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y <= s.y + s.h);
  if (i >= 0) selectSlot(i);
};

// rekaman tiap slot sebagai video yang berputar
const loadPlayers = (session) => Promise.all(session.t.slots.map(async (_, i) => {
  const clip = session.clips[i];
  if (!clip) return null;
  const v = Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true, src: URL.createObjectURL(clip) });
  try {
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = no; });
    await v.play();
    return v;
  } catch (e) { console.error(e); return null; }
}));
const releasePlayers = (players) => players?.forEach((v) => { if (v) { v.pause(); URL.revokeObjectURL(v.src); } });
const withPhotos = (session, players) => session.t.slots.map((_, i) => players[i] || session.shots[i]);

function drawLiveEdit() {
  if (!S.players) return;
  const c = $('liveEdit'), t = S.t;
  const w = Math.round(t.width / 2), h = Math.round(t.height / 2);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const x = c.getContext('2d');
  x.setTransform(w / t.width, 0, 0, h / t.height, 0, 0);
  compose(x, t, withPhotos(S, S.players), S.filter, S.stickers, S.overlay);
}

setInterval(() => {
  if (!S?.t) return;
  if ($('shoot').classList.contains('on')) drawStripLive();
  else if ($('decorate').classList.contains('on')) drawLiveEdit();
}, 50);

function recorder(source, chunks) {
  if (!window.MediaRecorder) return null;
  const type = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  const r = new MediaRecorder(source, type ? { mimeType: type, videoBitsPerSecond: 5e6 } : {});
  r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  return r;
}
const stopRecorder = (r) => new Promise((ok) => { r.onstop = ok; r.stop(); });

$('snap').onclick = async () => {
  const session = S, i = S.active;
  S.busy = true; $('snap').disabled = $('next').disabled = true;
  for (let n = config.settings.countdown; n > 0; n--) { $('count').textContent = n; await wait(1000); }
  $('count').textContent = '';
  const v = $('video'), c = makeCanvas(v.videoWidth, v.videoHeight), x = c.getContext('2d');
  x.translate(c.width, 0); x.scale(-1, 1); x.drawImage(v, 0, 0);
  $('cam').classList.add('flash'); setTimeout(() => $('cam').classList.remove('flash'), 120);
  // setelah foto dijepret, lanjut rekam untuk video live
  const chunks = [], rec = recorder(stream, chunks);
  if (rec) {
    rec.start();
    for (let n = CLIP_SECONDS; n > 0; n--) { $('count').innerHTML = `<span class="rec">● REKAM ${n}</span>`; await wait(1000); }
    $('count').textContent = '';
    await stopRecorder(rec);
    session.clips[i] = new Blob(chunks, { type: rec.mimeType });
  }
  session.shots[i] = c;
  session.busy = false; $('snap').disabled = false;
  const empty = session.t.slots.findIndex((_, n) => !session.shots[n]);
  selectSlot(empty === -1 ? i : empty);
};

$('next').onclick = () => {
  const edit = $('edit');
  edit.width = S.t.width; edit.height = S.t.height;
  const filters = $('filters'); filters.textContent = '';
  for (const [name, css] of FILTERS) {
    const b = button(name, () => {
      S.filter = css;
      filters.querySelectorAll('button').forEach((o) => o.classList.toggle('sel', o === b));
      draw();
    }, css === S.filter ? 'alt sel' : 'alt');
    filters.append(b);
  }
  const box = $('stickers'); box.textContent = '';
  for (const src of [...builtinStickers(), ...config.stickers.map((s) => s.url)]) {
    const el = Object.assign(document.createElement('img'), { src, className: 'stk', alt: 'stiker' });
    el.onclick = async () => {
      const img = await loadImage(src);
      S.selected = { img, x: S.t.width / 2, y: S.t.height / 2, size: S.t.width * 0.28, rot: 0 };
      S.stickers.push(S.selected);
      draw();
    };
    box.append(el);
  }
  draw();
  $('liveBox').hidden = !S.clips.some(Boolean);
  $('liveEdit').width = 0;
  show('decorate');
  const session = S;
  loadPlayers(session).then((players) => {
    if (S !== session || session.finished) releasePlayers(players);
    else session.players = players;
  });
};
const draw = () => compose($('edit').getContext('2d'), S.t, S.shots, S.filter, S.stickers, S.overlay);

// geser stiker
let drag = null;
const point = (e, el = $('edit')) => {
  const r = el.getBoundingClientRect();
  return { x: (e.clientX - r.left) * S.t.width / r.width, y: (e.clientY - r.top) * S.t.height / r.height };
};
$('edit').onpointerdown = (e) => {
  const p = point(e);
  S.selected = [...S.stickers].reverse().find((s) => Math.hypot(s.x - p.x, s.y - p.y) < s.size / 2) || null;
  if (S.selected) { drag = { dx: S.selected.x - p.x, dy: S.selected.y - p.y }; $('edit').setPointerCapture(e.pointerId); }
};
$('edit').onpointermove = (e) => {
  if (!drag || !S.selected) return;
  const p = point(e);
  S.selected.x = p.x + drag.dx; S.selected.y = p.y + drag.dy;
  draw();
};
$('edit').onpointerup = $('edit').onpointercancel = () => { drag = null; };
document.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => {
  const s = S.selected;
  if (!s) return;
  if (b.dataset.act === 'big') s.size *= 1.15;
  if (b.dataset.act === 'small') s.size /= 1.15;
  if (b.dataset.act === 'rot') s.rot += Math.PI / 12;
  if (b.dataset.act === 'del') { S.stickers.splice(S.stickers.indexOf(s), 1); S.selected = null; }
  draw();
});

// ---------- lembar cetak 4R (4x6 inci, 300 dpi) ----------
// Strip dipasang dua rangkap berdampingan lalu digunting di garis tengah.
function sheet4R(strip, c = makeCanvas(1200, 1800)) {
  const x = c.getContext('2d');
  x.setTransform(c.width / 1200, 0, 0, c.height / 1800, 0, 0);
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 1200, 1800);
  const ratio = strip.width / strip.height;
  const narrow = ratio < 0.45;
  const cell = narrow ? 600 : 1200;
  // ukuran yang hampir pas ditarik penuh, selain itu dipasang utuh dengan tepi putih
  const stretch = Math.abs(ratio / (cell / 1800) - 1) < 0.08;
  const scale = Math.min(cell / strip.width, 1800 / strip.height);
  const w = stretch ? cell : strip.width * scale, h = stretch ? 1800 : strip.height * scale;
  for (let i = 0; i < (narrow ? 2 : 1); i++) x.drawImage(strip, i * cell + (cell - w) / 2, (1800 - h) / 2, w, h);
  if (narrow) {
    x.strokeStyle = '#999'; x.lineWidth = 2; x.setLineDash([14, 10]);
    x.beginPath(); x.moveTo(600, 0); x.lineTo(600, 1800); x.stroke();
  }
  return c;
}

// ---------- simpan ----------
async function upload(id, name, blob) {
  await api(`/api/session/${id}/${name}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: blob });
}

async function finish() {
  const session = S;
  if (session.finished) return;
  session.finished = true;
  releasePlayers(session.players);
  session.players = null;
  clearInterval(tick);
  $('timer').style.display = 'none';
  // kalau waktu habis sebelum semua slot terisi, ulangi foto yang ada
  const taken = session.shots.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);
  session.t.slots.forEach((_, i) => {
    if (!session.shots[i]) { const j = taken[i % taken.length]; session.shots[i] = session.shots[j]; session.clips[i] = session.clips[j]; }
  });
  const strip = makeCanvas(session.t.width, session.t.height);
  compose(strip.getContext('2d'), session.t, session.shots, session.filter, session.stickers, session.overlay);
  session.sheet = sheet4R(strip);
  $('final').src = session.sheet.toDataURL('image/jpeg', 0.95);
  $('qr').hidden = true; $('qrText').textContent = ''; $('done').disabled = true;
  show('result');
  await save(session, strip);
}

async function save(session, strip) {
  $('status').textContent = 'Menyimpan…';
  $('done').disabled = true;
  try {
    const { id } = await api('/api/session', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: session.name, phone: session.phone }),
    });
    await upload(id, 'strip.jpg', await blobOf(strip));
    await upload(id, 'cetak-4R.jpg', await blobOf(session.sheet));
    for (let i = 0; i < session.shots.length; i++) await upload(id, `foto-${i + 1}.jpg`, await blobOf(session.shots[i]));
    $('status').textContent = 'Membuat video live…';
    let videoNote = '';
    try {
      const video = await liveVideo(session);
      if (video) await upload(id, video.type.includes('mp4') ? 'live.mp4' : 'live.webm', video);
    } catch (e) { console.error(e); videoNote = ' (video live gagal dibuat)'; }
    const { qr, url } = await api(`/api/session/${id}/qr`);
    $('qr').src = qr; $('qr').hidden = false;
    $('qrText').textContent = `Scan untuk unduh (Wi-Fi yang sama). ${url}`;
    $('status').textContent = 'Tersimpan!' + videoNote;
  } catch (e) {
    $('status').textContent = 'Gagal menyimpan: ' + e.message;
    $('qrText').textContent = '';
    $('qrText').append(button('Coba simpan lagi', () => save(session, strip)));
  }
  $('done').disabled = false;
}

// video: setiap slot memutar rekaman saat hitung mundur
async function liveVideo(session) {
  if (!window.MediaRecorder || !session.clips.some(Boolean)) return null;
  const players = await loadPlayers(session);
  // tiap frame video: gambar satu strip, lalu susun jadi lembar 4R (2 strip) seperti fotonya
  const t = session.t, scale = Math.min(1, 1200 / t.height);
  const strip = makeCanvas(Math.round(t.width * scale), Math.round(t.height * scale)), x = strip.getContext('2d');
  const c = makeCanvas(800, 1200);
  const frame = () => {
    x.setTransform(strip.width / t.width, 0, 0, strip.height / t.height, 0, 0);
    compose(x, t, withPhotos(session, players), session.filter, session.stickers, session.overlay);
    sheet4R(strip, c);
  };
  frame();
  const chunks = [], rec = recorder(c.captureStream(30), chunks);
  const loop = setInterval(frame, 33);
  rec.start();
  await wait(CLIP_SECONDS * 1000);
  await stopRecorder(rec);
  clearInterval(loop);
  releasePlayers(players);
  return new Blob(chunks, { type: rec.mimeType });
}
$('finish').onclick = finish;

$('printBtn').onclick = async () => {
  const box = $('print'); box.textContent = '';
  box.append(await loadImage($('final').src));
  window.print();
};

function reset() {
  $('whoForm').reset(); // data pelanggan sebelumnya tidak tertinggal di layar
  clearInterval(tick);
  releasePlayers(S?.players);
  $('timer').style.display = 'none';
  stream?.getTracks().forEach((t) => t.stop());
  stream = null; S = null;
  show('home');
}
$('done').onclick = reset;
loadConfig();
