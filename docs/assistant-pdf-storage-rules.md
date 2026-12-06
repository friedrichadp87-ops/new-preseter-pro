# Aturan Firebase Storage untuk Materi PDF WebPresenter Pro

Fitur Materi PDF menyimpan file pada lokasi:

- presenterDocuments/{gerejaId}/{nama-file}.pdf

Agar file hanya dapat dibaca oleh anggota gereja yang sama, tambahkan aturan berikut ke Firebase Console → Storage → Rules. Jika proyek sudah mempunyai aturan untuk folder lain, pertahankan aturan yang sudah ada dan gabungkan blok match ini ke dalam service storage yang sama.

    rules_version = '2';
    service firebase.storage {
      match /b/{bucket}/o {
        function signedIn() {
          return request.auth != null;
        }

        function sameChurch(gerejaId) {
          return signedIn()
            && firestore.get(/databases/(default)/documents/users/$(request.auth.uid)).data.gerejaId == gerejaId
            && firestore.get(/databases/(default)/documents/users/$(request.auth.uid)).data.status == 'Aktif';
        }

        match /presenterDocuments/{gerejaId}/{fileName} {
          allow read: if sameChurch(gerejaId);
          allow create: if sameChurch(gerejaId)
            && request.resource.size <= 25 * 1024 * 1024
            && request.resource.contentType == 'application/pdf'
            && request.resource.metadata.uploadedBy == request.auth.uid
            && request.resource.metadata.gerejaId == gerejaId;
          allow delete: if sameChurch(gerejaId)
            && resource.metadata.uploadedBy == request.auth.uid;
          allow update: if false;
        }
      }
    }

## Catatan

1. Aktifkan Firebase Storage pada project webpresenter-pro jika belum pernah digunakan.
2. Aturan ini mengandalkan dokumen users/{uid} di Firestore yang sudah dipakai GKIN HUB, dengan field gerejaId dan status "Aktif".
3. Maksimum unggahan aplikasi adalah 25 MB per file PDF.
4. File tidak dibuat publik. Pengguna harus login dan berasal dari gerejaId yang sama.
5. Hanya pengunggah yang dapat menghapus dokumen miliknya sendiri.
6. Jangan mengganti seluruh aturan Storage yang sudah ada tanpa memeriksa folder lain yang digunakan aplikasi.


## Konfigurasi CORS untuk PDF.js

Karena PDF.js membaca byte file langsung melalui Firebase SDK, bucket Cloud Storage perlu mengizinkan permintaan GET dari browser. Contoh konfigurasi CORS tersedia di docs/assistant-pdf-cors.json. CORS bukan pengganti autentikasi: pembacaan file tetap harus lolos aturan Storage di atas.

Bucket aplikasi saat ini dikonfigurasi sebagai webpresenter-pro.firebasestorage.app. Jalankan dari Google Cloud Shell setelah file JSON diunggah ke sesi Cloud Shell:

    gsutil cors set assistant-pdf-cors.json gs://webpresenter-pro.firebasestorage.app

Setelah CORS diterapkan, muat ulang aplikasi. Bila bucket menggunakan nama berbeda di Firebase Console, pakai nama bucket yang tampil pada halaman Storage.
