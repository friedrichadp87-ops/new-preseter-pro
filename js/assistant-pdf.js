/* WebPresenter Pro — private PDF library for WL & preacher workspace. */
let assistantPdfFiles = [];
let assistantPdfCurrentFile = null;
let assistantPdfDocument = null;
let assistantPdfRenderTask = null;
let assistantPdfPageNumber = 1;
let assistantPdfScale = 1;
let assistantPdfListLoading = false;

const ASSISTANT_PDF_MAX_BYTES = 25 * 1024 * 1024;
const ASSISTANT_PDF_WORKER_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';

function assistantPdfElement(id) { return document.getElementById(id); }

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
    if (!window.pdfjsLib) throw new Error('PDF.js belum berhasil dimuat. Periksa koneksi ke CDN jsDelivr.');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = ASSISTANT_PDF_WORKER_URL;
}

function assistantPdfStorageFolder() {
    if (!firebaseActive || !currentUser || !activeGerejaId) {
        throw new Error('Login GKIN HUB dengan gereja aktif diperlukan untuk membuka perpustakaan PDF.');
    }
    if (typeof firebase === 'undefined' || typeof firebase.storage !== 'function') {
        throw new Error('Firebase Storage SDK belum dimuat. Muat ulang halaman dan coba lagi.');
    }
    return firebase.storage().ref().child('presenterDocuments').child(activeGerejaId);
}

function assistantPdfFormatSize(bytes) {
    const value = Number(bytes || 0);
    if (value < 1024 * 1024) return Math.max(1, Math.round(value / 1024)) + ' KB';
    return (value / (1024 * 1024)).toFixed(1) + ' MB';
}

function assistantPdfRenderFileList() {
    const container = assistantPdfElement('assistant-pdf-file-list');
    const count = assistantPdfElement('assistant-pdf-file-count');
    if (!container) return;
    if (count) count.textContent = assistantPdfFiles.length + ' PDF';
    container.textContent = '';
    if (!assistantPdfFiles.length) {
        const empty = document.createElement('div');
        empty.className = 'text-[11px] text-gray-500 text-center py-3';
        empty.textContent = 'Belum ada PDF. Gunakan tombol Upload PDF untuk menambahkan materi pelayanan.';
        container.appendChild(empty);
        return;
    }
    assistantPdfFiles.forEach(file => {
        const row = document.createElement('div');
        row.className = 'assistant-pdf-file-row' +
            (assistantPdfCurrentFile && assistantPdfCurrentFile.fullPath === file.fullPath ? ' is-active' : '');
        const openButton = document.createElement('button');
        openButton.type = 'button';
        openButton.className = 'assistant-pdf-file-open';
        openButton.title = file.name;
        const icon = document.createElement('span');
        icon.className = 'shrink-0 text-rose-400';
        icon.innerHTML = '<i data-lucide="file-pdf" class="w-4 h-4"></i>';
        const title = document.createElement('span');
        title.textContent = file.name;
        const meta = document.createElement('span');
        meta.className = 'shrink-0 text-[9px] text-gray-500';
        meta.textContent = assistantPdfFormatSize(file.size);
        openButton.append(icon, title, meta);
        openButton.addEventListener('click', () => openAssistantPdfDocument(file));
        row.appendChild(openButton);
        if (file.uploadedBy && currentUser && file.uploadedBy === currentUser.uid) {
            const deleteButton = document.createElement('button');
            deleteButton.type = 'button';
            deleteButton.className = 'shrink-0 px-2 py-1 rounded bg-gray-800 hover:bg-rose-950 text-gray-400 hover:text-rose-300';
            deleteButton.title = 'Hapus PDF ini';
            deleteButton.innerHTML = '<i data-lucide="trash-2" class="w-3.5 h-3.5"></i>';
            deleteButton.addEventListener('click', event => {
                event.stopPropagation();
                assistantPdfDeleteDocument(file);
            });
            row.appendChild(deleteButton);
        }
        container.appendChild(row);
    });
    if (window.lucide) window.lucide.createIcons();
}

async function loadAssistantPdfDocuments() {
    const container = assistantPdfElement('assistant-pdf-file-list');
    if (!container || assistantPdfListLoading) return;
    assistantPdfListLoading = true;
    container.textContent = 'Memuat dokumen dari Firebase Storage...';
    assistantPdfSetStatus('Menghubungkan ke perpustakaan PDF gereja...', '');
    try {
        const folder = assistantPdfStorageFolder();
        const result = await folder.listAll();
        const records = await Promise.all(result.items.map(async item => {
            try {
                const metadata = await item.getMetadata();
                const custom = metadata.customMetadata || {};
                return {
                    ref: item,
                    fullPath: item.fullPath,
                    name: custom.originalName || item.name,
                    size: Number(metadata.size || 0),
                    uploadedBy: custom.uploadedBy || '',
                    uploadedAt: metadata.timeCreated || ''
                };
            } catch (error) {
                return { ref: item, fullPath: item.fullPath, name: item.name, size: 0, uploadedBy: '', uploadedAt: '' };
            }
        }));
        assistantPdfFiles = records.sort((a, b) => String(b.uploadedAt).localeCompare(String(a.uploadedAt)));
        assistantPdfRenderFileList();
        assistantPdfSetStatus(assistantPdfFiles.length
            ? 'Perpustakaan gereja siap · ' + assistantPdfFiles.length + ' dokumen tersedia.'
            : 'Belum ada PDF di perpustakaan gereja ini. Unggah PDF pertama Anda.', 'success');
    } catch (error) {
        console.error('Gagal memuat perpustakaan PDF.', error);
        assistantPdfFiles = [];
        assistantPdfRenderFileList();
        assistantPdfSetStatus('PDF belum dapat dimuat: ' + (error.message || 'akses Firebase Storage ditolak.'), 'error');
    } finally {
        assistantPdfListLoading = false;
    }
}

async function assistantPdfUpload(event) {
    const input = event && event.target ? event.target : assistantPdfElement('assistant-pdf-file');
    const file = input && input.files ? input.files[0] : null;
    if (!file) return;
    try {
        if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') throw new Error('Pilih file dengan format PDF.');
        if (file.type && file.type !== 'application/pdf') throw new Error('Jenis file tidak dikenali sebagai PDF.');
        if (file.size > ASSISTANT_PDF_MAX_BYTES) throw new Error('Ukuran PDF maksimal 25 MB per file.');
        assistantPdfSetStatus('Mengunggah ' + file.name + '...', '');
        const folder = assistantPdfStorageFolder();
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(-100) || 'materi.pdf';
        const uniqueName = Date.now() + '_' + Math.random().toString(36).slice(2, 10) + '_' + safeName;
        const ref = folder.child(uniqueName);
        await ref.put(file, {
            contentType: 'application/pdf',
            customMetadata: {
                originalName: file.name,
                uploadedBy: currentUser.uid,
                gerejaId: activeGerejaId
            }
        });
        if (input) input.value = '';
        await loadAssistantPdfDocuments();
        const saved = assistantPdfFiles.find(item => item.fullPath === ref.fullPath);
        if (saved) await openAssistantPdfDocument(saved);
        assistantPdfSetStatus('PDF berhasil diunggah dan disimpan di cloud gereja.', 'success');
        if (typeof showToast === 'function') showToast('PDF Berhasil Diunggah', file.name, 'success');
    } catch (error) {
        console.error('Upload PDF gagal.', error);
        assistantPdfSetStatus('Upload gagal: ' + (error.message || 'terjadi kesalahan.'), 'error');
        if (typeof showToast === 'function') showToast('Upload PDF Gagal', error.message || 'Periksa koneksi dan aturan Firebase Storage.', 'error');
    } finally {
        if (input) input.value = '';
    }
}

async function openAssistantPdfDocument(file) {
    if (!file || !file.ref) return;
    try {
        assistantPdfInitialize();
        assistantPdfSetStatus('Membuka ' + file.name + '...', '');
        const url = await file.ref.getDownloadURL();
        const loadingTask = window.pdfjsLib.getDocument({ url: url });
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
        assistantPdfRenderFileList();
        await assistantPdfRenderPage();
        assistantPdfSetStatus('Dibuka: ' + file.name, 'success');
    } catch (error) {
        console.error('PDF tidak dapat dibuka.', error);
        assistantPdfShowPlaceholder('PDF tidak dapat dibuka. Periksa izin Storage dan koneksi internet.');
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
async function assistantPdfOpenOriginal() {
    if (!assistantPdfCurrentFile) return;
    try {
        const url = await assistantPdfCurrentFile.ref.getDownloadURL();
        window.open(url, '_blank', 'noopener');
    } catch (error) {
        assistantPdfSetStatus('Link PDF tidak dapat dibuka: ' + error.message, 'error');
    }
}
async function assistantPdfDeleteDocument(file) {
    if (!file || !file.ref || !currentUser || file.uploadedBy !== currentUser.uid) return;
    const confirmed = await customConfirm('Hapus PDF', 'Hapus "' + file.name + '" dari perpustakaan PDF gereja?');
    if (!confirmed) return;
    try {
        if (assistantPdfCurrentFile && assistantPdfCurrentFile.fullPath === file.fullPath) {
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
        await file.ref.delete();
        await loadAssistantPdfDocuments();
        assistantPdfSetStatus('PDF berhasil dihapus.', 'success');
    } catch (error) {
        assistantPdfSetStatus('Tidak dapat menghapus PDF: ' + error.message, 'error');
    }
}
