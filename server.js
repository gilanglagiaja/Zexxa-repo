const express = require('express');
const QRCode = require('qrcode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HASIL = path.join(__dirname, 'hasil');
const FRAMES = path.join(__dirname, 'data', 'frames');
const STICKERS = path.join(__dirname, 'data', 'stickers');
const SETTINGS = path.join(__dirname, 'data', 'settings.json');
for (const d of [HASIL, FRAMES, STICKERS]) fs.mkdirSync(d, { recursive: true });

const DEFAULTS = { name: 'Retro Booth', minutes: 5, countdown: 5 };
const settings = () => {
  try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(SETTINGS, 'utf8')) }; }
  catch { return { ...DEFAULTS }; }
};

// Alamat jaringan komputer ini, dipakai untuk isi QR. Yang paling mungkin Wi-Fi ada di urutan pertama.
function addresses() {
  const score = ({ name, ip }) =>
    (/wi-?fi|wlan|wireless/i.test(name) ? 4 : 0) +
    (ip.startsWith('192.168.') ? 2 : 0) -
    (/virtual|vmware|vethernet|vbox|docker|wsl|hamachi|radmin|zerotier|tailscale|vpn|bluetooth/i.test(name) ? 10 : 0) -
    (ip.startsWith('192.168.56.') || ip.startsWith('169.254.') ? 10 : 0);
  return Object.entries(os.networkInterfaces())
    .flatMap(([name, list]) => list.filter((i) => i.family === 'IPv4' && !i.internal).map((i) => ({ name, ip: i.address })))
    .sort((a, b) => score(b) - score(a));
}
// Pilihan di admin hanya dipakai kalau alamat itu memang ada di komputer ini
function lanIp() {
  if (process.env.HOST_IP) return process.env.HOST_IP;
  const all = addresses();
  const chosen = settings().ip;
  return (all.find((a) => a.ip === chosen) || all[0])?.ip || 'localhost';
}

// Booth dan admin hanya boleh diakses dari komputer booth.
// Dari HP pelanggan hanya halaman unduh (/d/...) yang terbuka.
const isLocal = (req) =>
  ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
  ['localhost', '127.0.0.1'].includes(req.hostname);
app.use((req, res, next) => {
  if (req.path.startsWith('/d/') || isLocal(req)) return next();
  res.status(403).send('Hanya bisa dibuka dari komputer booth.');
});
// Header khusus mencegah situs lain mengirim data ke server ini
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('X-Booth') !== '1') return res.sendStatus(403);
  next();
});

const raw = express.raw({ type: 'application/octet-stream', limit: '100mb' });
const json = express.json({ limit: '30mb' });
const SESSION_ID = /^\d{8}-\d{6}-[a-f0-9]{12}$/;
const FILE_NAME = /^(strip\.jpg|cetak-4R\.jpg|foto-\d{1,2}\.jpg|live\.(mp4|webm))$/;
const ASSET_ID = /^[a-f0-9]{12}$/;
const newId = () => crypto.randomBytes(6).toString('hex');
const pngBuffer = (dataUrl) => {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  return m ? Buffer.from(m[1], 'base64') : null;
};

app.get('/api/config', (req, res) => {
  const frames = fs.readdirSync(FRAMES).filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(FRAMES, f), 'utf8')));
  const stickers = fs.readdirSync(STICKERS).filter((f) => f.endsWith('.png'))
    .map((f) => ({ id: f.slice(0, -4), url: `/stickers/${f}` }));
  res.json({ settings: settings(), frames, stickers, addresses: addresses(), qrIp: lanIp() });
});

app.post('/api/settings', json, (req, res) => {
  const b = req.body || {};
  const clamp = (v, min, max, d) => Math.min(max, Math.max(min, Math.round(Number(v)) || d));
  const next = {
    name: String(b.name || DEFAULTS.name).slice(0, 40),
    minutes: clamp(b.minutes, 1, 60, 5),
    countdown: clamp(b.countdown, 3, 15, 5),
    ip: addresses().some((a) => a.ip === b.ip) ? b.ip : '',
  };
  fs.writeFileSync(SETTINGS, JSON.stringify(next, null, 2));
  res.json(next);
});

app.post('/api/frames', json, (req, res) => {
  const { name, image, width, height, slots } = req.body || {};
  const png = pngBuffer(image);
  if (!png || !Array.isArray(slots) || !slots.length) return res.status(400).json({ error: 'Frame tidak valid' });
  const id = newId();
  fs.writeFileSync(path.join(FRAMES, `${id}.png`), png);
  const info = { id, name: String(name || 'Frame').slice(0, 40), width: +width, height: +height,
    slots: slots.map((s) => ({ x: +s.x, y: +s.y, w: +s.w, h: +s.h })), url: `/frames/${id}.png` };
  fs.writeFileSync(path.join(FRAMES, `${id}.json`), JSON.stringify(info));
  res.json(info);
});

app.post('/api/stickers', json, (req, res) => {
  const png = pngBuffer(req.body?.image);
  if (!png) return res.status(400).json({ error: 'Stiker harus PNG' });
  fs.writeFileSync(path.join(STICKERS, `${newId()}.png`), png);
  res.json({ success: true });
});

app.delete('/api/:kind/:id', (req, res) => {
  const { kind, id } = req.params;
  const dir = { frames: FRAMES, stickers: STICKERS }[kind];
  if (!dir || !ASSET_ID.test(id)) return res.sendStatus(400);
  for (const ext of ['png', 'json']) fs.rmSync(path.join(dir, `${id}.${ext}`), { force: true });
  res.json({ success: true });
});

// folder hasil: Nama_Telepon_<id>. Tautan QR hanya memakai <id>, jadi nomor telepon tidak ikut.
function findSession(id) {
  const folder = SESSION_ID.test(id) && fs.readdirSync(HASIL).find((f) => f === id || f.endsWith(`_${id}`));
  if (!folder) return null;
  const prefix = folder.slice(0, -id.length); // "Nama_Telepon_"
  const dir = path.join(HASIL, folder);
  return { dir, prefix, file: (name) => path.join(dir, prefix + name) };
}

app.post('/api/session', json, (req, res) => {
  const name = String(req.body?.name || '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N} -]/gu, '').trim().replace(/\s+/g, '-').slice(0, 30);
  const phone = String(req.body?.phone || '').replace(/\D/g, '');
  if (!name || phone.length < 8 || phone.length > 15) return res.status(400).json({ error: 'Nama atau nomor telepon tidak valid' });
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const id = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${newId()}`;
  fs.mkdirSync(path.join(HASIL, `${name}_${phone}_${id}`));
  res.json({ id });
});

app.put('/api/session/:id/:file', raw, (req, res) => {
  const { id, file } = req.params;
  const session = findSession(id);
  if (!session || !FILE_NAME.test(file) || !Buffer.isBuffer(req.body)) return res.sendStatus(400);
  fs.writeFileSync(session.file(file), req.body);
  res.json({ success: true });
});

app.get('/api/session/:id/qr', async (req, res) => {
  if (!SESSION_ID.test(req.params.id)) return res.sendStatus(400);
  const url = `http://${lanIp()}:${PORT}/d/${req.params.id}`;
  res.json({ url, qr: await QRCode.toDataURL(url, { margin: 1, width: 360 }) });
});

// Halaman unduh untuk HP pelanggan
app.get('/d/:id', (req, res) => {
  const { id } = req.params;
  const session = findSession(id);
  if (!session) return res.status(404).send('Foto tidak ditemukan.');
  const { dir, prefix } = session;
  const items = fs.readdirSync(dir).map((f) => f.slice(prefix.length)).filter((f) => FILE_NAME.test(f)).sort().reverse().map((f) => {
    const url = `/d/${id}/${f}`;
    const view = f.endsWith('.jpg') ? `<img src="${url}" alt="${f}">` : `<video src="${url}" controls playsinline loop muted></video>`;
    return `<figure>${view}<a href="${url}" download="${prefix}${f}">Unduh ${f}</a></figure>`;
  }).join('');
  res.send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Foto kamu</title>
<style>body{font-family:Georgia,serif;background:#f3e5c8;color:#3b2a20;text-align:center;margin:0;padding:16px}img,video{max-width:100%;border:6px solid #fffaf0;box-shadow:0 4px 12px #0003}figure{margin:0 auto 28px;max-width:480px}a{display:block;margin-top:8px;padding:14px;background:#b5472f;color:#fff;border-radius:8px;text-decoration:none}</style>
<h1>Foto kamu</h1>${items}`);
});
app.get('/d/:id/:file', (req, res) => {
  const { id, file } = req.params;
  const session = findSession(id);
  if (!session || !FILE_NAME.test(file)) return res.sendStatus(404);
  res.sendFile(session.file(file), (err) => { if (err && !res.headersSent) res.sendStatus(404); });
});

app.use('/frames', express.static(FRAMES));
app.use('/stickers', express.static(STICKERS));
app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => {
  console.log(`\nBooth : http://localhost:${PORT}`);
  console.log(`Admin : http://localhost:${PORT}/admin.html`);
  console.log(`QR    : http://${lanIp()}:${PORT}  (HP harus satu Wi-Fi)`);
  console.log(`Hasil : ${HASIL}\n`);
});
