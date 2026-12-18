/* WebPresenter Pro — camera, sermon slides, media gallery, and live background controls. fileToBase64() is shared from songs.js. */

function hasRemoteMasterOnAnotherDevice() {
    return typeof isWppRemoteDevice === 'function' && isWppRemoteDevice();
}

function updateCameraButtonUI() {
    const btn = document.getElementById('btn-camera-live');
    const txt = document.getElementById('txt-camera-live');
    if (!btn || !txt) return;

    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        const cameraOn = wppLiveStateCache?.cameraOn === true;
        const canUse = wppRemoteStatus === 'connected';
        btn.disabled = !canUse;
        btn.className = cameraOn
            ? "bg-rose-700 text-white border border-rose-600 rounded-xl py-3 flex flex-col items-center justify-center gap-1 transition"
            : "bg-gray-800 hover:bg-gray-700 text-purple-400 border border-gray-700 rounded-xl py-3 flex flex-col items-center justify-center gap-1 transition";
        txt.textContent = cameraOn ? "Kamera PC On" : "Kamera PC Off";
        btn.title = "Mengendalikan kamera komputer Master, bukan kamera perangkat ini.";
        btn.setAttribute('aria-pressed', cameraOn ? 'true' : 'false');
        return;
    }

    // Jika komputer lain sedang menjadi Master, tombol ini adalah remote camera
    // dan tidak boleh meminta webcam perangkat pengendali.
    if (hasRemoteMasterOnAnotherDevice()) {
        btn.className = remoteMasterCameraLive
            ? "bg-rose-700 text-white border border-rose-600 rounded-xl py-3 flex flex-col items-center justify-center gap-1 transition shadow-lg shadow-rose-950"
            : "bg-sky-950 hover:bg-sky-900 text-sky-300 border border-sky-800 rounded-xl py-3 flex flex-col items-center justify-center gap-1 transition";
        txt.textContent = remoteMasterCameraLive ? "Kamera PC On" : "Kamera PC Off";
        btn.title = "Mengendalikan kamera komputer Master, bukan kamera Chromebook ini.";
        btn.setAttribute('aria-pressed', remoteMasterCameraLive ? 'true' : 'false');
        return;
    }

    btn.title = "Mengaktifkan atau mematikan kamera pada komputer ini.";
    if (isCameraLive) {
        btn.className = "bg-rose-600 text-white border border-rose-500 rounded-xl py-3 flex flex-col items-center justify-center gap-1 transition shadow-lg shadow-rose-950";
        txt.textContent = "Kamera On";
        btn.setAttribute('aria-pressed', 'true');
    } else {
        btn.className = "bg-gray-800 hover:bg-gray-700 text-purple-400 border border-gray-700 rounded-xl py-3 flex flex-col items-center justify-center gap-1 transition";
        txt.textContent = "Kamera Off";
        btn.setAttribute('aria-pressed', 'false');
    }
}

function toggleLiveCamera() {
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        const cameraOn = wppLiveStateCache?.cameraOn === true;
        sendWppRemoteCommand(cameraOn ? 'CAMERA_OFF' : 'CAMERA_ON', {});
        return;
    }
    // Pada perangkat pengendali, selalu kirim perintah ke Master aktif.
    // Jangan membaca getUserMedia dari perangkat yang sedang me-remote.
    if (hasRemoteMasterOnAnotherDevice()) {
        sendCloudRemoteCommand('camera');
        return;
    }
    if (isCameraLive) {
        turnOffCamera();
        return;
    }
    return turnOnCamera();
}

async function turnOnCamera() {
    // Multi-Device Remote tidak pernah meminta getUserMedia pada perangkat pengendali.
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        await sendWppRemoteCommand('CAMERA_ON', {});
        return false;
    }
    // Pengaman tambahan: perangkat non-Master tidak boleh pernah meminta kamera lokal.
    if (hasRemoteMasterOnAnotherDevice()) {
        sendCloudRemoteCommand('camera');
        return false;
    }
    // Kamera hanya boleh diminta oleh workspace Operator/master, bukan halaman Remote atau output.
    const query = new URLSearchParams(window.location.search);
    if (currentAppAccessMode !== 'operator' || query.has('view')) {
        showToast('Kamera Dikendalikan Master', 'Aktifkan kamera dari komputer Operator yang menjadi Master Remote.', 'warning');
        return false;
    }
    if (isCameraLive && cameraStream) return true;

    if (configBg.type !== 'camera') {
        savedBg = Object.assign({}, configBg);
    }
    // Simpan kondisi tampilan sebelumnya agar saat kamera OFF semuanya kembali.
    savedCameraActionStates = { ...actionStates };

    const btn = document.getElementById('btn-camera-live');
    if (btn) btn.disabled = true;

    try {
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
            throw new Error('Browser tidak mendukung akses kamera. Buka WebPresenter melalui HTTPS dan gunakan browser yang mendukung kamera.');
        }

        cameraStream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false
        });
        isCameraLive = true;
        updateCameraButtonUI();

        // Kamera aktif menampilkan latar video tanpa teks slide.
        actionStates.clear = true;
        actionStates.black = false;
        actionStates.logo = false;
        updateActionButtonsUI();

        applyBg('camera', true);
        updateOperatorPreviews();

        if (typeof broadcastCameraStreamToOutputs === 'function') {
            broadcastCameraStreamToOutputs();
        }
        showToast('Kamera Aktif', 'Kamera komputer Operator sekarang menjadi sumber kamera untuk layar output.', 'success');
        return true;
    } catch (error) {
        isCameraLive = false;
        cameraStream = null;
        updateCameraButtonUI();
        console.error('Kamera komputer Operator gagal diaktifkan.', error);
        showToast('Kamera Gagal Aktif', error.message || 'Izin kamera ditolak atau kamera tidak tersedia.', 'error');
        return false;
    } finally {
        if (btn) btn.disabled = false;
    }
}

function turnOffCamera() {
    // Kamera remote selalu dikendalikan pada PC Master, bukan kamera lokal.
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        sendWppRemoteCommand('CAMERA_OFF', {});
        return;
    }
    if (!isCameraLive && !cameraStream) {
        updateCameraButtonUI();
        return;
    }

    isCameraLive = false;
    const streamToStop = cameraStream;
    cameraStream = null;
    updateCameraButtonUI();

    // Kembalikan status Clear/Black/Logo persis seperti sebelum kamera dinyalakan.
    if (savedCameraActionStates) {
        actionStates = { ...savedCameraActionStates };
        savedCameraActionStates = null;
        updateActionButtonsUI();
    }

    // Tutup panggilan WebRTC agar semua layar berhenti menerima kamera master.
    if (typeof stopCameraStreamsToOutputs === 'function') {
        stopCameraStreamsToOutputs();
    }

    applyBg(savedBg.type, savedBg.value);
    updateOperatorPreviews();

    if (streamToStop) {
        streamToStop.getTracks().forEach(track => track.stop());
    }
}

function updateSermonDisplayClearButtonUI() {
        const button = document.getElementById('btn-sermon-display-clear');
        const label = document.getElementById('txt-sermon-display-clear');
        if (!button || !label) return;

        const isRemote = typeof isWppRemoteDevice === 'function' && isWppRemoteDevice();
        const remoteLive = isRemote ? (wppLiveStateCache || {}) : {};
        const isCleared = isRemote ? remoteLive.sermonDisplayCleared === true : sermonDisplayCleared;
        const hasActiveSlide = isRemote
            ? remoteLive.mode === 'sermon' && Number(remoteLive.slideIndex) >= 0
            : currentMode === 'sermon' && Boolean(sermonSlidesArray[currentSermonIndex]);
        const hasPermission = !isRemote || (wppRemoteStatus === 'approved' && wppRemotePermissions.slides === true);
        button.disabled = !hasActiveSlide || !hasPermission;
        button.setAttribute('aria-pressed', isCleared ? 'true' : 'false');

        if (isCleared) {
            button.className = 'w-full bg-amber-700 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-white border border-amber-600 rounded-lg px-3 py-2 text-[11px] font-semibold flex items-center justify-center gap-2 transition mb-3';
            label.textContent = 'Tampilkan Kembali Slide Khotbah';
            button.title = 'Tampilkan kembali gambar PPT yang sedang dipilih';
        } else {
            button.className = 'w-full bg-gray-800 hover:bg-gray-700 disabled:opacity-40 disabled:cursor-not-allowed text-rose-300 border border-gray-700 rounded-lg px-3 py-2 text-[11px] font-semibold flex items-center justify-center gap-2 transition mb-3';
            label.textContent = 'Clear Tampilan Khotbah';
            button.title = 'Kosongkan sementara tampilan PPT tanpa menghapus file slide';
        }
    }

    function toggleSermonDisplayClear() {
        if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
            sendWppRemoteCommand('SERMON_DISPLAY_CLEAR', {});
            return;
        }
        const hasActiveSlide = currentMode === 'sermon' && Boolean(sermonSlidesArray[currentSermonIndex]);
        if (!hasActiveSlide) {
            showToast('Tidak Ada Slide Aktif', 'Pilih salah satu gambar PPT khotbah terlebih dahulu.', 'warning');
            return;
        }

        sermonDisplayCleared = !sermonDisplayCleared;
        updateSermonDisplayClearButtonUI();
        updateOperatorPreviews();
        broadcastState();

        showToast(
            sermonDisplayCleared ? 'Tampilan Khotbah Dibersihkan' : 'Slide Khotbah Ditampilkan',
            sermonDisplayCleared
                ? 'Gambar PPT disembunyikan sementara. File dan slide terpilih tetap tersimpan.'
                : 'Gambar PPT yang dipilih ditampilkan kembali.',
            'success'
        );
    }

    function initSermonDB() {
        let request = indexedDB.open("SermonPresenterDB", 1);
        request.onupgradeneeded = (e) => {
            let db = e.target.result;
            if (!db.objectStoreNames.contains("sermon_slides")) {
                db.createObjectStore("sermon_slides", { keyPath: "id", autoIncrement: true });
            }
        };
        request.onsuccess = (e) => {
            sermonDb = e.target.result;
            loadSermonSlides();
        };
    }

    function loadSermonSlides() {
        if (!sermonDb) return;
        let transaction = sermonDb.transaction("sermon_slides", "readonly");
        let store = transaction.objectStore("sermon_slides");
        let request = store.getAll();
        request.onsuccess = () => {
            sermonSlidesArray = request.result || [];
            renderSermonList();
            updateSermonDisplayClearButtonUI();
            if (typeof publishWppMasterCatalog === 'function') publishWppMasterCatalog();
        };
    }

    function saveSermonSlide(slideObj) {
        return new Promise((resolve) => {
            let transaction = sermonDb.transaction("sermon_slides", "readwrite");
            let store = transaction.objectStore("sermon_slides");
            let request = store.add(slideObj);
            request.onsuccess = () => resolve();
        });
    }

    async function clearSermonSlides() {
        if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
            showToast('Koleksi Khotbah PC Master', 'Slide khotbah dikelola dari komputer Master.', 'warning');
            return;
        }
        if (await customConfirm("Hapus Slide", "Apakah Anda yakin ingin menghapus semua gambar slide khotbah? Memori browser akan dikosongkan.")) {
            let transaction = sermonDb.transaction("sermon_slides", "readwrite");
            let store = transaction.objectStore("sermon_slides");
            let request = store.clear();
            request.onsuccess = () => {
                sermonSlidesArray = [];
                currentSermonIndex = -1;
                sermonDisplayCleared = false;
                updateSermonDisplayClearButtonUI();
                if (currentMode === 'sermon') {
                    currentMode = '';
                    updateOperatorPreviews();
                    broadcastState();
                }
                renderSermonList();
                if (typeof publishWppMasterCatalog === 'function') publishWppMasterCatalog();
                showToast("Dihapus", "Seluruh slide khotbah berhasil dikosongkan.", "success");
            };
        }
    }

    async function handleSermonUpload(event) {
        if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
            showToast('Koleksi Khotbah PC Master', 'Unggah slide khotbah dari komputer Master, lalu pilih slide dari katalog bersama.', 'warning');
            if (event?.target) event.target.value = '';
            return;
        }
        const files = Array.from(event.target.files);
        if (files.length === 0) return;

        files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

        const badge = document.getElementById('sermon-counter-badge');
        if (badge) badge.textContent = "Memproses...";

        for (const file of files) {
            const base64Data = await fileToBase64(file);
            await saveSermonSlide({ name: file.name, data: base64Data });
        }

        event.target.value = ""; 
        loadSermonSlides();
        showToast("Unggah Berhasil", `${files.length} slide khotbah dimuat ke sistem.`, "success");
    }

    function renderSermonList() {
        const container = document.getElementById('sermon-list-container');
        const badge = document.getElementById('sermon-counter-badge');
        if (!container) return;
        if (typeof wppUpdateRemoteSermonList === 'function' && wppUpdateRemoteSermonList(container)) {
            updateSermonDisplayClearButtonUI();
            return;
        }

        container.innerHTML = '';
        if (badge) badge.textContent = `${sermonSlidesArray.length} Slide`;
        updateSermonDisplayClearButtonUI();

        if (sermonSlidesArray.length === 0) {
            container.innerHTML = `
                <div id="sermon-empty-state" class="text-center py-8 text-gray-500 italic text-[11px] border border-dashed border-gray-800 rounded-lg p-4">
                  Belum ada slide. Silakan upload gambar slide khotbah (JPEG/PNG) yang diekspor dari PPT.
                </div>`;
            return;
        }

        sermonSlidesArray.forEach((slide, idx) => {
            const item = document.createElement('div');
            const isActive = (currentMode === 'sermon' && idx === currentSermonIndex);
            item.className = `p-2 bg-gray-800/40 border ${isActive ? 'border-blue-500 bg-blue-950/20' : 'border-gray-800'} hover:border-blue-500 rounded-lg cursor-pointer transition flex flex-col gap-1.5`;
            item.innerHTML = `
                <div class="aspect-[16/9] w-full bg-black rounded overflow-hidden shadow-inner">
                    <img src="${slide.data}" alt="${slide.name}" class="w-full h-full object-contain">
                </div>
                <div class="flex items-center justify-between px-1">
                    <span class="text-[10px] font-mono bg-gray-900 text-gray-400 px-1.5 py-0.5 rounded font-bold">${idx + 1}</span>
                    <span class="text-[10px] text-gray-400 truncate max-w-[150px] font-medium">${slide.name}</span>
                </div>
            `;
            item.onclick = () => selectSermonSlide(idx);
            container.appendChild(item);
        });
    }

    function selectSermonSlide(idx) {
        if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
            const slides = (wppCatalogCache.sermonSlides || []).map(item => ({
                label: String(item.name || `Slide ${Number(item.index) + 1}`),
                text: String(item.name || '')
            }));
            wppLoadRemoteQueue('sermon', 'Khotbah PPT PC Master', 'Slide khotbah JPEG pada PC Master.', slides, Number(idx));
            return;
        }
        if (!Number.isInteger(Number(idx)) || Number(idx) < 0 || Number(idx) >= sermonSlidesArray.length) return;
        turnOffCamera();
        actionStates.clear = false;
        updateActionButtonsUI();
        currentMode = 'sermon';
        if (typeof wppActiveQueueSourceType !== 'undefined') wppActiveQueueSourceType = '';
        currentSermonIndex = idx;
        activeSlideIndex = idx;
        sermonDisplayCleared = false;
        updateSermonDisplayClearButtonUI();
        
        const items = document.getElementById('sermon-list-container').children;
        Array.from(items).forEach((item, index) => {
            if (index === idx) {
                item.classList.add('border-blue-500', 'bg-blue-950/20');
                item.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            } else {
                item.classList.remove('border-blue-500', 'bg-blue-950/20');
            }
        });

        const queueItems = document.getElementById('slides-queue-container').children;
        Array.from(queueItems).forEach(item => {
            item.className = 'p-3 rounded-lg border text-left transition cursor-pointer slide-item group bg-gray-900/60 border-gray-800 hover:border-gray-700';
        });

        document.getElementById('active-content-title').innerHTML = `<span class="w-2 h-2 rounded-full bg-amber-500"></span> Khotbah PPT: ${sermonSlidesArray[idx].name}`;
        document.getElementById('active-content-subtitle').textContent = `Slide khotbah JPEG aktif saat ini. Kontrol navigasi dengan keyboard.`;

        renderQueue();
        updateOperatorPreviews();
        if (typeof wppPublishActiveQueueIndex === 'function') wppPublishActiveQueueIndex();
        broadcastState();
    }

function initMediaDB() {
        let request = indexedDB.open("MediaPresenterDB", 1);
        request.onupgradeneeded = (e) => {
            let db = e.target.result;
            if (!db.objectStoreNames.contains("media_gallery")) {
                db.createObjectStore("media_gallery", { keyPath: "id", autoIncrement: true });
            }
        };
        request.onsuccess = (e) => {
            mediaDb = e.target.result;
            loadMediaGallery();
        };
    }

    function loadMediaGallery() {
        if (!mediaDb) return;
        let transaction = mediaDb.transaction("media_gallery", "readonly");
        let store = transaction.objectStore("media_gallery");
        let request = store.getAll();
        request.onsuccess = () => {
            mediaGalleryArray = request.result || [];
            renderMediaGallery();
            if (typeof publishWppMasterCatalog === 'function') publishWppMasterCatalog();
        };
    }

    function saveMediaGalleryItem(itemObj) {
        return new Promise((resolve) => {
            let transaction = mediaDb.transaction("media_gallery", "readwrite");
            let store = transaction.objectStore("media_gallery");
            let request = store.add(itemObj);
            request.onsuccess = () => resolve();
        });
    }

    async function clearMediaGallery() {
        if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
            showToast('Galeri PC Master', 'Katalog background hanya dapat diubah dari komputer Master.', 'warning');
            return;
        }
        if (await customConfirm("Hapus Galeri", "Apakah Anda yakin ingin menghapus semua latar belakang dari memori galeri?")) {
            let transaction = mediaDb.transaction("media_gallery", "readwrite");
            let store = transaction.objectStore("media_gallery");
            let request = store.clear();
            request.onsuccess = () => {
                mediaGalleryArray = [];
                renderMediaGallery();
                if (typeof publishWppMasterCatalog === 'function') publishWppMasterCatalog();
                showToast("Dihapus", "Semua item galeri media berhasil dikosongkan.", "success");
            };
        }
    }

    async function handleGalleryUpload(event) {
        if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
            showToast('Perpustakaan Master', 'Upload background dilakukan pada PC Master. Pilih item dari katalog yang dibagikan.', 'warning');
            if (event?.target) event.target.value = '';
            return;
        }
        const files = Array.from(event.target.files);
        if (files.length === 0) return;

        for (const file of files) {
            const base64Data = await fileToBase64(file);
            const isVideo = file.type.startsWith('video/');
            await saveMediaGalleryItem({ name: file.name, type: isVideo ? 'video' : 'image', data: base64Data });
        }

        event.target.value = ""; 
        loadMediaGallery();
        showToast("Galeri Diperbarui", `${files.length} media latar belakang berhasil disimpan.`, "success");
    }

    function renderMediaGallery() {
        const container = document.getElementById('media-gallery-container');
        if (!container) return;
        if (typeof wppUpdateRemoteMediaGallery === 'function' && wppUpdateRemoteMediaGallery(container)) return;

        if (mediaGalleryArray.length === 0) {
            container.innerHTML = `
                <div id="media-empty-state" class="text-center py-4 text-gray-500 italic text-[11px] border border-dashed border-gray-800 rounded-lg p-3">
                  Belum ada media tersimpan. Silakan upload file Gambar/GIF/Video.
                </div>`;
            return;
        }

        container.innerHTML = '<div class="grid grid-cols-2 gap-2"></div>';
        const grid = container.firstChild;

        mediaGalleryArray.forEach((item) => {
            const box = document.createElement('div');
            box.className = "bg-gray-800 p-1.5 rounded-lg border border-gray-750 cursor-pointer hover:border-purple-500 transition group relative overflow-hidden";
            
            let previewHtml = '';
            if (item.type === 'video') {
                previewHtml = `<video src="${item.data}" class="w-full h-16 object-cover rounded bg-black"></video><div class="absolute top-2 left-2 bg-black/60 p-1 rounded text-white shadow-md"><i data-lucide="video" class="w-3 h-3"></i></div>`;
            } else {
                previewHtml = `<img src="${item.data}" class="w-full h-16 object-cover rounded bg-black">`;
            }

            box.innerHTML = `
                ${previewHtml}
                <div class="mt-1 text-[9px] text-gray-400 truncate text-center font-medium">${item.name}</div>
            `;
            box.onclick = () => applyBg(item.type, item.data);
            grid.appendChild(box);
        });

        if (window.lucide) {
            lucide.createIcons();
        }
    }

function handleBgUpload(event) {
        if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
            showToast('Background PC Master', 'Unggah background dari komputer Master, lalu pilih dari katalog bersama.', 'warning');
            if (event?.target) event.target.value = '';
            return;
        }
        const file = event.target.files[0];
        if (!file) return;
        const statusEl = document.getElementById('bg-upload-status');
        if(statusEl) statusEl.textContent = "Membaca file media...";

        const reader = new FileReader();
        reader.onload = function(e) {
            const dataUrl = e.target.result;
            const isVideo = file.type.startsWith('video/');
            const bgType = isVideo ? 'video' : 'image';
            
            applyBg(bgType, dataUrl);
            if(statusEl) statusEl.innerHTML = `<span class="text-green-400 font-medium flex items-center gap-1"><i data-lucide="check" class="w-3.5 h-3.5"></i> Live Background (${bgType}) Diterapkan!</span>`;
            showToast("Latar Belakang Diubah", "Latar belakang langsung berhasil diterapkan pada visual jemaat.", "success");
            if (window.lucide) {
                lucide.createIcons();
            }
        };
        reader.readAsDataURL(file);
    }

function applyLiveBackgroundStyles(element, bgObj) {
        if(!element || !bgObj) return;
        
        const oldVideo = element.querySelector('.bg-video-loop');
        const isSameLiveSource = oldVideo && (
            (bgObj.type === 'camera' && oldVideo.dataset.bgType === 'camera') ||
            (bgObj.type === 'video' && oldVideo.dataset.bgType === 'video' && oldVideo.dataset.bgValue === String(bgObj.value || ''))
        );

        // Kamera berasal dari satu stream komputer Operator. Jika stream tiba setelah state,
        // pasangkan stream ke elemen video yang sudah dibuat tanpa meminta kamera lokal lagi.
        if (isSameLiveSource) {
            oldVideo.style.opacity = (element.id === 'monitor-stage-bg' || element.id === 'stage-view') ? '0.35' : '1';
            if (bgObj.type === 'camera' && cameraStream && oldVideo.srcObject !== cameraStream) {
                oldVideo.srcObject = cameraStream;
                oldVideo.play().catch(err => console.log("Kamera autoplay ditangguhkan browser:", err));
            }
            return;
        }

        if(oldVideo) {
            // Jangan hentikan stream kamera bersama hanya karena satu elemen output diganti.
            if(oldVideo.srcObject && oldVideo.dataset.bgType !== 'camera') {
                oldVideo.srcObject.getTracks().forEach(t => t.stop());
            }
            oldVideo.remove();
        }

        if (bgObj.type === 'color') {
            element.style.backgroundImage = 'none';
            element.style.backgroundColor = bgObj.value;
        } else if (bgObj.type === 'gradient') {
            element.style.backgroundImage = bgObj.value;
        } else if (bgObj.type === 'image') {
            element.style.backgroundImage = `url('${bgObj.value}')`;
            element.style.backgroundSize = 'cover';
            element.style.backgroundPosition = 'center';
        } else if (bgObj.type === 'video' || bgObj.type === 'camera') {
            element.style.backgroundImage = 'none';
            element.style.backgroundColor = '#000000';
            
            const video = document.createElement('video');
            video.className = 'bg-video-loop absolute inset-0 w-full h-full object-cover pointer-events-none';
            video.dataset.bgType = bgObj.type;
            video.dataset.bgValue = String(bgObj.value || '');
            video.style.zIndex = '0';
            video.autoplay = true;
            if (bgObj.type === 'video') video.loop = true;
            video.muted = true;
            video.playsInline = true;
            
            if(element.id === 'monitor-stage-bg' || element.id === 'stage-view') {
                video.style.opacity = '0.35'; 
            }

            if (element.style.position !== 'absolute' && element.style.position !== 'relative') {
                element.style.position = 'relative';
            }
            
            Array.from(element.children).forEach(child => {
                if(child !== video) {
                    child.style.zIndex = '10';
                }
            });
            element.appendChild(video);

            if (bgObj.type === 'video') {
                video.src = bgObj.value;
                video.play().catch(err => console.log("Autoplay ditangguhkan browser:", err));
            } else if (bgObj.type === 'camera') {
                // Tidak pernah memanggil getUserMedia di halaman output/Remote.
                // Video hanya tampil bila stream dari komputer Operator sudah diterima.
                if (cameraStream) {
                    video.srcObject = cameraStream;
                    video.play().catch(err => console.log("Kamera autoplay ditangguhkan browser:", err));
                }
            }
        }
    }


function applyBg(type, value) {
        if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
            wppSendBackgroundSelection(type, value);
            return;
        }
        configBg = { type: type, value: value };
        const monJemaatBg = document.getElementById('monitor-jemaat-bg');
        if(monJemaatBg) applyLiveBackgroundStyles(monJemaatBg, configBg);
        
        const monStageBg = document.getElementById('monitor-stage-bg');
        if(monStageBg) applyLiveBackgroundStyles(monStageBg, configBg);
        
        try {
            localStorage.setItem('configBg', JSON.stringify(configBg));
        } catch(e) {
            console.warn("Ukuran file media besar, disinkronkan langsung via memori.");
        }
        broadcastState();
        if (typeof publishWppMasterCatalog === 'function') publishWppMasterCatalog();
    }