// Strip kosong, dipakai selama belum ada desain yang diupload lewat admin.
const BUILTIN = [{
  id: 'kosong', name: 'Polos', width: 600, height: 1800, bg: '#e0e0e0',
  slots: [51, 412, 773, 1134].map((y) => ({ x: 61, y, w: 478, h: 328 })),
}];
