/* WebPresenter Pro — first-run guided tutorials for Operator and WL/Preacher. */
(function () {
    'use strict';

    const TUTORIAL_VERSION = 'v1';
    const completedInMemory = new Set();
    let activeMode = '';
    let activeStepIndex = 0;

    const operatorSteps = [
        {
            icon: 'sparkles',
            category: 'PENGENALAN MODE OPERATOR',
            title: 'Selamat datang di Mode Operator',
            description: 'Mode Operator adalah pusat kendali presentasi ibadah. Di sini Anda menyiapkan bahan, menyusun antrean slide, lalu mengatur apa yang tampil pada layar Jemaat, Stage, dan OBS.',
            location: 'Gambaran umum dashboard',
            points: [
                'Menu di sisi kiri berisi Alkitab, Bank Lagu, Khotbah, Warta, Playlist, Media, Remote, dan Sistem.',
                'Area tengah digunakan untuk melihat dan mengatur antrean konten yang akan ditampilkan.',
                'Panel kanan menyediakan kontrol cepat serta pratinjau layar Jemaat dan Stage.'
            ],
            tip: 'Ikuti panduan menu satu per satu. Tutorial ini tidak mengirim perintah presentasi ke layar live.'
        },
        {
            icon: 'book-open',
            category: 'MENU 01 · ALKITAB',
            tab: 'alkitab',
            title: 'Mencari dan menampilkan ayat Alkitab',
            description: 'Gunakan menu Alkitab untuk mencari ayat berdasarkan referensi atau kata kunci, lalu masukkan ayat yang diperlukan ke antrean presentasi.',
            location: 'Sidebar kiri → Alkitab',
            points: [
                'Pilih terjemahan Alkitab yang tersedia pada pilihan Terjemahan Aktif.',
                'Cari referensi seperti “Yohanes 3:16” atau ketik kata kunci pada kolom pencarian.',
                'Pilih ayat dari hasil pencarian untuk memasukkannya ke antrean slide.'
            ],
            tip: 'Apabila terjemahan belum tersedia, pengelola dapat mengimpor file JSON melalui menu Sistem.'
        },
        {
            icon: 'music-2',
            category: 'MENU 02 · BANK LAGU',
            tab: 'lagu',
            title: 'Menemukan lagu dari Bank Lagu Bersama',
            description: 'Bank Lagu Bersama menyimpan koleksi judul dan lirik yang dapat digunakan untuk menyiapkan presentasi ibadah.',
            location: 'Sidebar kiri → Lagu',
            points: [
                'Ketik judul lagu atau potongan lirik pada kolom pencarian.',
                'Klik judul lagu untuk memuat liriknya ke antrean presentasi.',
                'Gunakan ikon daftar tambah pada lagu untuk memasukkannya ke Playlist Ibadah.'
            ],
            tip: 'Hak tambah, edit, atau hapus lagu mengikuti izin akun yang diberikan Administrator GKIN HUB.'
        },
        {
            icon: 'presentation',
            category: 'MENU 03 · SLIDE KHOTBAH',
            tab: 'khotbah',
            title: 'Menyiapkan slide khotbah',
            description: 'Menu ini digunakan untuk memuat gambar slide khotbah yang diekspor dari PowerPoint agar dapat ditampilkan sebagai materi presentasi.',
            location: 'Sidebar kiri → Khotbah',
            points: [
                'Tekan Upload Gambar PPT dan pilih satu atau beberapa gambar slide.',
                'Sistem menyusun urutan slide secara numerik berdasarkan nama file.',
                'Pilih slide yang ingin ditampilkan dari daftar Urutan Slide.'
            ],
            tip: 'Ekspor halaman PowerPoint menjadi gambar JPG atau PNG sebelum mengunggahnya.'
        },
        {
            icon: 'newspaper',
            category: 'MENU 04 · WARTA GKIN HUB',
            tab: 'warta',
            title: 'Mengambil Warta dari GKIN HUB',
            description: 'Warta GKIN HUB mengambil informasi dari gereja yang terhubung, sehingga bahan warta dapat disiapkan untuk ditampilkan dalam presentasi.',
            location: 'Sidebar kiri → Warta',
            points: [
                'Pilih Mode Warta Mingguan atau Bulanan.',
                'Tentukan Tanggal Acuan, lalu tekan Sinkronkan.',
                'Periksa hasilnya dan gunakan Muat Semua Halaman Warta untuk memasukkan halaman ke antrean.'
            ],
            tip: 'Data yang tampil mengikuti gereja dan hak akses akun GKIN HUB yang sedang digunakan.'
        },
        {
            icon: 'list-music',
            category: 'MENU 05 · PLAYLIST IBADAH',
            tab: 'playlist',
            title: 'Menyiapkan urutan lagu ibadah',
            description: 'Playlist Ibadah adalah daftar lagu yang telah dipilih dari Bank Lagu Bersama untuk kebutuhan pelayanan.',
            location: 'Sidebar kiri → Playlist',
            points: [
                'Tambahkan lagu dari Bank Lagu Bersama menggunakan ikon daftar tambah.',
                'Klik judul lagu di Playlist untuk memuat lirik ke antrean presentasi.',
                'Gunakan tombol hapus pada item atau Kosongkan untuk mengelola daftar.'
            ],
            tip: 'Pastikan lagu yang diperlukan sudah masuk ke Playlist sebelum ibadah dimulai.'
        },
        {
            icon: 'images',
            category: 'MENU 06 · MEDIA & BACKGROUND',
            tab: 'media',
            title: 'Mengatur media dan latar belakang',
            description: 'Menu Media digunakan untuk menyiapkan gambar atau video sebagai koleksi visual dan mengatur latar belakang tampilan presentasi.',
            location: 'Sidebar kiri → Media',
            points: [
                'Unggah gambar, GIF, atau video ke Galeri Tersimpan.',
                'Pilih warna solid atau gradasi kreatif untuk latar belakang.',
                'Gunakan Custom URL Eksternal untuk memakai gambar dari alamat web.'
            ],
            tip: 'Siapkan media dengan rasio dan kualitas yang sesuai dengan layar proyektor atau streaming.'
        },
        {
            icon: 'radio-tower',
            category: 'MENU 07 · REMOTE CONTROL',
            tab: 'remote',
            title: 'Mengendalikan presentasi dari perangkat lain',
            description: 'Remote Firebase Cloud memungkinkan perangkat lain mengirim kendali presentasi ke komputer Operator melalui sesi remote.',
            location: 'Sidebar kiri → Remote',
            points: [
                'Pada komputer Operator, tekan Aktifkan Master.',
                'Salin Link Remote dan buka tautannya pada perangkat pengendali.',
                'Perangkat remote perlu masuk menggunakan akun gereja yang sama.'
            ],
            tip: 'Remote menyediakan kendali Sebelumnya, Selanjutnya, Clear, Black, dan Logo. Uji koneksi sebelum ibadah dimulai.'
        },
        {
            icon: 'settings',
            category: 'MENU 08 · SISTEM',
            tab: 'pengaturan',
            title: 'Mengatur tampilan dan perpustakaan',
            description: 'Menu Sistem berisi konfigurasi dasar tampilan serta pengelolaan data bersama WebPresenter Pro.',
            location: 'Sidebar kiri bawah → Sistem',
            points: [
                'Atur ukuran huruf untuk layar Jemaat dan Stage serta nama gereja/organisasi.',
                'Impor Bank Lagu menggunakan file TXT/JSON dan terjemahan Alkitab menggunakan file JSON.',
                'Periksa status koneksi Firebase Cloud dan hak akses perpustakaan.'
            ],
            tip: 'Pengaturan dan impor data bersama sebaiknya dilakukan oleh akun yang memang memiliki izin.'
        },
        {
            icon: 'monitor-up',
            category: 'HEADER · DISPLAYS / OUTPUTS',
            title: 'Membuka layar Jemaat, Stage, dan OBS',
            description: 'Menu Displays / Outputs di bagian atas digunakan untuk membuka jendela keluaran presentasi pada layar yang dipilih.',
            location: 'Header atas → Displays / Outputs',
            points: [
                'Buka Layar Jemaat untuk memilih monitor utama yang dilihat jemaat.',
                'Buka Stage View untuk menampilkan informasi panggung bagi singer, speaker, atau operator.',
                'Gunakan Overlay OBS Streaming untuk membuka halaman Browser Source OBS.'
            ],
            tip: 'Sambungkan monitor terlebih dahulu. Overlay OBS membutuhkan aplikasi dibuka melalui HTTPS atau server lokal.'
        },
        {
            icon: 'layers',
            category: 'AREA TENGAH & PANEL KANAN',
            title: 'Memeriksa antrean dan kontrol live',
            description: 'Setelah memilih ayat, lagu, slide, atau warta, periksa antrean di area tengah sebelum menampilkannya.',
            location: 'Antrean tengah → Aksi Eksekusi Cepat → Pratinjau',
            points: [
                'Pilih item antrean dan gunakan kontrol navigasi untuk berpindah slide.',
                'Clear Text menghapus teks live sementara, Black Screen menggelapkan layar, dan Logo/Blank menampilkan layar logo/kosong.',
                'Aktifkan Kamera Live bila diperlukan dan periksa pratinjau Layar Jemaat serta Stage.'
            ],
            tip: 'Hati-hati menggunakan Clear, Black, Logo, dan Kamera saat ibadah sedang berlangsung karena tindakan ini memengaruhi output.'
        }
    ];

    const assistantSteps = [
        {
            icon: 'sparkles',
            category: 'PENGENALAN WL & PENGKHOTBAH',
            title: 'Selamat datang di ruang kerja pribadi',
            description: 'Ruang WL & Pengkhotbah dirancang untuk membantu Anda membaca lirik, mencari ayat Alkitab, dan membuka materi PDF dalam tampilan pribadi.',
            location: 'Ruang WL & Pengkhotbah',
            points: [
                'Menu yang tersedia adalah Lirik Lagu, Alkitab, dan Materi PDF.',
                'Playlist mengikuti daftar lagu yang telah disiapkan oleh Operator.',
                'Aktivitas membaca dan berpindah menu di ruang ini tidak mengirim perintah ke layar Jemaat, Stage, atau OBS.'
            ],
            tip: 'Gunakan ruang ini untuk mempersiapkan pelayanan tanpa mengubah tampilan live Operator.'
        },
        {
            icon: 'music-2',
            category: 'MENU 01 · LIRIK LAGU',
            tab: 'lyrics',
            title: 'Membaca playlist dan lirik lagu',
            description: 'Daftar lagu diambil dari Playlist Ibadah yang disiapkan Operator. Pilih lagu yang ingin Anda pelajari atau ikuti saat pelayanan.',
            location: 'Menu → Lirik Lagu',
            points: [
                'Pilih judul lagu dari daftar Urutan Lagu Ibadah.',
                'Lirik lengkap akan muncul pada panel baca di sebelahnya.',
                'Ukuran teks menyesuaikan area layar agar lirik lebih nyaman dibaca.'
            ],
            tip: 'Perubahan daftar lagu dilakukan oleh Operator melalui Bank Lagu dan Playlist Ibadah.'
        },
        {
            icon: 'book-open',
            category: 'MENU 02 · ALKITAB',
            tab: 'bible',
            title: 'Membaca dan mencari ayat Alkitab',
            description: 'Gunakan pembaca Alkitab untuk menelusuri kitab dan pasal atau mencari referensi dan kata kunci ayat.',
            location: 'Menu → Alkitab',
            points: [
                'Pilih terjemahan yang tersedia pada bagian atas.',
                'Pilih Perjanjian Lama atau Perjanjian Baru, kemudian pilih kitab dan pasal.',
                'Gunakan pencarian untuk menemukan referensi seperti “Mazmur 23” atau kata kunci tertentu.'
            ],
            tip: 'Bila terjemahan belum muncul, minta Administrator memeriksa ketersediaan Alkitab bersama.'
        },
        {
            icon: 'file-text',
            category: 'MENU 03 · MATERI PDF',
            tab: 'pdf',
            title: 'Membuka materi PDF berdampingan dengan Alkitab',
            description: 'Menu Materi PDF menyediakan ruang untuk membaca dokumen pelayanan dan membuka pembaca Alkitab secara berdampingan.',
            location: 'Menu → Materi PDF',
            points: [
                'Tekan Upload PDF untuk memilih dokumen dari perangkat.',
                'Pilih dokumen dari daftar untuk membukanya, lalu gunakan tombol halaman dan zoom.',
                'Panel di sisi lainnya tetap menyediakan pembaca Alkitab untuk mencari ayat.'
            ],
            tip: 'PDF disimpan secara lokal pada browser/perangkat ini, bukan di Firebase. Dokumen tidak otomatis tersedia di perangkat lain.'
        }
    ];

    function getSteps(mode) {
        return mode === 'assistant' ? assistantSteps : operatorSteps;
    }

    function getStorageKey(mode) {
        let identity = 'local-device';
        try {
            if (typeof currentUser !== 'undefined' && currentUser && currentUser.uid) {
                identity = String(currentUser.uid);
            } else if (typeof remoteDeviceId !== 'undefined' && remoteDeviceId) {
                identity = String(remoteDeviceId);
            }
        } catch (error) {
            identity = 'local-device';
        }
        return 'webpresenter-tutorial-' + TUTORIAL_VERSION + ':' +
            encodeURIComponent(identity) + ':' + mode;
    }

    function isCompleted(mode) {
        const key = getStorageKey(mode);
        if (completedInMemory.has(key)) return true;
        try {
            return window.localStorage.getItem(key) === 'done';
        } catch (error) {
            return false;
        }
    }

    function saveCompleted(mode) {
        const key = getStorageKey(mode);
        completedInMemory.add(key);
        try {
            window.localStorage.setItem(key, 'done');
        } catch (error) {
            // In-memory completion still prevents repeat prompts in this session.
        }
    }

    function getElement(id) {
        return document.getElementById(id);
    }

    function setText(id, value) {
        const element = getElement(id);
        if (element) element.textContent = String(value || '');
    }

    function renderStep() {
        const steps = getSteps(activeMode);
        const step = steps[activeStepIndex];
        if (!step) return;

        if (step.tab) {
            if (activeMode === 'assistant' && typeof switchAssistantTab === 'function') {
                switchAssistantTab(step.tab);
            } else if (activeMode === 'operator' && typeof switchTab === 'function') {
                switchTab(step.tab);
            }
        }

        const iconWrap = getElement('wp-tutorial-icon-wrap');
        if (iconWrap) {
            iconWrap.innerHTML = '<i data-lucide="' + step.icon + '" class="w-6 h-6"></i>';
        }

        setText('wp-tutorial-category', step.category);
        setText('wp-tutorial-title', step.title);
        setText('wp-tutorial-description', step.description);
        setText('wp-tutorial-location', step.location);

        const locationWrap = getElement('wp-tutorial-location-wrap');
        if (locationWrap) locationWrap.classList.toggle('hidden', !step.location);

        const list = getElement('wp-tutorial-points');
        if (list) {
            list.replaceChildren();
            (step.points || []).forEach(point => {
                const item = document.createElement('li');
                item.textContent = point;
                list.appendChild(item);
            });
        }

        const tipWrap = getElement('wp-tutorial-tip-wrap');
        const tip = getElement('wp-tutorial-tip');
        if (tipWrap) tipWrap.classList.toggle('hidden', !step.tip);
        if (tip) tip.textContent = step.tip || '';

        const stepCounter = getElement('wp-tutorial-step-counter');
        if (stepCounter) stepCounter.textContent =
            'LANGKAH ' + (activeStepIndex + 1) + ' DARI ' + steps.length;

        const progress = getElement('wp-tutorial-progress');
        if (progress) progress.style.width =
            (((activeStepIndex + 1) / steps.length) * 100) + '%';

        const previous = getElement('wp-tutorial-prev');
        if (previous) previous.disabled = activeStepIndex === 0;

        const next = getElement('wp-tutorial-next');
        if (next) {
            const isLast = activeStepIndex === steps.length - 1;
            next.innerHTML = isLast
                ? 'Selesai & Mulai Gunakan <i data-lucide="check-circle" class="w-4 h-4"></i>'
                : 'Lanjut ke Menu Berikutnya <i data-lucide="arrow-right" class="w-4 h-4"></i>';
        }

        if (window.lucide) window.lucide.createIcons();
    }

    function closeTutorial(completed) {
        const backdrop = getElement('wp-tutorial-backdrop');
        const dialog = getElement('wp-tutorial-dialog');
        if (completed) saveCompleted(activeMode);
        if (backdrop) backdrop.classList.add('hidden');
        if (dialog) dialog.classList.add('hidden');
        document.body.classList.remove('wp-tutorial-open');

        // Return to the normal starting panel after the guided tour.
        if (activeMode === 'assistant' && typeof switchAssistantTab === 'function') {
            switchAssistantTab('lyrics');
        } else if (activeMode === 'operator' && typeof switchTab === 'function') {
            switchTab('alkitab');
        }
    }

    function startTutorial(mode) {
        const selectedMode = mode === 'assistant' ? 'assistant' : 'operator';
        if (isCompleted(selectedMode)) return;

        const backdrop = getElement('wp-tutorial-backdrop');
        const dialog = getElement('wp-tutorial-dialog');
        if (!backdrop || !dialog) return;

        activeMode = selectedMode;
        activeStepIndex = 0;
        document.body.classList.add('wp-tutorial-open');
        backdrop.classList.remove('hidden');
        dialog.classList.remove('hidden');
        renderStep();

        const next = getElement('wp-tutorial-next');
        if (next) next.focus();
    }

    function nextStep() {
        const steps = getSteps(activeMode);
        if (activeStepIndex >= steps.length - 1) {
            closeTutorial(true);
            return;
        }
        activeStepIndex += 1;
        renderStep();
    }

    function previousStep() {
        if (activeStepIndex <= 0) return;
        activeStepIndex -= 1;
        renderStep();
    }

    function skipTutorial() {
        closeTutorial(true);
    }

    function install() {
        const next = getElement('wp-tutorial-next');
        const previous = getElement('wp-tutorial-prev');
        const skip = getElement('wp-tutorial-skip');

        next?.addEventListener('click', nextStep);
        previous?.addEventListener('click', previousStep);
        skip?.addEventListener('click', skipTutorial);

        // The tutorial is intentionally not dismissible by clicking the backdrop
        // or pressing Escape; users can explicitly choose the Skip button.
        document.addEventListener('keydown', event => {
            const dialog = getElement('wp-tutorial-dialog');
            if (!dialog || dialog.classList.contains('hidden')) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        }, true);

        const originalEnterAppMode = window.enterAppMode;
        if (typeof originalEnterAppMode === 'function' && !originalEnterAppMode.__wpTutorialWrapped) {
            const wrappedEnterAppMode = function (mode) {
                const result = originalEnterAppMode.apply(this, arguments);
                startTutorial(mode);
                return result;
            };
            wrappedEnterAppMode.__wpTutorialWrapped = true;
            window.enterAppMode = wrappedEnterAppMode;
        }

        window.WebPresenterTutorial = {
            start: startTutorial,
            skip: skipTutorial,
            isCompleted: isCompleted
        };
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', install, { once: true });
    } else {
        install();
    }
})();
