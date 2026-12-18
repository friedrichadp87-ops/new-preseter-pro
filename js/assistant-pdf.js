/* WebPresenter Pro — device-local PDF library for WL & preacher workspace.
   PDF files stay in this browser/app installation. They are not uploaded to Firebase. */
let assistantPdfFiles = [];
let assistantPdfCurrentFile = null;
let assistantPdfDocument = null;
let assistantPdfRenderTask = null;
let assistantPdfPageNumber = 1;
let assistantPdfScale = 1;
let assistantPdfListLoading = false;
let assistantPdfDbPromise = null;

const ASSISTANT_PDF_DB_NAME = 'WebPresenterPdfDB';
const ASSISTANT_PDF_DB_VERSION = 1;
const ASSISTANT_PDF_STORE_NAME = 'documents';
const ASSISTANT_PDF_MAX_BYTES = 25 * 1024 * 1024;
const ASSISTANT_PDF_LIBRARY_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
const ASSISTANT_PDF_WORKER_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
let assistantPdfLibraryPromise = null;

function assistantPdfElement(id) { return document.getElementById(id); }

function assistantPdfLoadLibrary() {
    if (window.pdfjsLib) {
        assistantPdfInitialize();
        return Promise.resolve(window.pdfjsLib);
    }
    if (assistantPdfLibraryPromise) return assistantPdfLibraryPromise;

    assistantPdfLibraryPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = ASSISTANT_PDF_LIBRARY_URL;
        script.async = true;
        script.onload = () => {
            if (!window.pdfjsLib) {
                assistantPdfLibraryPromise = null;
                script.remove();
                reject(new Error('Mesin pembaca PDF gagal diinisialisasi.'));
                return;
            }
            try {
                assistantPdfInitialize();
                resolve(window.pdfjsLib);
            } catch (error) {
                assistantPdfLibraryPromise = null;
                script.remove();
                reject(error);
            }
        };
        script.onerror = () => {
            assistantPdfLibraryPromise = null;
            script.remove();
            reject(new Error('Library PDF.js tidak dapat dimuat. Periksa koneksi internet.'));
        };
        document.head.appendChild(script);
    });

    return assistantPdfLibraryPromise;
}

function assistantPdfSetStatus(message, theme) {
    const status = assistantPdfElement('assistant-pdf-status');
    if (!status) return;
    status.textContent = String(message || '');
    status.className = 'shrink-0 px-3 py-2 border-t border-gray-800 text-[10px] ' +
        (theme === 'error' ? 'text-rose-400' : (theme === 'success' ? 'text-emerald-400' : 'text-gray-500'));
}

function assistantPdfShowPlaceholder(message) {
    const placeholder = assistantPdfElement('assistant-pdf-placeholder');
    const canvas = assistantPdfElement('assistant-pdf-canvas');
    if (placeholder) {
        placeholder.classList.remove('hidden');
        const detail = placeholder.querySelector('div:last-child');
        if (detail && message) detail.textContent = message;
    }
    if (canvas) canvas.classList.add('hidden');
}

function assistantPdfInitialize() {
    if (!window.pdfjsLib) throw new Error('PDF.js belum berhasil dimuat. Periksa koneksi internet saat membuka aplikasi.');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = ASSISTANT_PDF_WORKER_URL;
}

function openAssistantPdfDatabase() {
    if (assistantPdfDbPromise) return assistantPdfDbPromise;
    assistantPdfDbPromise = new Promise((resolve, reject) => {
        if (!window.indexedDB) {
            reject(new Error('Browser/aplikasi ini tidak mendukung penyimpanan lokal IndexedDB.'));
            assistantPdfDbPromise = null;
            return;
        }
        const request = indexedDB.open(ASSISTANT_PDF_DB_NAME, ASSISTANT_PDF_DB_VERSION);
        request.onupgradeneeded = event => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(ASSISTANT_PDF_STORE_NAME)) {
                const store = db.createObjectStore(ASSISTANT_PDF_STORE_NAME, { keyPath: 'id', autoIncrement: true });
                store.createIndex('createdAt', 'createdAt', { unique: false });
            }
        };
        request.onsuccess = () => {
            const db = request.result;
            db.onversionchange = () => db.close();
            resolve(db);
        };
        request.onerror = () => {
            assistantPdfDbPromise = null;
            reject(request.error || new Error('Database PDF lokal tidak dapat dibuka.'));
        };
        request.onblocked = () => {
            assistantPdfSetStatus('Tutup tab WebPresenter lain yang masih terbuka, lalu muat ulang aplikasi.', 'error');
        };
    });
    return assistantPdfDbPromise;
}

async function assistantPdfRequest(mode, operation) {
    const db = await openAssistantPdfDatabase();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(ASSISTANT_PDF_STORE_NAME, mode);
        const store = transaction.objectStore(ASSISTANT_PDF_STORE_NAME);
        let result;
        let request;
        try {
            request = operation(store);
        } catch (error) {
            reject(error);
            return;
        }
        if (request) {
            request.onsuccess = () => { result = request.result; };
            request.onerror = () => reject(request.error || new Error('Operasi database PDF gagal.'));
        }
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = () => reject(transaction.error || new Error('Transaksi penyimpanan PDF gagal.'));
        transaction.onabort = () => reject(transaction.error || new Error('Transaksi penyimpanan PDF dibatalkan.'));
    });
}

function assistantPdfFormatSize(bytes) {
    const value = Number(bytes || 0);
    if (value < 1024 * 1024) return Math.max(1, Math.round(value / 1024)) + ' KB';
    return (value / (1024 * 1024)).toFixed(1) + ' MB';
}

async function assistantPdfRefreshStorageInfo() {
    const info = assistantPdfElement('assistant-pdf-storage-info');
    if (!info) return;
    if (!navigator.storage || !navigator.storage.estimate) {
        info.textContent = 'Penyimpanan perangkat';
        return;
    }
    try {
        const estimate = await navigator.storage.estimate();
        const usage = Number(estimate.usage || 0);
        const quota = Number(estimate.quota || 0);
        info.textContent = quota
            ? 'Terpakai ' + assistantPdfFormatSize(usage) + ' · Tersedia ' + assistantPdfFormatSize(Math.max(0, quota - usage))
            : 'Penyimpanan lokal perangkat';
    } catch (_) {
        info.textContent = 'Penyimpanan lokal perangkat';
    }
}

async function assistantPdfRequestPersistentStorage() {
    if (!navigator.storage || !navigator.storage.persist) return false;
    try {
        const alreadyPersistent = navigator.storage.persisted ? await navigator.storage.persisted() : false;
        return alreadyPersistent || await navigator.storage.persist();
    } catch (_) {
        return false;
    }
}

async function assistantPdfRenderFileList() {
    const container = assistantPdfElement('assistant-pdf-file-list');
    const count = assistantPdfElement('assistant-pdf-file-count');
    if (!container) return;
    if (count) count.textContent = assistantPdfFiles.length + ' PDF';
    container.textContent = '';
    if (!assistantPdfFiles.length) {
        const empty = document.createElement('div');
        empty.className = 'text-[11px] text-gray-500 text-center py-3';
        empty.textContent = 'Belum ada PDF di perangkat ini. Tekan Upload PDF untuk menambahkan materi.';
        container.appendChild(empty);
        await assistantPdfRefreshStorageInfo();
        return;
    }
    assistantPdfFiles.forEach(file => {
        const row = document.createElement('div');
        row.className = 'assistant-pdf-file-row' +
            (assistantPdfCurrentFile && assistantPdfCurrentFile.id === file.id ? ' is-active' : '');
        const openButton = document.createElement('button');
        openButton.type = 'button';
        openButton.className = 'assistant-pdf-file-open';
        openButton.title = file.name;
        const icon = document.createElement('span');
        icon.className = 'shrink-0 text-rose-400';
        icon.innerHTML = '<i data-lucide="file-text" class="w-4 h-4"></i>';
        const title = document.createElement('span');
        title.textContent = file.name;
        const meta = document.createElement('span');
        meta.className = 'shrink-0 text-[9px] text-gray-500';
        meta.textContent = assistantPdfFormatSize(file.size);
        openButton.append(icon, title, meta);
        openButton.addEventListener('click', () => openAssistantPdfDocument(file));
        row.appendChild(openButton);

        const exportButton = document.createElement('button');
        exportButton.type = 'button';
        exportButton.className = 'shrink-0 px-2 py-1 rounded bg-gray-800 hover:bg-sky-950 text-gray-400 hover:text-sky-300';
        exportButton.title = 'Unduh cadangan PDF';
        exportButton.innerHTML = '<i data-lucide="download" class="w-3.5 h-3.5"></i>';
        exportButton.addEventListener('click', () => assistantPdfExportDocument(file));
        row.appendChild(exportButton);

        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'shrink-0 px-2 py-1 rounded bg-gray-800 hover:bg-rose-950 text-gray-400 hover:text-rose-300';
        deleteButton.title = 'Hapus PDF dari perangkat ini';
        deleteButton.innerHTML = '<i data-lucide="trash-2" class="w-3.5 h-3.5"></i>';
        deleteButton.addEventListener('click', event => {
            event.stopPropagation();
            assistantPdfDeleteDocument(file);
        });
        row.appendChild(deleteButton);
        container.appendChild(row);
    });
    if (window.lucide) window.lucide.createIcons();
    await assistantPdfRefreshStorageInfo();
}

async function loadAssistantPdfDocuments() {
    const container = assistantPdfElement('assistant-pdf-file-list');
    if (!container || assistantPdfListLoading) return;
    assistantPdfListLoading = true;
    container.textContent = 'Membuka daftar PDF di penyimpanan perangkat...';
    assistantPdfSetStatus('Membaca perpustakaan PDF lokal...', '');
    try {
        const records = await assistantPdfRequest('readonly', store => store.getAll());
        assistantPdfFiles = (records || []).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        await assistantPdfRenderFileList();
        assistantPdfSetStatus(assistantPdfFiles.length
            ? assistantPdfFiles.length + ' PDF tersimpan di perangkat ini. Tidak diunggah ke cloud.'
            : 'Belum ada dokumen. PDF yang diunggah akan disimpan di perangkat ini.', 'success');
    } catch (error) {
        console.error('Gagal membuka penyimpanan PDF lokal.', error);
        assistantPdfFiles = [];
        container.textContent = 'Penyimpanan lokal PDF tidak dapat dibuka.';
        assistantPdfSetStatus('Penyimpanan PDF gagal: ' + (error.message || 'kesalahan browser.'), 'error');
    } finally {
        assistantPdfListLoading = false;
    }
}

async function assistantPdfValidateFile(file) {
    if (!file) throw new Error('File PDF belum dipilih.');
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') throw new Error('Pilih file dengan format PDF.');
    if (file.type && file.type !== 'application/pdf') throw new Error('Jenis file tidak dikenali sebagai PDF.');
    if (file.size > ASSISTANT_PDF_MAX_BYTES) throw new Error('Ukuran PDF maksimal 25 MB per file.');
    const header = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    const signature = String.fromCharCode.apply(null, Array.from(header));
    if (signature !== '%PDF-') throw new Error('Isi file bukan dokumen PDF yang valid.');
}

async function assistantPdfUpload(event) {
    const input = event && event.target ? event.target : assistantPdfElement('assistant-pdf-file');
    const file = input && input.files ? input.files[0] : null;
    if (!file) return;
    try {
        await assistantPdfValidateFile(file);
        assistantPdfSetStatus('Menyimpan ' + file.name + ' di tablet...', '');
        const persistent = await assistantPdfRequestPersistentStorage();
        const record = {
            name: file.name,
            type: 'application/pdf',
            blob: file.slice(0, file.size, 'application/pdf'),
            size: file.size,
            createdAt: Date.now(),
            lastModified: Number(file.lastModified || 0)
        };
        const savedId = await assistantPdfRequest('readwrite', store => store.add(record));
        await loadAssistantPdfDocuments();
        const saved = assistantPdfFiles.find(item => item.id === savedId);
        if (saved) await openAssistantPdfDocument(saved);
        assistantPdfSetStatus(
            'PDF berhasil disimpan hanya di tablet ini.' + (persistent ? ' Penyimpanan browser ditandai permanen.' : ' Catatan: browser belum menjamin penyimpanan permanen.'),
            'success'
        );
        if (typeof showToast === 'function') showToast('PDF Tersimpan di Tablet', file.name, 'success');
    } catch (error) {
        console.error('Penyimpanan PDF lokal gagal.', error);
        assistantPdfSetStatus('Tidak dapat menyimpan PDF: ' + (error.message || 'periksa ruang penyimpanan perangkat.'), 'error');
        if (typeof showToast === 'function') showToast('Penyimpanan PDF Gagal', error.message || 'Periksa kapasitas penyimpanan.', 'error');
    } finally {
        if (input) input.value = '';
    }
}

async function openAssistantPdfDocument(file) {
    if (!file || !file.blob) return;
    try {
        assistantPdfSetStatus('Memuat mesin pembaca PDF...', '');
        await assistantPdfLoadLibrary();
        assistantPdfSetStatus('Membuka ' + file.name + ' dari penyimpanan tablet...', '');
        const bytes = await file.blob.arrayBuffer();
        const loadingTask = window.pdfjsLib.getDocument({ data: bytes });
        const loadedPdf = await loadingTask.promise;
        if (assistantPdfRenderTask) {
            try { assistantPdfRenderTask.cancel(); } catch (_) {}
            assistantPdfRenderTask = null;
        }
        if (assistantPdfDocument && typeof assistantPdfDocument.destroy === 'function') {
            try { await assistantPdfDocument.destroy(); } catch (_) {}
        }
        assistantPdfDocument = loadedPdf;
        assistantPdfCurrentFile = file;
        assistantPdfPageNumber = 1;
        assistantPdfScale = 1;
        assistantPdfElement('assistant-pdf-placeholder')?.classList.add('hidden');
        assistantPdfElement('assistant-pdf-canvas')?.classList.remove('hidden');
        await assistantPdfRenderFileList();
        await assistantPdfRenderPage();
        assistantPdfSetStatus('Dibuka dari perangkat ini: ' + file.name, 'success');
    } catch (error) {
        console.error('PDF lokal tidak dapat dibuka.', error);
        assistantPdfShowPlaceholder('PDF tidak dapat dibuka. Coba unggah ulang dokumen tersebut.');
        assistantPdfSetStatus('Gagal membuka PDF: ' + (error.message || 'dokumen tidak dapat dibaca.'), 'error');
    }
}

async function assistantPdfRenderPage() {
    if (!assistantPdfDocument) return;
    if (assistantPdfRenderTask) {
        try { assistantPdfRenderTask.cancel(); } catch (_) {}
        assistantPdfRenderTask = null;
    }
    const canvas = assistantPdfElement('assistant-pdf-canvas');
    const wrap = assistantPdfElement('assistant-pdf-canvas-wrap');
    if (!canvas || !wrap) return;
    const page = await assistantPdfDocument.getPage(assistantPdfPageNumber);
    const viewport = page.getViewport({ scale: assistantPdfScale });
    const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    const context = canvas.getContext('2d');
    canvas.width = Math.floor(viewport.width * ratio);
    canvas.height = Math.floor(viewport.height * ratio);
    canvas.style.width = Math.floor(viewport.width) + 'px';
    canvas.style.height = Math.floor(viewport.height) + 'px';
    const task = page.render({
        canvasContext: context,
        viewport: viewport,
        transform: ratio > 1 ? [ratio, 0, 0, ratio, 0, 0] : null
    });
    assistantPdfRenderTask = task;
    try {
        await task.promise;
    } catch (error) {
        if (!error || error.name !== 'RenderingCancelledException') throw error;
    } finally {
        if (assistantPdfRenderTask === task) assistantPdfRenderTask = null;
    }
    const pageInput = assistantPdfElement('assistant-pdf-page-number');
    const pageCount = assistantPdfElement('assistant-pdf-page-count');
    const zoomLabel = assistantPdfElement('assistant-pdf-zoom-label');
    if (pageInput) pageInput.value = String(assistantPdfPageNumber);
    if (pageCount) pageCount.textContent = String(assistantPdfDocument.numPages);
    if (zoomLabel) zoomLabel.textContent = Math.round(assistantPdfScale * 100) + '%';
    wrap.scrollTop = 0;
    wrap.scrollLeft = 0;
}

function assistantPdfPrevPage() {
    if (!assistantPdfDocument || assistantPdfPageNumber <= 1) return;
    assistantPdfPageNumber -= 1;
    assistantPdfRenderPage().catch(error => assistantPdfSetStatus(error.message, 'error'));
}
function assistantPdfNextPage() {
    if (!assistantPdfDocument || assistantPdfPageNumber >= assistantPdfDocument.numPages) return;
    assistantPdfPageNumber += 1;
    assistantPdfRenderPage().catch(error => assistantPdfSetStatus(error.message, 'error'));
}
function assistantPdfGoToPage(value) {
    if (!assistantPdfDocument) return;
    assistantPdfPageNumber = Math.max(1, Math.min(assistantPdfDocument.numPages, Number(value) || 1));
    assistantPdfRenderPage().catch(error => assistantPdfSetStatus(error.message, 'error'));
}
function assistantPdfZoom(delta) {
    if (!assistantPdfDocument) return;
    assistantPdfScale = Math.max(0.5, Math.min(2.5, assistantPdfScale + Number(delta || 0)));
    assistantPdfRenderPage().catch(error => assistantPdfSetStatus(error.message, 'error'));
}

async function assistantPdfExportDocument(file) {
    if (!file || !file.blob) return;
    try {
        const url = URL.createObjectURL(file.blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = file.name || 'materi.pdf';
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        assistantPdfSetStatus('Cadangan PDF disiapkan: ' + file.name, 'success');
    } catch (error) {
        assistantPdfSetStatus('Tidak dapat menyiapkan cadangan: ' + error.message, 'error');
    }
}

async function assistantPdfDeleteDocument(file) {
    if (!file || !file.id) return;
    const confirmed = await customConfirm('Hapus PDF dari Tablet', 'Hapus "' + file.name + '" dari penyimpanan WebPresenter pada perangkat ini? File asli di luar aplikasi tidak terpengaruh.');
    if (!confirmed) return;
    try {
        if (assistantPdfCurrentFile && assistantPdfCurrentFile.id === file.id) {
            if (assistantPdfRenderTask) {
                try { assistantPdfRenderTask.cancel(); } catch (_) {}
                assistantPdfRenderTask = null;
            }
            if (assistantPdfDocument) {
                try { await assistantPdfDocument.destroy(); } catch (_) {}
            }
            assistantPdfDocument = null;
            assistantPdfCurrentFile = null;
            assistantPdfShowPlaceholder('Pilih PDF lain atau unggah dokumen baru.');
        }
        await assistantPdfRequest('readwrite', store => store.delete(file.id));
        await loadAssistantPdfDocuments();
        assistantPdfSetStatus('PDF dihapus dari penyimpanan perangkat ini.', 'success');
    } catch (error) {
        assistantPdfSetStatus('Tidak dapat menghapus PDF: ' + error.message, 'error');
    }
}
