/* WebPresenter Pro — first-run guided tutorials for Operator and WL/Preacher. */
(function () {
    'use strict';

    // Set false untuk menyembunyikan tutorial sementara tanpa menghapus alur panduan.
    // Ubah menjadi true saat tutorial siap ditampilkan kembali.
    const TUTORIAL_ENABLED = false;
    const TUTORIAL_VERSION = 'v4';
    const completedInMemory = new Set();
    let activeMode = '';
    let activeStepIndex = 0;

    const operatorSteps = [
        {
            icon: 'sparkles',
            category: 'PENGENALAN MODE OPERATOR',
            intro: true,
            title: 'Selamat datang di Mode Operator',
            description: 'Mode Operator adalah pusat kendali presentasi ibadah. Di sini Anda menyiapkan bahan, menyusun antrean slide, lalu mengatur apa yang tampil pada layar Jemaat, Stage, dan OBS.',
            location: 'Gambaran umum dashboard',
            points: [
                'Menu di sisi kiri berisi Alkitab, Bank Lagu, Khotbah, Warta, Playlist, Media, Remote, dan Sistem.',
                'Area tengah digunakan untuk melihat dan mengatur antrean konten yang akan ditampilkan.',
                'Panel kanan menyediakan kontrol cepat serta pratinjau layar Jemaat dan Stage.'
            ],
            tip: 'Mulai dari pengenalan dashboard. Pada langkah berikutnya, halaman kerja tetap terlihat dan sistem akan menyorot menu serta bagian yang sedang dijelaskan.'
        },
        {
            icon: 'book-open',
            category: 'MENU 01 · ALKITAB',
            tab: 'alkitab',
            targets: ['btn-tab-alkitab', 'panel-alkitab'], primaryTarget: 'btn-tab-alkitab',
            title: 'Mencari dan menampilkan ayat Alkitab',
            description: 'Gunakan menu Alkitab untuk mencari ayat berdasarkan referensi atau kata kunci, lalu masukkan ayat yang diperlukan ke antrean presentasi.',
            location: 'Sidebar kiri → Alkitab',
            points: [
                'Terjemahan Aktif: pilih versi Alkitab yang tersedia. Pilihan Kitab dan Pasal akan muncul setelah database terjemahan siap.',
                'Kolom pencarian menerima referensi seperti “Yohanes 3:16” maupun kata kunci untuk menemukan ayat.',
                'Daftar hasil menampilkan referensi dan isi ayat. Klik ayat yang diperlukan untuk memasukkannya ke antrean slide di area tengah.',
                'Tombol hapus di samping terjemahan hanya tersedia bagi akun yang memiliki izin pengelolaan perpustakaan.'
            ],
            tip: 'Apabila terjemahan belum tersedia, pengelola dapat mengimpor file JSON melalui menu Sistem.'
        },
        {
            icon: 'music-2',
            category: 'MENU 02 · BANK LAGU',
            tab: 'lagu',
            targets: ['btn-tab-lagu', 'panel-lagu'], primaryTarget: 'btn-tab-lagu',
            title: 'Menemukan lagu dari Bank Lagu Bersama',
            description: 'Bank Lagu Bersama menyimpan koleksi judul dan lirik yang dapat digunakan untuk menyiapkan presentasi ibadah.',
            location: 'Sidebar kiri → Lagu',
            points: [
                'Kolom pencarian menyaring Bank Lagu berdasarkan judul maupun potongan lirik.',
                'Daftar lagu menampilkan judul dan cuplikan bait pertama. Klik judul untuk memuat lagu ke antrean presentasi.',
                'Ikon daftar tambah memasukkan lagu ke Playlist Ibadah tanpa perlu membuka lagunya terlebih dahulu.',
                'Tombol Edit dan Hapus hanya tampil bagi akun yang memiliki izin mengelola perpustakaan.'
            ],
            tip: 'Hak tambah, edit, atau hapus lagu mengikuti izin akun yang diberikan Administrator GKIN HUB.'
        },
        {
            icon: 'presentation',
            category: 'MENU 03 · SLIDE KHOTBAH',
            tab: 'khotbah',
            targets: ['btn-tab-khotbah', 'panel-khotbah'], primaryTarget: 'btn-tab-khotbah',
            title: 'Menyiapkan slide khotbah',
            description: 'Menu ini digunakan untuk memuat gambar slide khotbah yang diekspor dari PowerPoint agar dapat ditampilkan sebagai materi presentasi.',
            location: 'Sidebar kiri → Khotbah',
            points: [
                'Upload Gambar PPT menerima gambar slide, misalnya JPG atau PNG hasil ekspor dari PowerPoint.',
                'Beberapa gambar dapat dipilih sekaligus. Sistem menyusun urutannya secara numerik berdasarkan nama file.',
                'Daftar Urutan Slide menampilkan seluruh gambar yang sudah dimuat. Pilih slide untuk mengirimnya ke presentasi.',
                'Clear Tampilan Khotbah menyembunyikan sementara gambar PPT pada output tanpa menghapus file slide.'
            ],
            tip: 'Ekspor halaman PowerPoint menjadi gambar JPG atau PNG sebelum mengunggahnya.'
        },
        {
            icon: 'newspaper',
            category: 'MENU 04 · WARTA GKIN HUB',
            tab: 'warta',
            targets: ['btn-tab-warta', 'panel-warta'], primaryTarget: 'btn-tab-warta',
            title: 'Mengambil Warta dari GKIN HUB',
            description: 'Warta GKIN HUB mengambil informasi dari gereja yang terhubung, sehingga bahan warta dapat disiapkan untuk ditampilkan dalam presentasi.',
            location: 'Sidebar kiri → Warta',
            points: [
                'Pilih Mode Warta Mingguan atau Bulanan untuk menentukan jenis data yang akan dibaca.',
                'Tentukan Tanggal Acuan, lalu tekan Sinkronkan untuk mengambil data dari GKIN HUB gereja yang terhubung.',
                'Periksa status sinkronisasi dan daftar halaman warta yang berhasil dimuat.',
                'Tekan Muat Semua Halaman Warta untuk memasukkan seluruh halaman yang tersedia ke antrean presentasi.'
            ],
            tip: 'Data yang tampil mengikuti gereja dan hak akses akun GKIN HUB yang sedang digunakan.'
        },
        {
            icon: 'list-music',
            category: 'MENU 05 · PLAYLIST IBADAH',
            tab: 'playlist',
            targets: ['btn-tab-playlist', 'panel-playlist'], primaryTarget: 'btn-tab-playlist',
            title: 'Menyiapkan urutan lagu ibadah',
            description: 'Playlist Ibadah adalah daftar lagu yang telah dipilih dari Bank Lagu Bersama untuk kebutuhan pelayanan.',
            location: 'Sidebar kiri → Playlist',
            points: [
                'Playlist menampilkan urutan lagu yang sudah dipilih dari Bank Lagu Bersama.',
                'Klik judul lagu untuk memuat liriknya ke antrean presentasi.',
                'Gunakan tombol hapus pada lagu untuk mengeluarkan satu item, atau Kosongkan untuk menghapus seluruh daftar playlist.',
                'Urutan playlist menjadi acuan daftar lagu yang dibaca WL dan Pengkhotbah.'
            ],
            tip: 'Pastikan lagu yang diperlukan sudah masuk ke Playlist sebelum ibadah dimulai.'
        },
        {
            icon: 'images',
            category: 'MENU 06 · MEDIA & BACKGROUND',
            tab: 'media',
            targets: ['btn-tab-media', 'panel-media'], primaryTarget: 'btn-tab-media',
            title: 'Mengatur media dan latar belakang',
            description: 'Menu Media digunakan untuk menyiapkan gambar atau video sebagai koleksi visual dan mengatur latar belakang tampilan presentasi.',
            location: 'Sidebar kiri → Media',
            points: [
                'Galeri Tersimpan menampung gambar, GIF, dan video yang diunggah untuk digunakan kembali.',
                'Warna Solid Default menyediakan pilihan warna latar siap pakai.',
                'Gradasi Kreatif menyediakan beberapa kombinasi warna latar yang dapat dipilih.',
                'Custom URL Eksternal menerima alamat gambar dari web; Ganti Background Instan di bagian bawah digunakan untuk mengganti latar tanpa menyimpan ke galeri.'
            ],
            tip: 'Siapkan media dengan rasio dan kualitas yang sesuai dengan layar proyektor atau streaming.'
        },
        {
            icon: 'radio-tower',
            category: 'MENU 07 · REMOTE CONTROL',
            tab: 'remote',
            targets: ['btn-tab-remote', 'panel-remote'], primaryTarget: 'btn-tab-remote',
            title: 'Mengendalikan presentasi dari perangkat lain',
            description: 'Remote Firebase Cloud memungkinkan perangkat lain mengirim kendali presentasi ke komputer Operator melalui sesi remote.',
            location: 'Sidebar kiri → Remote',
            points: [
                'Aktifkan Master pada komputer Operator untuk membuka sesi kendali remote.',
                'Salin Link Remote, kemudian buka tautan tersebut pada perangkat yang akan digunakan sebagai pengendali.',
                'Gunakan akun gereja yang sama pada perangkat Operator dan perangkat remote.',
                'Kontrol yang tersedia meliputi Sebelumnya, Selanjutnya, Clear, Black, dan Logo. Status koneksi serta konten yang sedang tampil juga terlihat di panel ini.'
            ],
            tip: 'Remote menyediakan kendali Sebelumnya, Selanjutnya, Clear, Black, dan Logo. Uji koneksi sebelum ibadah dimulai.'
        },
        {
            icon: 'settings',
            category: 'MENU 08 · SISTEM',
            tab: 'pengaturan',
            targets: ['btn-tab-pengaturan', 'panel-pengaturan'], primaryTarget: 'btn-tab-pengaturan',
            title: 'Mengatur tampilan dan perpustakaan',
            description: 'Menu Sistem berisi konfigurasi dasar tampilan serta pengelolaan data bersama WebPresenter Pro.',
            location: 'Sidebar kiri bawah → Sistem',
            points: [
                'Slider Ukuran Font Jemaat dan Stage mengatur besar teks pada masing-masing output. Nama Organisasi/Gereja mengubah identitas yang ditampilkan.',
                'Impor Lagu menerima file TXT atau JSON untuk menambah koleksi Bank Lagu Bersama.',
                'Alkitab Bersama Multi-Terjemahan menerima file JSON; nama dan kode terjemahan dapat diisi sebelum mengimpor.',
                'Status Firebase Cloud dan keterangan hak akses membantu memastikan sinkronisasi serta izin akun.'
            ],
            tip: 'Pengaturan dan impor data bersama sebaiknya dilakukan oleh akun yang memang memiliki izin.'
        },
        {
            icon: 'monitor-up',
            category: 'HEADER · DISPLAYS / OUTPUTS',
            targets: ['dropdown-btn', 'dropdown-menu'], primaryTarget: 'dropdown-btn', openDropdown: true,
            title: 'Membuka layar Jemaat, Stage, dan OBS',
            description: 'Menu Displays / Outputs di bagian atas digunakan untuk membuka jendela keluaran presentasi pada layar yang dipilih.',
            location: 'Header atas → Displays / Outputs',
            points: [
                'Buka Layar Jemaat untuk memilih monitor utama yang menampilkan lirik, ayat, dan materi ibadah.',
                'Buka Stage View untuk memilih monitor panggung yang berisi informasi bagi singer, pembicara, atau operator.',
                'Atur Semua Output memandu pemilihan layar Jemaat dan Stage secara berurutan.',
                'Overlay OBS Streaming membuka halaman transparan yang digunakan sebagai Browser Source di OBS.'
            ],
            tip: 'Sambungkan monitor terlebih dahulu. Overlay OBS membutuhkan aplikasi dibuka melalui HTTPS atau server lokal.'
        },
        {
            icon: 'layers',
            category: 'AREA TENGAH & PANEL KANAN',
            targets: ['slides-queue-container', 'btn-action-clear', 'monitor-jemaat-bg', 'monitor-stage-bg'], primaryTarget: 'slides-queue-container', cardPlacement: 'bottom-left',
            title: 'Memeriksa antrean dan kontrol live',
            description: 'Setelah memilih ayat, lagu, slide, atau warta, periksa antrean di area tengah sebelum menampilkannya.',
            location: 'Antrean tengah → Aksi Eksekusi Cepat → Pratinjau',
            points: [
                'Antrean di area tengah berisi baris teks atau materi yang disiapkan dari menu Alkitab, Lagu, Khotbah, dan Warta.',
                'Aksi Eksekusi Cepat menyediakan Clear Text, Black Screen, Logo/Blank, dan Kamera Live. Tombol ini benar-benar memengaruhi output saat ditekan.',
                'Pratinjau Layar Utama Jemaat dan Monitor Panggung memperlihatkan gambaran output yang sedang dikirim.',
                'Gunakan area antrean untuk memeriksa materi sebelum mengoperasikan navigasi presentasi.'
            ],
            tip: 'Hati-hati menggunakan Clear, Black, Logo, dan Kamera saat ibadah sedang berlangsung karena tindakan ini memengaruhi output.'
        }
    ];

    const assistantSteps = [
        {
            icon: 'sparkles',
            category: 'PENGENALAN WL & PENGKHOTBAH',
            intro: true,
            title: 'Selamat datang di ruang kerja pribadi',
            description: 'Ruang WL & Pengkhotbah dirancang untuk membantu Anda membaca lirik, mencari ayat Alkitab, dan membuka materi PDF dalam tampilan pribadi.',
            location: 'Ruang WL & Pengkhotbah',
            points: [
                'Menu yang tersedia adalah Lirik Lagu, Alkitab, dan Materi PDF.',
                'Playlist mengikuti daftar lagu yang telah disiapkan oleh Operator.',
                'Aktivitas membaca dan berpindah menu di ruang ini tidak mengirim perintah ke layar Jemaat, Stage, atau OBS.'
            ],
            tip: 'Pada langkah berikutnya, menu dan bagian penting akan disorot satu per satu. Ruang kerja tetap terlihat agar Anda mengenali posisi fitur yang dijelaskan.'
        },
        {
            icon: 'music-2',
            category: 'MENU 01 · LIRIK LAGU',
            tab: 'lyrics',
            targets: ['[data-tour="wl-lirik"]'], primaryTarget: '[data-tour="wl-lirik"]',
            drawerOpen: true, cardPlacement: 'bottom-right',
            title: 'Membaca playlist dan lirik lagu',
            description: 'Daftar lagu diambil dari Playlist Ibadah yang disiapkan Operator. Pilih lagu yang ingin Anda pelajari atau ikuti saat pelayanan.',
            location: 'Menu → Lirik Lagu',
            points: [
                'Daftar Urutan Lagu Ibadah di sisi kiri mengikuti playlist yang disiapkan Operator.',
                'Pilih judul lagu untuk menampilkan lirik lengkap pada panel baca di sebelah kanan.',
                'Judul lagu dan keterangan di bagian atas panel membantu memastikan lagu yang sedang dibaca.',
                'Ruang WL & Pengkhotbah bersifat pribadi; memilih lagu di sini tidak mengubah slide live Operator.'
            ],
            tip: 'Perubahan daftar lagu dilakukan oleh Operator melalui Bank Lagu dan Playlist Ibadah.'
        },
        {
            icon: 'book-open',
            category: 'MENU 02 · ALKITAB',
            tab: 'bible',
            targets: ['[data-tour="wl-alkitab"]'], primaryTarget: '[data-tour="wl-alkitab"]',
            drawerOpen: true, cardPlacement: 'bottom-right',
            title: 'Membaca dan mencari ayat Alkitab',
            description: 'Gunakan pembaca Alkitab untuk menelusuri kitab dan pasal atau mencari referensi dan kata kunci ayat.',
            location: 'Menu → Alkitab',
            points: [
                'Pilih terjemahan pada pilihan di bagian atas, lalu gunakan kolom pencarian untuk mencari referensi atau kata kunci.',
                'Navigasi Alkitab dimulai dari Perjanjian Lama atau Perjanjian Baru, dilanjutkan dengan pilihan Kitab dan Pasal.',
                'Daftar hasil di bawah menampilkan ayat yang dipilih atau hasil pencarian.',
                'Tombol kembali pada navigasi membantu berpindah dari pembacaan ke daftar pasal, kitab, atau bagian Alkitab.'
            ],
            tip: 'Bila terjemahan belum muncul, minta Administrator memeriksa ketersediaan Alkitab bersama.'
        },
        {
            icon: 'file-text',
            category: 'MENU 03 · MATERI PDF',
            tab: 'pdf',
            targets: ['[data-tour="wl-pdf"]'], primaryTarget: '[data-tour="wl-pdf"]',
            drawerOpen: true, cardPlacement: 'bottom-right',
            title: 'Membuka materi PDF berdampingan dengan Alkitab',
            description: 'Menu Materi PDF menyediakan ruang untuk membaca dokumen pelayanan dan membuka pembaca Alkitab secara berdampingan.',
            location: 'Menu → Materi PDF',
            points: [
                'Upload PDF mengambil dokumen dari perangkat ini. Daftar dokumen menampilkan PDF yang sudah tersimpan secara lokal.',
                'Pilih dokumen untuk membukanya. Gunakan nomor halaman, tombol Sebelumnya/Selanjutnya, dan kontrol Zoom untuk membaca.',
                'Panel Alkitab di sisi lainnya tetap tersedia sehingga bahan pelayanan dapat dibaca berdampingan dengan ayat.',
                'Penyimpanan PDF bersifat lokal pada browser/perangkat ini dan tidak otomatis berpindah ke perangkat lain.'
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
        // Keep the already-correct Operator tutorial completion key unchanged.
        // Only WL/Pengkhotbah receives the v5 walkthrough after this fix.
        const modeVersion = mode === 'assistant' ? 'v5' : TUTORIAL_VERSION;
        return 'webpresenter-tutorial-' + modeVersion + ':' +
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

    // Operator continues to use its existing element IDs. WL/Pengkhotbah can
    // use scoped data-tour selectors so the drawer buttons cannot collide with
    // similarly named or nested workspace elements.
    function resolveTargetElement(target) {
        if (typeof target !== 'string' || !target) return null;
        if (target.startsWith('[') || target.startsWith('.') || target.startsWith('#')) {
            try { return document.querySelector(target); } catch (error) { return null; }
        }
        return getElement(target);
    }

    function setText(id, value) {
        const element = getElement(id);
        if (element) element.textContent = String(value || '');
    }

    let dropdownOpenedByTutorial = false;
    let dropdownWasOpenBeforeTutorial = false;
    let lastSpotlightTargets = [];
    let activeRenderVersion = 0;
    let repositionFramePending = false;

    function setTutorialDropdown(open) {
        const menu = getElement('dropdown-menu');
        if (!menu) return;
        if (open) {
            if (menu.classList.contains('hidden')) {
                dropdownWasOpenBeforeTutorial = false;
                dropdownOpenedByTutorial = true;
                menu.classList.remove('hidden');
            } else {
                dropdownWasOpenBeforeTutorial = true;
            }
        } else if (dropdownOpenedByTutorial && !dropdownWasOpenBeforeTutorial) {
            menu.classList.add('hidden');
            dropdownOpenedByTutorial = false;
            dropdownWasOpenBeforeTutorial = false;
        }
    }

    function createSvgElement(name, attributes) {
        const node = document.createElementNS('http://www.w3.org/2000/svg', name);
        Object.entries(attributes || {}).forEach(([key, value]) => node.setAttribute(key, String(value)));
        return node;
    }

    function visibleRect(element) {
        if (!element || !element.isConnected) return null;
        const style = window.getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden') return null;
        const rect = element.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) return null;
        if (rect.bottom <= 0 || rect.right <= 0 || rect.top >= window.innerHeight || rect.left >= window.innerWidth) return null;
        return {
            left: Math.max(0, rect.left),
            top: Math.max(0, rect.top),
            right: Math.min(window.innerWidth, rect.right),
            bottom: Math.min(window.innerHeight, rect.bottom),
            width: Math.min(window.innerWidth, rect.right) - Math.max(0, rect.left),
            height: Math.min(window.innerHeight, rect.bottom) - Math.max(0, rect.top),
            centerX: (rect.left + rect.right) / 2,
            centerY: (rect.top + rect.bottom) / 2
        };
    }

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function rectanglesOverlapArea(a, b) {
        const width = Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left));
        const height = Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
        return width * height;
    }

    function getCalloutPosition(card, bounds, primary, step, targetRects) {
        const margin = 16;
        const gap = 22;
        const width = card.offsetWidth || 390;
        const height = card.offsetHeight || 480;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const centerY = primary ? primary.centerY : bounds.top + bounds.height / 2;
        const centerX = primary ? primary.centerX : bounds.left + bounds.width / 2;
        const candidates = [];

        const addCandidate = (left, top, side, priority) => {
            const rect = {
                left: clamp(left, margin, Math.max(margin, vw - width - margin)),
                top: clamp(top, margin, Math.max(margin, vh - height - margin)),
                width,
                height,
                side,
                priority
            };
            const overlap = targetRects.reduce((sum, target) => sum + rectanglesOverlapArea(rect, target), 0);
            const outOfBoundsPenalty =
                (left < margin || left + width > vw - margin ? 1000000 : 0) +
                (top < margin || top + height > vh - margin ? 1000000 : 0);
            rect.score = overlap + outOfBoundsPenalty + priority;
            candidates.push(rect);
        };

        addCandidate(bounds.right + gap, centerY - height / 2, 'right', 0);
        addCandidate(bounds.left - width - gap, centerY - height / 2, 'left', 20);
        addCandidate(centerX - width / 2, bounds.bottom + gap, 'bottom', 40);
        addCandidate(centerX - width / 2, bounds.top - height - gap, 'top', 60);
        addCandidate(vw - width - margin, vh - height - margin, 'bottom', 90);

        if (step.cardPlacement === 'bottom-left') {
            addCandidate(margin, vh - height - margin, 'bottom', -20);
        } else if (step.cardPlacement === 'top-right') {
            addCandidate(vw - width - margin, margin, 'top', -20);
        } else if (step.cardPlacement === 'bottom-right' && vw > 700) {
            addCandidate(vw - width - margin, vh - height - margin, 'bottom-right', -30);
        }

        candidates.sort((a, b) => a.score - b.score);
        return candidates[0] || { left: margin, top: margin, width, height, side: 'right' };
    }

    function nextAnimationFrame() {
        return new Promise(resolve => window.requestAnimationFrame(() => resolve()));
    }

    function readTransitionMilliseconds(element) {
        if (!element) return 0;
        const style = window.getComputedStyle(element);
        const parseList = value => String(value || '0s').split(',').map(part => {
            const token = part.trim();
            if (token.endsWith('ms')) return parseFloat(token) || 0;
            if (token.endsWith('s')) return (parseFloat(token) || 0) * 1000;
            return 0;
        });
        const durations = parseList(style.transitionDuration);
        const delays = parseList(style.transitionDelay);
        const count = Math.max(durations.length, delays.length);
        let longest = 0;
        for (let i = 0; i < count; i++) {
            longest = Math.max(
                longest,
                (durations[i % durations.length] || 0) + (delays[i % delays.length] || 0)
            );
        }
        return longest;
    }

    async function syncAssistantDrawer(open) {
        const nav = getElement('assistant-workspace-nav');
        if (!nav || typeof toggleAssistantMenu !== 'function') {
            await nextAnimationFrame();
            await nextAnimationFrame();
            return;
        }

        const currentlyOpen = nav.classList.contains('is-open');
        if (currentlyOpen !== Boolean(open)) {
            await new Promise(resolve => {
                let finished = false;
                const duration = readTransitionMilliseconds(nav);
                const fallbackMs = Math.max(60, duration + 100);
                let fallbackTimer = null;

                const finish = () => {
                    if (finished) return;
                    finished = true;
                    if (fallbackTimer) window.clearTimeout(fallbackTimer);
                    nav.removeEventListener('transitionend', onTransitionEnd);
                    resolve();
                };

                const onTransitionEnd = event => {
                    if (event.target !== nav || event.propertyName !== 'transform') return;
                    finish();
                };

                nav.addEventListener('transitionend', onTransitionEnd);
                toggleAssistantMenu(Boolean(open));
                fallbackTimer = window.setTimeout(finish, fallbackMs);
            });
        }

        // One frame commits the final class/layout; the second reads the stable
        // post-transition geometry on desktop and mobile.
        await nextAnimationFrame();
        await nextAnimationFrame();
    }

    function getAssistantArrowPath(card, target) {
        const cardRect = card.getBoundingClientRect();
        const cardCenterX = cardRect.left + cardRect.width / 2;
        const cardCenterY = cardRect.top + cardRect.height / 2;
        const dxToTarget = target.centerX - cardCenterX;
        const dyToTarget = target.centerY - cardCenterY;

        let sx, sy;
        if (Math.abs(dxToTarget) >= Math.abs(dyToTarget)) {
            // Start at the card edge facing the target.
            sx = dxToTarget < 0 ? cardRect.left : cardRect.right;
            sy = clamp(target.centerY, cardRect.top + 18, cardRect.bottom - 18);
        } else {
            sx = clamp(target.centerX, cardRect.left + 18, cardRect.right - 18);
            sy = dyToTarget < 0 ? cardRect.top : cardRect.bottom;
        }

        // Shoot a ray from the spotlight centre toward the card. The endpoint
        // sits just outside the padded orange frame, never in empty space.
        const vx = sx - target.centerX;
        const vy = sy - target.centerY;
        const halfWidth = Math.max(2, target.width / 2 + 8);
        const halfHeight = Math.max(2, target.height / 2 + 8);
        const scaleX = Math.abs(vx) > 0.001 ? halfWidth / Math.abs(vx) : Infinity;
        const scaleY = Math.abs(vy) > 0.001 ? halfHeight / Math.abs(vy) : Infinity;
        const scale = Math.min(scaleX, scaleY);
        const ex = target.centerX + vx * scale;
        const ey = target.centerY + vy * scale;

        const distance = Math.max(1, Math.hypot(ex - sx, ey - sy));
        const bend = Math.min(80, distance * 0.14);
        const normalX = -(ey - sy) / distance;
        const normalY = (ex - sx) / distance;
        const cx = (sx + ex) / 2 + normalX * bend;
        const cy = (sy + ey) / 2 + normalY * bend;
        return `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`;
    }

    function drawSpotlight(step) {
        const backdrop = getElement('wp-tutorial-backdrop');
        const svg = getElement('wp-tutorial-spotlight-svg');
        const card = document.querySelector('#wp-tutorial-dialog .wp-tutorial-card');
        const holes = getElement('wp-tutorial-mask-holes');
        const outlines = getElement('wp-tutorial-spotlight-outlines');
        const arrow = getElement('wp-tutorial-arrow-path');
        const maskBase = getElement('wp-tutorial-mask-base');
        const dimLayer = getElement('wp-tutorial-dim-layer');
        if (!backdrop || !svg || !card || !holes || !outlines || !arrow || !step.targets?.length) return;

        const found = step.targets
            .map(id => ({ id, element: resolveTargetElement(id) }))
            .filter(item => item.element)
            .map(item => ({ ...item, rect: visibleRect(item.element) }))
            .filter(item => item.rect);

        if (!found.length) {
            backdrop.classList.add('hidden');
            return;
        }

        // A tutorial step should focus on one clear destination.
        // Secondary targets may describe related content, but outlining all of
        // them creates oversized boxes and makes the arrow appear ambiguous.
        const primaryItem = found.find(item => item.id === step.primaryTarget) || found[0];
        const focusItems = [primaryItem];

        const vw = window.innerWidth;
        const vh = window.innerHeight;
        svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
        svg.setAttribute('width', vw);
        svg.setAttribute('height', vh);
        if (maskBase) {
            maskBase.setAttribute('width', vw);
            maskBase.setAttribute('height', vh);
        }
        if (dimLayer) {
            dimLayer.setAttribute('width', vw);
            dimLayer.setAttribute('height', vh);
        }

        holes.replaceChildren();
        outlines.replaceChildren();
        focusItems.forEach(({ rect }) => {
            const pad = 7;
            const x = clamp(rect.left - pad, 0, vw);
            const y = clamp(rect.top - pad, 0, vh);
            const width = Math.max(2, Math.min(vw - x, rect.width + pad * 2));
            const height = Math.max(2, Math.min(vh - y, rect.height + pad * 2));
            holes.appendChild(createSvgElement('rect', { x, y, width, height, rx: 12, fill: 'black' }));
            outlines.appendChild(createSvgElement('rect', { x, y, width, height, rx: 12 }));
        });

        // Position the explanation card against the primary control only.
        // This keeps the card and arrow anchored to the menu being explained.
        const union = {
            left: primaryItem.rect.left,
            top: primaryItem.rect.top,
            right: primaryItem.rect.right,
            bottom: primaryItem.rect.bottom,
            width: primaryItem.rect.width,
            height: primaryItem.rect.height
        };
        const placement = getCalloutPosition(card, union, primaryItem.rect, step, focusItems.map(item => item.rect));
        card.style.left = placement.left + 'px';
        card.style.top = placement.top + 'px';

        const target = primaryItem.rect;
        if (activeMode === 'assistant') {
            arrow.setAttribute('d', getAssistantArrowPath(card, target));
        } else {
            let sx, sy, cx, cy, ex, ey;
            if (placement.side === 'right') {
                sx = placement.left;
                sy = placement.top + Math.min(100, placement.height * .32);
                ex = target.right + 4;
                ey = target.centerY;
                cx = (sx + ex) / 2;
                cy = sy;
            } else if (placement.side === 'left') {
                sx = placement.left + placement.width;
                sy = placement.top + Math.min(100, placement.height * .32);
                ex = target.left - 4;
                ey = target.centerY;
                cx = (sx + ex) / 2;
                cy = sy;
            } else if (placement.side === 'top') {
                sx = placement.left + placement.width * .72;
                sy = placement.top + placement.height;
                ex = target.centerX;
                ey = target.top - 4;
                cx = sx;
                cy = (sy + ey) / 2;
            } else {
                sx = placement.left + placement.width * .72;
                sy = placement.top;
                ex = target.centerX;
                ey = target.bottom + 4;
                cx = sx;
                cy = (sy + ey) / 2;
            }
            arrow.setAttribute('d', `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`);
        }
        lastSpotlightTargets = found.map(item => item.id);
    }

    function clearSpotlight() {
        const backdrop = getElement('wp-tutorial-backdrop');
        const dialog = getElement('wp-tutorial-dialog');
        const arrow = getElement('wp-tutorial-arrow-path');
        const holes = getElement('wp-tutorial-mask-holes');
        const outlines = getElement('wp-tutorial-spotlight-outlines');
        const card = document.querySelector('#wp-tutorial-dialog .wp-tutorial-card');
        if (backdrop) backdrop.classList.add('hidden');
        if (dialog) {
            dialog.classList.remove('wp-tutorial-intro', 'wp-tutorial-guided');
        }
        if (card) {
            card.style.left = '';
            card.style.top = '';
        }
        if (arrow) arrow.setAttribute('d', '');
        holes?.replaceChildren();
        outlines?.replaceChildren();
        lastSpotlightTargets = [];
        document.body.classList.remove('wp-tutorial-intro', 'wp-tutorial-guided');
    }

    function positionGuidedStep(step) {
        if (!step || !step.targets?.length) return;
        const dialog = getElement('wp-tutorial-dialog');
        const card = document.querySelector('#wp-tutorial-dialog .wp-tutorial-card');
        if (!dialog || !card) return;
        dialog.classList.add('wp-tutorial-guided');
        dialog.classList.remove('wp-tutorial-intro');
        document.body.classList.add('wp-tutorial-guided');
        document.body.classList.remove('wp-tutorial-intro');
        const backdrop = getElement('wp-tutorial-backdrop');
        if (backdrop) backdrop.classList.remove('hidden');
        card.style.left = '16px';
        card.style.top = '16px';
        window.requestAnimationFrame(() => drawSpotlight(step));
    }

    function renderStep() {
        const steps = getSteps(activeMode);
        const step = steps[activeStepIndex];
        if (!step) return;

        // Restore the ordinary starting tab before switching to the next guided section.
        if (activeMode === 'operator') setTutorialDropdown(Boolean(step.openDropdown));
        if (step.tab) {
            if (activeMode === 'assistant' && typeof switchAssistantTab === 'function') {
                switchAssistantTab(step.tab, { keepDrawerState: true });
            } else if (activeMode === 'operator' && typeof switchTab === 'function') {
                switchTab(step.tab);
            }
        }

        const iconWrap = getElement('wp-tutorial-icon-wrap');
        if (iconWrap) iconWrap.innerHTML = '<i data-lucide="' + step.icon + '" class="w-6 h-6"></i>';

        setText('wp-tutorial-category', step.category);
        setText('wp-tutorial-title', step.title);
        setText('wp-tutorial-description', step.description);
        setText('wp-tutorial-location', step.location);

        const locationWrap = getElement('wp-tutorial-location-wrap');
        if (locationWrap) locationWrap.classList.toggle('hidden', !step.location);

        const focusHint = getElement('wp-tutorial-focus-hint');
        if (focusHint) focusHint.classList.toggle('hidden', Boolean(step.intro));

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
                : 'Lanjut <i data-lucide="arrow-right" class="w-4 h-4"></i>';
        }

        const dialog = getElement('wp-tutorial-dialog');
        const backdrop = getElement('wp-tutorial-backdrop');
        const isIntro = Boolean(step.intro) || activeStepIndex === 0;
        if (dialog) {
            dialog.classList.toggle('wp-tutorial-intro', isIntro);
            dialog.classList.toggle('wp-tutorial-guided', !isIntro && Boolean(step.targets?.length));
        }
        document.body.classList.toggle('wp-tutorial-intro', isIntro);
        document.body.classList.toggle('wp-tutorial-guided', !isIntro && Boolean(step.targets?.length));
        if (backdrop) backdrop.classList.remove('hidden');

        if (window.lucide) window.lucide.createIcons();

        const renderVersion = ++activeRenderVersion;
        if (activeMode === 'assistant') {
            document.body.classList.add('wp-tutorial-assistant');
            syncAssistantDrawer(Boolean(step.drawerOpen)).then(() => {
                if (renderVersion !== activeRenderVersion || activeMode !== 'assistant') return;
                if (isIntro) {
                    const card = document.querySelector('#wp-tutorial-dialog .wp-tutorial-card');
                    if (card) { card.style.left = ''; card.style.top = ''; }
                } else if (step.targets?.length) {
                    positionGuidedStep(step);
                }
            });
        } else {
            document.body.classList.remove('wp-tutorial-assistant');
            if (isIntro) {
                const card = document.querySelector('#wp-tutorial-dialog .wp-tutorial-card');
                if (card) { card.style.left = ''; card.style.top = ''; }
            } else if (step.targets?.length) {
                positionGuidedStep(step);
            }
        }
    }

    function closeTutorial(completed) {
        const dialog = getElement('wp-tutorial-dialog');
        if (completed) saveCompleted(activeMode);
        setTutorialDropdown(false);
        clearSpotlight();
        if (dialog) dialog.classList.add('hidden');
        document.body.classList.remove('wp-tutorial-open', 'wp-tutorial-intro', 'wp-tutorial-guided', 'wp-tutorial-assistant');
        activeRenderVersion += 1;

        if (activeMode === 'assistant') {
            if (typeof toggleAssistantMenu === 'function') toggleAssistantMenu(false);
            if (typeof switchAssistantTab === 'function') switchAssistantTab('lyrics');
        } else if (typeof switchTab === 'function') {
            switchTab('alkitab');
        }
    }

    function startTutorial(mode) {
        // Tutorial dimatikan sementara agar tidak menutupi workspace saat masuk mode.
        if (!TUTORIAL_ENABLED) return;
        const selectedMode = mode === 'assistant' ? 'assistant' : 'operator';
        if (isCompleted(selectedMode)) return;

        const dialog = getElement('wp-tutorial-dialog');
        if (!dialog) return;

        activeMode = selectedMode;
        activeStepIndex = 0;
        document.body.classList.toggle('wp-tutorial-assistant', selectedMode === 'assistant');
        setTutorialDropdown(false);
        clearSpotlight();
        document.body.classList.add('wp-tutorial-open');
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
        const tutorialBackdrop = getElement('wp-tutorial-backdrop');
        const tutorialDialog = getElement('wp-tutorial-dialog');
        if (tutorialBackdrop && tutorialBackdrop.parentElement !== document.body) {
            document.body.appendChild(tutorialBackdrop);
        }
        if (tutorialDialog && tutorialDialog.parentElement !== document.body) {
            document.body.appendChild(tutorialDialog);
        }

        const next = getElement('wp-tutorial-next');
        const previous = getElement('wp-tutorial-prev');
        const skip = getElement('wp-tutorial-skip');

        next?.addEventListener('click', nextStep);
        previous?.addEventListener('click', previousStep);
        skip?.addEventListener('click', skipTutorial);

        document.addEventListener('click', event => {
            const dialog = getElement('wp-tutorial-dialog');
            if (!dialog || dialog.classList.contains('hidden')) return;
            if (!dialog.classList.contains('wp-tutorial-guided')) return;
            const card = dialog.querySelector('.wp-tutorial-card');
            if (card && card.contains(event.target)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
        }, true);

        const scheduleSpotlightReposition = () => {
            if (repositionFramePending) return;
            repositionFramePending = true;
            window.requestAnimationFrame(() => {
                repositionFramePending = false;
                if (!getElement('wp-tutorial-dialog')?.classList.contains('wp-tutorial-guided')) return;
                const step = getSteps(activeMode)[activeStepIndex];
                if (!step) return;

                if (activeMode === 'assistant') {
                    const renderVersion = activeRenderVersion;
                    syncAssistantDrawer(Boolean(step.drawerOpen)).then(() => {
                        if (renderVersion !== activeRenderVersion || activeMode !== 'assistant') return;
                        positionGuidedStep(step);
                    });
                } else {
                    positionGuidedStep(step);
                }
            });
        };

        window.addEventListener('resize', scheduleSpotlightReposition);
        window.addEventListener('scroll', scheduleSpotlightReposition, true);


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
