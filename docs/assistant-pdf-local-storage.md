# Penyimpanan PDF lokal WebPresenter Pro

Materi PDF WL/Pengkhotbah disimpan di IndexedDB pada perangkat yang menjalankan aplikasi, bukan Firebase Storage.

## Perilaku

- Database lokal: \`WebPresenterPdfDB\`
- Object store: \`documents\`
- Setiap file disimpan sebagai Blob bersama nama, ukuran, dan tanggal unggah.
- Batas aplikasi: 25 MB per file.
- PDF dapat dibuka kembali pada instalasi aplikasi/browser yang sama selama data situs/aplikasi tidak dihapus.
- PDF tidak disinkronkan ke tablet, HP, Chrome, atau akun lain.
- Tombol unduh pada setiap dokumen menyiapkan salinan cadangan ke perangkat.

## Pembaruan situs

Source code aplikasi tetap diperbarui melalui domain Netlify yang sama. Perubahan HTML/JS/CSS tidak menghapus IndexedDB secara otomatis. Jangan mengganti nama database atau menghapus object store pada pembaruan mendatang tanpa migrasi data.

## Ketahanan data

Aplikasi meminta browser memberikan persistent storage ketika pengguna mengunggah PDF, bila API tersedia. Permintaan ini tidak dijamin disetujui semua WebView/browser. PDF masih dapat hilang jika pengguna menghapus data aplikasi/browser, menghapus aplikasi, atau perangkat melakukan reset. Simpan salinan cadangan penting menggunakan tombol unduh pada daftar PDF.

## Catatan aplikasi Play Store / App Store

Penyimpanan IndexedDB terikat pada origin dan lingkungan browser/WebView yang menjalankan aplikasi. Jika aplikasi store adalah pembungkus WebView yang memuat \`https://presenterpro.netlify.app\`, file tersimpan pada data WebView aplikasi tersebut. File tidak otomatis muncul di Chrome biasa atau di aplikasi pada sistem operasi lain. Pembaruan aplikasi wrapper dan pembaruan konten situs umumnya terpisah dari IndexedDB, selama data WebView tidak dihapus dan origin tetap sama.

## PDF.js

PDF.js masih dimuat dari CDN versi tetap. PDF yang sudah tersimpan bersifat lokal, tetapi saat pertama membuka aplikasi atau ketika cache PDF.js belum tersedia, koneksi internet diperlukan untuk memuat library PDF.js dan source aplikasi. Alkitab tetap memakai mekanisme penyimpanan yang sudah ada.
