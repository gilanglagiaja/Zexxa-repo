# Retro Booth

## Menjalankan di VS Code
1. Pasang Node.js versi LTS (https://nodejs.org).
2. Ekstrak zip, lalu di VS Code: File > Open Folder > retro-booth.
3. Terminal > New Terminal, lalu:

       npm install
       npm start

4. Di komputer itu buka http://localhost:3000 dengan Chrome atau Edge, lalu izinkan kamera.
   Di PowerShell yang menolak script, pakai `npm.cmd install` dan `npm.cmd start`.

## Admin: http://localhost:3000/admin.html
- Nama usaha, lama sesi (awal 5 menit), hitung mundur.
- Tambah desain: upload PNG berlubang transparan; jumlah dan posisi foto terdeteksi sendiri.
- Tambah stiker PNG.

Selama belum ada desain yang diupload, yang tampil adalah strip polos.
Setelah ada, hanya desainmu yang tampil. Pakai `template-strip-kosong.png` sebagai dasar desain.

## Alur sesi
Mulai > isi nama dan nomor telepon > pilih desain (timer mulai) > foto > filter dan stiker > Selesai > QR / cetak.
Kalau waktu habis, hasil disimpan otomatis; slot kosong diisi ulang dari foto yang ada.
Kalau belum ada foto, kembali ke awal.

## Hasil
Folder `hasil/Nama_Telepon_<tanggal-jam-kode>/`: Nama_Telepon_strip.jpg, Nama_Telepon_foto-1.jpg dst, Nama_Telepon_live.mp4 (atau .webm).
Nomor telepon adalah data pribadi pelanggan: jangan bagikan folder `hasil/` dan hapus yang sudah tidak diperlukan.
Desain dan pengaturan ada di folder `data/`. Cadangkan keduanya secara berkala.

## QR unduh
- HP pelanggan harus satu Wi-Fi dengan komputer booth. Tidak bisa lewat data seluler.
- Windows: saat Firewall bertanya, izinkan Node.js pada jaringan Private.
- Alamat QR salah? Jalankan di PowerShell: `$env:HOST_IP="192.168.1.10"; npm start` (ganti dengan IP komputermu).
- Siapa pun di Wi-Fi itu yang punya tautannya bisa membuka foto tersebut. Pakai Wi-Fi khusus booth.

## Cetak
Tombol Cetak membuka dialog cetak. Pilih printer, kertas 4x6, margin None.
Strip sempit otomatis dicetak dua rangkap berdampingan.
