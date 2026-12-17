/* WebPresenter Pro — Multi-Device Engine. Isolated RTDB namespace; classic script. */
const WPP_SESSION_ROOT = 'wpp_sessions';
const WPP_APPROVALS_KEY_PREFIX = 'wppApprovedDevicesV1';
const WPP_MASTER_TAB_LOCK_KEY = 'wppMasterTabLockV1';
const WPP_MASTER_TAB_ID = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : ('master-tab-' + Date.now() + '-' + Math.random().toString(36).slice(2));
const WPP_PERMISSION_KEYS = ['slides', 'bible', 'background', 'camera', 'pdf', 'mediaAudio', 'systemSettings'];
const WPP_PERMISSION_LABELS = {
    slides: 'Navigasi slide dan lirik', bible: 'Mengakses Alkitab', background: 'Mengendalikan background',
    camera: 'Mengendalikan kamera Master', pdf: 'Mengakses materi PDF',
    mediaAudio: 'Audio / pemutar media (belum tersedia)', systemSettings: 'Mengubah pengaturan sistem'
};
const WPP_ACTION_PERMISSION = {
    NEXT_SLIDE: 'slides', PREV_SLIDE: 'slides', SELECT_SLIDE: 'slides', SELECT_SERMON_SLIDE: 'slides', SELECT_SONG: 'slides', OPEN_SONGS: 'slides', TOGGLE_ACTION: 'slides',
    OPEN_BIBLE: 'bible', SELECT_BIBLE_TRANSLATION: 'bible', SHOW_BIBLE_VERSE: 'bible', OPEN_BACKGROUND: 'background', SELECT_BACKGROUND: 'background',
    CAMERA_ON: 'camera', CAMERA_OFF: 'camera', OPEN_PDF: 'pdf', PDF_NEXT_PAGE: 'pdf', PDF_PREV_PAGE: 'pdf',
    SWITCH_VIDEO_SOURCE: 'background', AUDIO_TOGGLE: 'mediaAudio', SERMON_DISPLAY_CLEAR: 'slides', OPEN_SYSTEM_SETTINGS: 'systemSettings',
    SET_FONT_SIZE: 'systemSettings', SET_CHURCH_NAME: 'systemSettings', SET_MOTION_SETTING: 'systemSettings'
};
let wppSessionRef = null, wppSessionCallback = null, wppSessionData = null;
let wppCommandRef = null, wppCommandCallback = null, wppMasterHeartbeatTimer = null, wppRemoteHeartbeatTimer = null;
let wppDevicePresenceRef = null, wppServerTimeOffset = 0, wppMultiDeviceRole = '', wppIsMaster = false;
let wppRemoteStatus = 'offline', wppRemotePermissions = {}, wppRemoteMasterName = '', wppRemoteDeviceRecord = null;
let wppMasterCommandQueue = Promise.resolve(), wppTrustedApprovals = {};
let wppCatalogCache = { backgrounds: [], pdfs: [], cameras: [], videos: [], sermonSlides: [] }, wppLiveStateCache = null, wppMultiDeviceStarted = false;
let wppDeviceKeyPair = null;
let wppDeviceKeyPairPromise = null;
let wppDevicePublicKeyCache = '';
let wppAudioUnlockContext = null;
let wppMasterStartInFlight = false;
let wppMasterStopInFlight = false;
// Explicit lock: protects against synchronous RTDB value callbacks during heartbeat writes.
let wppMasterHeartbeatStarted = false;
let wppPairingRequestInFlight = false;
let wppPairingErrorMessage = '';
function wppDeviceKeyStorageKey() {
    return 'wppDeviceSigningKeyV1:' + activeGerejaId + ':' + currentUser.uid + ':' + remoteDeviceId;
}
function wppBytesToBase64(buffer) {
    let binary = '';
    new Uint8Array(buffer).forEach(byte => { binary += String.fromCharCode(byte); });
    return btoa(binary);
}
function wppBase64ToBytes(value) {
    const binary = atob(String(value || ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}
function wppSanitizeJson(value, depth = 0) {
    if (depth > 12) throw new Error('Payload Remote terlalu dalam.');
    if (value === undefined || value === null) return null;
    if (typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (Array.isArray(value)) return value.map(item => wppSanitizeJson(item, depth + 1));
    if (typeof value === 'object') {
        const clean = {};
        Object.keys(value).forEach(key => {
            const item = value[key];
            if (item === undefined || typeof item === 'function') return;
            clean[key] = wppSanitizeJson(item, depth + 1);
        });
        return clean;
    }
    return null;
}
function wppCanonicalJson(value) {
    if (value === undefined || value === null) return 'null';
    if (typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(wppCanonicalJson).join(',') + ']';
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + wppCanonicalJson(value[key])).join(',') + '}';
}
async function wppGetDeviceKeyPair() {
    if (wppDeviceKeyPair) return wppDeviceKeyPair;
    // Single-flight: warming up and pairing share one key-generation/import operation.
    if (wppDeviceKeyPairPromise) return wppDeviceKeyPairPromise;
    wppDeviceKeyPairPromise = (async () => {
        if (!window.crypto?.subtle) throw new Error('Browser ini tidak mendukung kunci keamanan Remote. Gunakan Chrome/Edge melalui HTTPS.');
        const storageKey = wppDeviceKeyStorageKey();
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch (_) {}
        if (saved?.privateJwk && saved?.publicKey) {
            try {
                const privateKey = await crypto.subtle.importKey(
                    'jwk', saved.privateJwk,
                    { name: 'ECDSA', namedCurve: 'P-256' },
                    false, ['sign']
                );
                wppDeviceKeyPair = { privateKey, publicKey: saved.publicKey };
                wppDevicePublicKeyCache = saved.publicKey;
                return wppDeviceKeyPair;
            } catch (error) {
                console.warn('Kunci perangkat Remote lama tidak dapat dibuka. Membuat kunci baru.', error);
            }
        }
        const pair = await crypto.subtle.generateKey(
            { name: 'ECDSA', namedCurve: 'P-256' },
            true,
            ['sign', 'verify']
        );
        const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
        const publicKey = wppBytesToBase64(await crypto.subtle.exportKey('raw', pair.publicKey));
        localStorage.setItem(storageKey, JSON.stringify({ privateJwk, publicKey }));
        wppDeviceKeyPair = { privateKey: pair.privateKey, publicKey };
        wppDevicePublicKeyCache = publicKey;
        return wppDeviceKeyPair;
    })();
    try {
        return await wppDeviceKeyPairPromise;
    } finally {
        wppDeviceKeyPairPromise = null;
    }
}
async function wppSignRemoteCommand(command) {
    const pair = await wppGetDeviceKeyPair();
    const bytes = new TextEncoder().encode(wppCanonicalJson(command));
    const signature = await crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, bytes
    );
    return wppBytesToBase64(signature);
}
async function wppVerifyRemoteCommand(publicKey, command, signature) {
    if (!window.crypto?.subtle || !publicKey || !signature) return false;
    try {
        const key = await crypto.subtle.importKey(
            'raw', wppBase64ToBytes(publicKey),
            { name: 'ECDSA', namedCurve: 'P-256' },
            false, ['verify']
        );
        const bytes = new TextEncoder().encode(wppCanonicalJson(command));
        return await crypto.subtle.verify(
            { name: 'ECDSA', hash: 'SHA-256' }, key,
            wppBase64ToBytes(signature), bytes
        );
    } catch (error) {
        console.warn('Tanda tangan perangkat Remote tidak valid.', error);
        return false;
    }
}


function wppIsMultiRemoteMode() { return new URLSearchParams(window.location.search).get('multiRemote') === '1'; }
function isWppRemoteDevice() { return wppIsMultiRemoteMode() && wppMultiDeviceRole === 'remote_operator'; }
function wppGetSessionRef() {
    if (!firebaseActive || !currentUser || !activeGerejaId) return null;
    return firebase.database().ref(WPP_SESSION_ROOT + '/' + activeGerejaId + '/activeSession');
}
function wppNow() { return Date.now() + Number(wppServerTimeOffset || 0); }
function wppDeviceName() {
    const platform = navigator.userAgentData?.platform || navigator.platform || 'Perangkat';
    return platform + (/android|iphone|ipad|mobile/i.test(navigator.userAgent || '') ? ' · Mobile' : ' · Desktop');
}
function wppDefaultPermissions() {
    return { slides: true, bible: true, background: true, camera: true, pdf: false, mediaAudio: false, systemSettings: false };
}
function wppGetApprovalStorageKey() { return WPP_APPROVALS_KEY_PREFIX + ':' + activeGerejaId + ':' + (currentUser?.uid || 'anonymous'); }
function wppLoadTrustedApprovals() {
    try { wppTrustedApprovals = JSON.parse(localStorage.getItem(wppGetApprovalStorageKey()) || '{}') || {}; }
    catch (_) { wppTrustedApprovals = {}; }
}
function wppSaveTrustedApprovals() {
    try { localStorage.setItem(wppGetApprovalStorageKey(), JSON.stringify(wppTrustedApprovals)); }
    catch (error) { console.warn('Daftar izin perangkat tidak tersimpan di Master.', error); }
}
function wppIsMasterOnline(session) {
    const data = session || wppSessionData, master = data?.master;
    if (!master || master.status !== 'online') return false;
    const presence = data?.presence?.master?.[master.sessionId || master.deviceId];
    if (presence && presence.online === false) return false;
    const lastSeen = Number(presence?.lastSeen || master.lastSeen || master.startedAt || 0);
    return lastSeen > 0 && (wppNow() - lastSeen) < 70000;
}
function wppSetText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = String(value ?? '');
}

function wppUpdateUi() {
    const panel = document.getElementById('wpp-master-control-area');
    const button = document.getElementById('wpp-master-toggle-button');
    const badge = document.getElementById('wpp-master-badge');
    const status = document.getElementById('wpp-master-status');
    const banner = document.getElementById('wpp-remote-banner');
    const title = document.getElementById('wpp-remote-banner-title');
    const detail = document.getElementById('wpp-remote-banner-detail');
    if (panel) panel.classList.toggle('hidden', isWppRemoteDevice());
    if (wppIsMaster && wppIsMasterOnline()) {
        if (badge) { badge.textContent = 'MASTER AKTIF'; badge.className = 'px-2 py-1 rounded-full text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-800'; }
        if (status) status.textContent = 'Komputer ini menjadi Master dan menerima perintah dari perangkat yang telah disetujui.';
        if (button) { button.textContent = 'Akhiri Sesi Master'; button.className = 'w-full rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-semibold py-2.5 transition'; }
    } else {
        const online = wppIsMasterOnline();
        if (badge) {
            badge.textContent = online ? 'MASTER PERANGKAT LAIN' : 'MASTER OFFLINE';
            badge.className = online ? 'px-2 py-1 rounded-full text-[10px] font-bold bg-sky-950 text-sky-300 border border-sky-800' : 'px-2 py-1 rounded-full text-[10px] font-bold bg-gray-900 text-gray-400 border border-gray-700';
        }
        if (status) status.textContent = online ? 'Master aktif: ' + (wppSessionData.master.deviceName || 'PC Operator') : 'Belum ada Master aktif. Mulai sesi dari komputer yang akan menjadi pusat kendali.';
        if (button) { button.textContent = 'Mulai Sesi Master'; button.className = 'w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-2.5 transition'; }
    }
    if (banner && isWppRemoteDevice()) {
        banner.classList.remove('hidden');
        if (wppRemoteStatus === 'approved') {
            title.textContent = 'Remote Operator · Terhubung';
            const live = wppSessionData?.liveState || {};
            const slide = Number(live.slideIndex) >= 0 ? (' · Slide ' + (Number(live.slideIndex) + 1) + '/' + Number(live.totalSlides || 0)) : '';
            const mode = live.mode ? (' · ' + live.mode) : '';
            const song = live.songId ? (' · ' + live.songId) : '';
            detail.textContent = (wppRemoteMasterName || 'PC Master') + mode + song + slide;
            banner.className = 'fixed z-[130] top-2 left-1/2 -translate-x-1/2 max-w-[min(94vw,620px)] w-max rounded-xl border border-emerald-800 bg-emerald-950/95 px-3 py-2 shadow-xl text-emerald-100';
        } else if (wppRemoteStatus === 'pending') {
            title.textContent = 'Remote Operator · Menunggu persetujuan'; detail.textContent = (wppRemoteMasterName || 'PC Master') + ' perlu menyetujui perangkat ini.';
            banner.className = 'fixed z-[130] top-2 left-1/2 -translate-x-1/2 max-w-[min(94vw,620px)] w-max rounded-xl border border-amber-800 bg-amber-950/95 px-3 py-2 shadow-xl text-amber-100';
        } else if (wppRemoteStatus === 'pairing_error') {
            title.textContent = 'Remote Operator · Gagal mendaftar';
            detail.textContent = wppPairingErrorMessage || 'Firebase menolak permintaan perangkat. Periksa aturan Realtime Database.';
            banner.className = 'fixed z-[130] top-2 left-1/2 -translate-x-1/2 max-w-[min(94vw,620px)] w-max rounded-xl border border-rose-800 bg-rose-950/95 px-3 py-2 shadow-xl text-rose-100';
        } else if (wppRemoteStatus === 'revoked') {
            title.textContent = 'Remote Operator · Akses dicabut'; detail.textContent = 'Minta operator Master mengizinkan kembali perangkat ini.';
            banner.className = 'fixed z-[130] top-2 left-1/2 -translate-x-1/2 max-w-[min(94vw,620px)] w-max rounded-xl border border-rose-800 bg-rose-950/95 px-3 py-2 shadow-xl text-rose-100';
        } else {
            title.textContent = 'Remote Operator · Master Offline'; detail.textContent = 'Menunggu PC Master mengaktifkan sesi.';
            banner.className = 'fixed z-[130] top-2 left-1/2 -translate-x-1/2 max-w-[min(94vw,620px)] w-max rounded-xl border border-gray-700 bg-gray-900/95 px-3 py-2 shadow-xl text-gray-100';
        }
    } else if (banner) banner.classList.add('hidden');
    wppRenderDeviceList();
    if (isWppRemoteDevice()) {
        const approved = wppRemoteStatus === 'approved';
        const slideAllowed = approved && wppRemotePermissions.slides === true;
        const bibleAllowed = approved && wppRemotePermissions.bible === true;
        ['btn-action-clear', 'btn-action-black', 'btn-action-logo'].forEach(id => {
            const control = document.getElementById(id);
            if (control) control.disabled = !slideAllowed;
        });
        const slideQueue = document.getElementById('slides-queue-container');
        if (slideQueue) {
            slideQueue.style.pointerEvents = slideAllowed ? '' : 'none';
            slideQueue.style.opacity = slideAllowed ? '' : '0.45';
        }
        [['panel-alkitab', bibleAllowed], ['panel-lagu', slideAllowed], ['panel-playlist', slideAllowed], ['panel-khotbah', slideAllowed]].forEach(([id, allowed]) => {
            const panelNode = document.getElementById(id);
            if (!panelNode) return;
            panelNode.querySelectorAll('button, input, select, textarea').forEach(control => {
                if (control.type === 'file') { control.disabled = true; return; }
                control.disabled = !allowed;
            });
            if (id === 'panel-khotbah') {
                const destructive = panelNode.querySelector('button[onclick="clearSermonSlides()"]');
                if (destructive) destructive.disabled = true;
            }
        });
        const settingsPanel = document.getElementById('panel-pengaturan');
        const settingsAllowed = approved && wppRemotePermissions.systemSettings === true;
        if (settingsPanel) {
            settingsPanel.querySelectorAll('input, select, textarea, button').forEach(control => {
                control.disabled = !settingsAllowed || control.type === 'file';
            });
            settingsPanel.querySelectorAll('input[type="file"], [data-library-upload-only], [data-library-editor-only]').forEach(control => {
                control.disabled = true;
                control.classList.add('opacity-40');
            });
        }
        const mediaPanel = document.getElementById('panel-media');
        const backgroundAllowed = approved && wppRemotePermissions.background === true;
        if (mediaPanel) {
            mediaPanel.querySelectorAll('input[type="file"]').forEach(control => { control.disabled = true; });
            mediaPanel.querySelectorAll('button[onclick^="applyBg"]').forEach(control => { control.disabled = !backgroundAllowed; });
            const customBackground = document.getElementById('custom-bg-url');
            if (customBackground) customBackground.disabled = !backgroundAllowed;
            const clearButton = mediaPanel.querySelector('button[onclick="clearMediaGallery()"]');
            if (clearButton) clearButton.classList.add('hidden');
        }
        const mediaUpload = document.getElementById('media-gallery-input');
        if (mediaUpload) mediaUpload.disabled = true;
        const tabAccess = {
            alkitab: bibleAllowed,
            lagu: slideAllowed,
            khotbah: slideAllowed,
            warta: false,
            playlist: false,
            media: approved && wppRemotePermissions.background === true,
            motion: approved && wppRemotePermissions.systemSettings === true,
            remote: false,
            pengaturan: approved && wppRemotePermissions.systemSettings === true
        };
        Object.entries(tabAccess).forEach(([tab, allowed]) => {
            const tabButton = document.getElementById('btn-tab-' + tab);
            if (tabButton) {
                tabButton.disabled = !allowed;
                tabButton.classList.toggle('opacity-35', !allowed);
                tabButton.title = allowed ? '' : 'Izin fitur ini belum diaktifkan oleh Operator Master.';
            }
        });
    }
    if (button) {
        const busyState = wppMasterStartInFlight ? 'starting' : (wppMasterStopInFlight ? 'stopping' : '');
        button.disabled = Boolean(busyState);
        button.setAttribute('aria-busy', busyState ? 'true' : 'false');
        button.className = 'w-full min-h-[44px] mt-3 rounded-lg font-semibold py-2.5 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-950 disabled:opacity-80 disabled:cursor-wait active:scale-[0.99] ' +
            (busyState ? 'bg-gray-700 text-gray-200 focus-visible:ring-gray-500' :
                (wppIsMaster && wppIsMasterOnline()
                    ? 'bg-rose-700 hover:bg-rose-600 text-white focus-visible:ring-rose-400'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white focus-visible:ring-emerald-400'));
        if (busyState === 'starting') {
            button.innerHTML = '<span class="inline-block h-4 w-4 rounded-full border-2 border-current border-r-transparent animate-spin" aria-hidden="true"></span><span>Menyiapkan Sesi Master...</span>';
            if (status) status.textContent = 'Menghubungkan PC ini ke Firebase dan mengaktifkan Master.';
        } else if (busyState === 'stopping') {
            button.innerHTML = '<span class="inline-block h-4 w-4 rounded-full border-2 border-current border-r-transparent animate-spin" aria-hidden="true"></span><span>Mengakhiri Sesi Master...</span>';
            if (status) status.textContent = 'Master sedang dihentikan. Perintah baru tidak lagi diterima dari PC ini.';
        } else {
            button.textContent = wppIsMaster && wppIsMasterOnline() ? 'Akhiri Sesi Master' : 'Mulai Sesi Master';
        }
    }
    if (isWppRemoteDevice() && typeof updateCameraButtonUI === 'function') updateCameraButtonUI();
    if (isWppRemoteDevice() && typeof renderMediaGallery === 'function') renderMediaGallery();
    if (isWppRemoteDevice()) {
        wppUpdateRemoteSermonList();
        if (typeof updateSermonDisplayClearButtonUI === 'function') updateSermonDisplayClearButtonUI();
    }
    if (isWppRemoteDevice()) wppBindRemoteNavigationGestures();
}

function wppRenderDeviceList() {
    const container = document.getElementById('wpp-device-list');
    if (!container || isWppRemoteDevice()) return;
    container.replaceChildren();
    if (!wppIsMaster) {
        const status = document.createElement('p');
        status.className = 'text-[11px] text-gray-500 py-3 text-center';
        status.textContent = 'Daftar perangkat akan tersedia setelah sesi Master dimulai.';
        container.appendChild(status);
        return;
    }
    const entries = Object.entries(wppSessionData?.devices || {});
    if (!entries.length) {
        const empty = document.createElement('p'); empty.className = 'text-[11px] text-gray-500 py-3 text-center';
        empty.textContent = 'Belum ada perangkat yang meminta koneksi.'; container.appendChild(empty); return;
    }
    entries.forEach(([deviceId, device]) => {
        const row = document.createElement('div'); row.className = 'rounded-xl border border-gray-800 bg-gray-950/70 p-3 space-y-2';
        const top = document.createElement('div'); top.className = 'flex items-start justify-between gap-2';
        const name = document.createElement('div'); name.className = 'text-xs font-semibold text-white'; name.textContent = device.name || 'Perangkat Remote';
        const meta = document.createElement('div'); meta.className = 'text-[9px] text-gray-500 break-all'; meta.textContent = (device.role || 'remote_operator') + ' · ' + deviceId;
        const info = document.createElement('div'); info.className = 'min-w-0'; info.append(name, meta);
        const badge = document.createElement('span'); badge.className = 'shrink-0 text-[9px] rounded-full px-2 py-1 border border-gray-700 text-gray-300';
        badge.textContent = device.status || 'pending'; top.append(info, badge); row.appendChild(top);
        if (device.status === 'pending') {
            const actions = document.createElement('div'); actions.className = 'grid grid-cols-2 gap-2';
            const approve = document.createElement('button'); approve.type = 'button'; approve.className = 'rounded-lg bg-emerald-700 text-white text-[11px] font-semibold py-2'; approve.textContent = 'Setujui';
            approve.addEventListener('click', () => approveWppRemoteDevice(deviceId));
            const reject = document.createElement('button'); reject.type = 'button'; reject.className = 'rounded-lg bg-gray-800 border border-gray-700 text-gray-300 text-[11px] font-semibold py-2'; reject.textContent = 'Tolak';
            reject.addEventListener('click', () => revokeWppRemoteDevice(deviceId)); actions.append(approve, reject); row.appendChild(actions);
        } else if (device.status === 'revoked') {
            const note = document.createElement('p');
            note.className = 'text-[10px] text-gray-500';
            note.textContent = 'Akses perangkat ini sedang dicabut. Pulihkan untuk meminta persetujuan ulang.';
            row.appendChild(note);
            if (device.uid === currentUser?.uid) {
                const recover = document.createElement('button');
                recover.type = 'button';
                recover.className = 'w-full rounded-lg bg-amber-700 hover:bg-amber-600 text-white text-[10px] font-semibold py-2';
                recover.textContent = 'Pulihkan Akses';
                recover.addEventListener('click', () => recoverWppRemoteDevice(deviceId));
                row.appendChild(recover);
            }
        } else if (device.status === 'approved') {
            const trusted = wppTrustedApprovals[deviceId], permissions = trusted?.permissions || device.permissions || {};
            const wrap = document.createElement('div'); wrap.className = 'grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2 border-t border-gray-800 pt-2';
            WPP_PERMISSION_KEYS.forEach(key => {
                const label = document.createElement('label'); label.className = 'flex items-center justify-between gap-2 text-[10px] text-gray-400';
                const text = document.createElement('span');
                text.textContent = key === 'pdf' ? 'Materi PDF (belum tersedia di Operator)' : WPP_PERMISSION_LABELS[key];
                const input = document.createElement('input'); input.type = 'checkbox'; input.checked = permissions[key] === true; input.className = 'accent-emerald-500';
                if (key === 'pdf' || key === 'mediaAudio') input.disabled = true;
                input.addEventListener('change', () => updateWppRemotePermissions(deviceId, Object.assign({}, permissions, { [key]: input.checked })));
                label.append(text, input); wrap.appendChild(label);
            });
            row.appendChild(wrap);
            const revoke = document.createElement('button'); revoke.type = 'button'; revoke.className = 'w-full rounded-lg bg-gray-900 border border-gray-800 text-rose-300 text-[10px] font-semibold py-2'; revoke.textContent = 'Cabut Akses';
            revoke.addEventListener('click', () => revokeWppRemoteDevice(deviceId)); row.appendChild(revoke);
        }
        container.appendChild(row);
    });
}

let wppRemoteSettingTimer = null;
function wppQueueRemoteSetting(action, payload) {
    if (wppRemoteSettingTimer) clearTimeout(wppRemoteSettingTimer);
    wppRemoteSettingTimer = setTimeout(() => sendWppRemoteCommand(action, payload), 280);
}
function wppActionPermission(action) { return WPP_ACTION_PERMISSION[String(action || '').toUpperCase()] || ''; }
function wppCanRemotePerform(action) {
    if (!isWppRemoteDevice()) return false;
    if (wppRemoteStatus !== 'approved') {
        showToast('Remote Belum Diizinkan', wppRemoteStatus === 'pending' ? 'Tunggu operator Master menyetujui perangkat ini.' : 'Perangkat belum terhubung atau akses telah dicabut.', 'warning');
        return false;
    }
    const permission = wppActionPermission(action);
    if (!permission || wppRemotePermissions[permission] !== true) {
        showToast('Izin Remote Tidak Aktif', 'Operator Master belum mengaktifkan izin untuk tindakan ini.', 'warning'); return false;
    }
    return true;
}
async function sendWppRemoteCommand(action, payload = {}) {
    if (!wppCanRemotePerform(action)) return false;
    if (!wppSessionRef || !wppIsMasterOnline()) {
        wppRemoteStatus = 'offline'; wppUpdateUi(); showToast('Master Offline', 'Koneksi ke komputer Master terputus.', 'warning'); return false;
    }
    const ref = wppSessionRef.child('commands').push();
    try {
        const commandData = {
            action: String(action).toUpperCase(),
            payload: wppSanitizeJson(payload && typeof payload === 'object' ? payload : {}),
            senderId: remoteDeviceId,
            senderUid: currentUser.uid,
            createdAt: wppNow()
        };
        const signature = await wppSignRemoteCommand(commandData);
        await ref.set(Object.assign({}, commandData, { signature }));
        await wppSessionRef.child('devices/' + remoteDeviceId + '/lastSeen').set(firebase.database.ServerValue.TIMESTAMP);
        return true;
    } catch (error) { showToast('Remote Error', error.message || 'Perintah tidak dapat dikirim.', 'error'); return false; }
}
function wppRemoteSelectBackground(id) { return sendWppRemoteCommand('SELECT_BACKGROUND', { backgroundId: String(id || '') }); }
function wppSendBackgroundSelection(type, value) {
    if (!isWppRemoteDevice()) return false;
    const match = (wppCatalogCache.backgrounds || []).find(item => item.type === type && (item.value === value || item.id === value));
    if (match) return wppRemoteSelectBackground(match.id);
    if (['color', 'gradient'].includes(type) && typeof value === 'string' && value.length <= 180) return sendWppRemoteCommand('SELECT_BACKGROUND', { type, value });
    if (type === 'image' && typeof value === 'string' && /^https?:\/\//i.test(value) && value.length <= 2048) return sendWppRemoteCommand('SELECT_BACKGROUND', { type, value });
    showToast('Background Tidak Tersedia', 'Pilih background dari katalog PC Master. File lokal perangkat Remote tidak dikirim ke Master.', 'warning'); return false;
}

function wppStartSessionListener() {
    if (!wppSessionRef || wppSessionCallback) return;
    wppSessionCallback = snapshot => {
        wppSessionData = snapshot.val() || null;
        if (isWppRemoteDevice()) wppHandleRemoteSessionUpdate();
        else {
            const master = wppSessionData?.master;
            wppIsMaster = Boolean(wppIsMaster &&
                localStorage.getItem(WPP_MASTER_TAB_LOCK_KEY) === WPP_MASTER_TAB_ID &&
                master && master.deviceId === remoteDeviceId &&
                master.sessionId === WPP_MASTER_TAB_ID &&
                master.status === 'online');
            if (wppIsMaster) {
                // Listener sesi hanya menjaga lease/antrean. Jangan publish state dari
                // callback ini karena setiap publish akan memicu callback yang sama lagi.
                wppAttachMasterCommandListener();
                wppStartMasterHeartbeat();
            } else {
                wppStopMasterHeartbeat();
                wppDetachMasterCommandListener();
            }
        }
        wppUpdateUi();
    };
    wppSessionRef.on('value', wppSessionCallback, error => { console.error('Listener sesi Multi-Device gagal.', error); showToast('Multi-Device Error', error.message, 'error'); });
}
function wppHandleRemoteSessionUpdate() {
    const master = wppSessionData?.master;
    wppRemoteMasterName = master?.deviceName || '';
    if (!wppSessionData || wppSessionData.ownerUid !== currentUser?.uid || !wppIsMasterOnline()) {
        // Remote hanya membaca presence. Status/lease Master tidak pernah diubah dari perangkat Remote.
        wppRemoteStatus = 'offline';
        wppRemoteDeviceRecord = null;
        wppRemotePermissions = {};
        wppPairingErrorMessage = '';
        wppStopRemoteHeartbeat();
        return;
    }
    if (master.deviceId === remoteDeviceId) {
        wppRemoteStatus = 'offline';
        wppRemotePermissions = {};
        return;
    }
    const existing = wppSessionData.devices?.[remoteDeviceId] || null;
    if (existing?.status === 'revoked') {
        wppRemoteStatus = 'revoked';
        wppRemoteDeviceRecord = existing;
        wppRemotePermissions = {};
        wppStopRemoteHeartbeat();
        return;
    }
    if (!existing || !existing.publicKey || !wppDevicePublicKeyCache || existing.publicKey !== wppDevicePublicKeyCache) {
        if (wppRemoteStatus !== 'pairing_error') wppRemoteStatus = 'pending';
        if (!wppPairingRequestInFlight) {
            wppRegisterRemoteDevice().catch(error => {
                const code = error?.code ? String(error.code) + ': ' : '';
                wppPairingErrorMessage = (code + (error?.message || 'Permintaan perangkat ditolak Firebase.')).slice(0, 240);
                wppRemoteStatus = 'pairing_error';
                console.error('Permintaan pairing Remote gagal disimpan di Realtime Database.', error);
                wppUpdateUi();
                showToast('Permintaan Remote Gagal', wppPairingErrorMessage, 'error');
            });
        }
        return;
    }
    wppPairingErrorMessage = '';
    wppRemoteDeviceRecord = existing;
    wppRemoteStatus = existing.status || 'pending';
    wppRemotePermissions = existing.status === 'approved' ? (existing.permissions || {}) : {};
    wppLiveStateCache = wppSessionData.liveState || null;
    wppCatalogCache = wppSessionData.masterCatalog || { backgrounds: [], pdfs: [], cameras: [], videos: [], sermonSlides: [] };
    if (existing.status === 'approved') wppStartRemoteHeartbeat();
    else wppStopRemoteHeartbeat();
}
async function wppRegisterRemoteDevice() {
    if (!isWppRemoteDevice() || !wppSessionRef || !wppIsMasterOnline() || wppPairingRequestInFlight) return;
    const existing = wppSessionData?.devices?.[remoteDeviceId]; if (existing?.status === 'revoked') return;
    wppPairingRequestInFlight = true;
    try {
        const keyPair = await wppGetDeviceKeyPair();
        const sameDeviceKey = existing?.publicKey === keyPair.publicKey;
        const nextStatus = existing?.status === 'approved' && sameDeviceKey ? 'approved' : 'pending';
        await wppSessionRef.child('devices/' + remoteDeviceId).set({
            uid: currentUser.uid, name: wppDeviceName(), role: 'remote_operator',
            status: nextStatus,
            publicKey: keyPair.publicKey,
            lastSeen: firebase.database.ServerValue.TIMESTAMP,
            permissions: existing?.permissions || wppDefaultPermissions()
        });
        wppPairingErrorMessage = '';
        wppRemoteStatus = nextStatus;
        wppRemotePermissions = nextStatus === 'approved' ? (existing?.permissions || {}) : {};
        wppUpdateUi();
    } finally {
        wppPairingRequestInFlight = false;
    }
}
function wppStartRemoteHeartbeat() {
    if (wppRemoteHeartbeatTimer || !wppSessionRef || !isWppRemoteDevice()) return;
    wppDevicePresenceRef = wppSessionRef.child('presence/devices/' + remoteDeviceId);
    wppDevicePresenceRef.onDisconnect().set({ online: false, lastSeen: firebase.database.ServerValue.TIMESTAMP });
    const heartbeat = () => {
        if (!wppSessionRef || wppRemoteStatus !== 'approved') return;
        Promise.all([
            wppSessionRef.child('devices/' + remoteDeviceId + '/lastSeen').set(firebase.database.ServerValue.TIMESTAMP),
            wppDevicePresenceRef.set({ online: true, lastSeen: firebase.database.ServerValue.TIMESTAMP })
        ]).catch(error => console.warn('Presence Remote gagal diperbarui.', error));
    };
    heartbeat(); wppRemoteHeartbeatTimer = setInterval(heartbeat, 20000);
}
function wppStopRemoteHeartbeat() {
    if (wppRemoteHeartbeatTimer) clearInterval(wppRemoteHeartbeatTimer);
    wppRemoteHeartbeatTimer = null;
    if (wppDevicePresenceRef) { wppDevicePresenceRef.onDisconnect().cancel().catch(() => {}); wppDevicePresenceRef = null; }
}

async function approveWppRemoteDevice(deviceId) {
    if (!wppIsMaster || !wppSessionRef) return;
    const device = wppSessionData?.devices?.[deviceId]; if (!device || device.status !== 'pending' || device.uid !== currentUser?.uid) return;
    if (typeof device.publicKey !== 'string' || !device.publicKey) {
        showToast('Pairing Belum Siap', 'Perangkat Remote harus mendaftarkan kunci keamanan sebelum disetujui.', 'warning');
        return;
    }
    const permissions = wppDefaultPermissions();
    wppTrustedApprovals[deviceId] = { status: 'approved', uid: device.uid, name: device.name || 'Perangkat Remote', publicKey: device.publicKey, permissions, approvedAt: wppNow() };
    wppSaveTrustedApprovals();
    try {
        await wppSessionRef.child('devices/' + deviceId).update({ status: 'approved', permissions, approvedAt: firebase.database.ServerValue.TIMESTAMP });
        showToast('Remote Disetujui', (device.name || 'Perangkat') + ' sekarang dapat menggunakan izin yang diaktifkan.', 'success');
    } catch (error) { delete wppTrustedApprovals[deviceId]; wppSaveTrustedApprovals(); showToast('Persetujuan Gagal', error.message, 'error'); }
    wppUpdateUi();
}
async function updateWppRemotePermissions(deviceId, permissions) {
    if (!wppIsMaster || !wppSessionRef || !wppTrustedApprovals[deviceId]) return;
    const safe = {}; WPP_PERMISSION_KEYS.forEach(key => safe[key] = permissions[key] === true);
    wppTrustedApprovals[deviceId] = Object.assign({}, wppTrustedApprovals[deviceId], { permissions: safe }); wppSaveTrustedApprovals();
    try { await wppSessionRef.child('devices/' + deviceId + '/permissions').set(safe); }
    catch (error) { showToast('Izin Gagal Diperbarui', error.message, 'error'); }
}
async function revokeWppRemoteDevice(deviceId) {
    if (!wppIsMaster || !wppSessionRef) return;
    const device = wppSessionData?.devices?.[deviceId];
    if (!device || device.uid !== currentUser?.uid) {
        showToast('Akses Ditolak', 'Perangkat tidak termasuk dalam akun gereja yang sedang aktif.', 'warning');
        return;
    }
    delete wppTrustedApprovals[deviceId]; wppSaveTrustedApprovals();
    try {
        await wppSessionRef.child('devices/' + deviceId).update({ status: 'revoked', revokedAt: firebase.database.ServerValue.TIMESTAMP });
        showToast('Akses Dicabut', 'Perangkat tidak dapat mengirim perintah lagi.', 'success');
    } catch (error) { showToast('Gagal Mencabut Akses', error.message, 'error'); }
    wppUpdateUi();
}

async function recoverWppRemoteDevice(deviceId) {
    if (!wppIsMaster || !wppSessionRef) return;
    const device = wppSessionData?.devices?.[deviceId];
    if (!device || device.status !== 'revoked' || device.uid !== currentUser?.uid) {
        showToast('Pemulihan Tidak Diizinkan', 'Hanya perangkat gereja yang tercatat dan sedang dicabut yang dapat dipulihkan.', 'warning');
        return;
    }
    // Remove the local trust decision and move the existing device back to
    // pending. The Master must explicitly approve it again before commands work.
    delete wppTrustedApprovals[deviceId];
    wppSaveTrustedApprovals();
    try {
        await wppSessionRef.child('devices/' + deviceId).update({
            status: 'pending',
            revokedAt: null,
            reapprovalRequired: true
        });
        showToast('Akses Dipulihkan', 'Perangkat kembali berstatus menunggu persetujuan. Tekan Setujui untuk mengaktifkannya.', 'success');
    } catch (error) {
        showToast('Gagal Memulihkan Akses', error.message || 'Status perangkat tidak dapat dipulihkan.', 'error');
    }
    wppUpdateUi();
}

function wppAttachMasterCommandListener() {
    if (!wppSessionRef || wppCommandRef || !wppIsMaster) return;
    wppCommandRef = wppSessionRef.child('commands');
    wppCommandCallback = snapshot => {
        const id = snapshot.key, command = snapshot.val();
        wppMasterCommandQueue = wppMasterCommandQueue.then(() => wppProcessMasterCommand(id, command)).catch(error => console.error('Antrean perintah Master gagal.', error));
    };
    wppCommandRef.on('child_added', wppCommandCallback, error => showToast('Remote Error', error.message, 'error'));
}
async function wppProcessMasterCommand(id, command) {
    if (!id || !command || !wppIsMaster || !wppSessionRef) return;
    const commandRef = wppSessionRef.child('commands/' + id);
    const initialStartedAt = Number(wppSessionData?.master?.startedAt || 0);
    const initialCreatedAt = Number(command.createdAt || 0);
    if (!initialCreatedAt || initialCreatedAt < initialStartedAt) {
        await commandRef.remove();
        return;
    }

    // Claim sebelum membaca data terbaru agar reconnect tidak mengeksekusi command dua kali.
    const claim = await commandRef.transaction(current => {
        if (!current || (current.status && current.status !== 'queued')) return;
        return Object.assign({}, current, {
            status: 'processing',
            processingBy: WPP_MASTER_TAB_ID,
            processingAt: wppNow()
        });
    }, undefined, false);
    if (!claim.committed) return;
    const claimedCommand = claim.snapshot.val();
    if (!claimedCommand || !wppIsMaster) {
        await commandRef.remove();
        return;
    }

    try {
        // Baca lease Master dan izin perangkat langsung dari RTDB, bukan hanya cache listener.
        const masterSnapshot = await wppSessionRef.child('master').once('value');
        const activeMaster = masterSnapshot.val() || {};
        const ownsCurrentLease = activeMaster.deviceId === remoteDeviceId &&
            activeMaster.sessionId === WPP_MASTER_TAB_ID &&
            activeMaster.uid === currentUser?.uid &&
            activeMaster.status === 'online';
        if (!ownsCurrentLease) {
            wppIsMaster = false;
            wppStopMasterHeartbeat();
            wppDetachMasterCommandListener();
            if (localStorage.getItem(WPP_MASTER_TAB_LOCK_KEY) === WPP_MASTER_TAB_ID) localStorage.removeItem(WPP_MASTER_TAB_LOCK_KEY);
            wppUpdateUi();
            return;
        }

        const senderId = String(claimedCommand.senderId || '');
        if (!/^[A-Za-z0-9_-]{8,128}$/.test(senderId)) {
            console.warn('Perintah Remote memiliki senderId yang tidak valid.');
            return;
        }
        const action = String(claimedCommand.action || '').toUpperCase();
        const permission = wppActionPermission(action);
        const createdAt = Number(claimedCommand.createdAt || 0);
        const startedAt = Number(activeMaster.startedAt || 0);
        if (!createdAt || createdAt < startedAt) return;

        const deviceSnapshot = await wppSessionRef.child('devices').child(senderId).once('value');
        const device = deviceSnapshot.val();
        const trusted = wppTrustedApprovals[senderId];
        const approved = Boolean(
            device &&
            device.role === 'remote_operator' &&
            device.status === 'approved' &&
            device.uid === claimedCommand.senderUid &&
            claimedCommand.senderUid === currentUser?.uid &&
            trusted?.status === 'approved' &&
            trusted.uid === claimedCommand.senderUid &&
            trusted.publicKey &&
            device.publicKey === trusted.publicKey
        );
        const permitted = Boolean(
            approved &&
            permission &&
            device.permissions?.[permission] === true &&
            trusted.permissions?.[permission] === true
        );
        const signedData = {
            action,
            payload: claimedCommand.payload || {},
            senderId,
            senderUid: claimedCommand.senderUid,
            createdAt
        };
        const signatureValid = permitted &&
            await wppVerifyRemoteCommand(trusted.publicKey, signedData, claimedCommand.signature);
        if (!permitted || !signatureValid) {
            console.warn('Perintah ditolak oleh validasi Master (approval, izin, tanda tangan, atau lease).', senderId, action);
            return;
        }

        await wppExecuteMasterAction(action, claimedCommand.payload || {});
    } catch (error) {
        console.error('Perintah Remote gagal divalidasi atau dijalankan di PC Master.', error);
        showToast('Perintah Remote Gagal', error.message || 'Perintah tidak dapat dijalankan.', 'error');
    } finally {
        await commandRef.remove().catch(error => console.warn('Perintah selesai belum dapat dihapus dari antrean.', error));
    }
}

async function wppExecuteMasterAction(action, payload) {
    switch (action) {
        case 'NEXT_SLIDE': return navigateSlide('down');
        case 'PREV_SLIDE': return navigateSlide('up');
        case 'SELECT_SLIDE': {
            const index = Number(payload.index);
            if (!Number.isInteger(index) || index < 0 || index >= activeSlides.length) throw new Error('Indeks slide tidak tersedia pada PC Master.');
            return selectSlide(index);
        }
        case 'SELECT_SERMON_SLIDE': {
            const index = Number(payload.index);
            if (!Number.isInteger(index) || index < 0 || index >= sermonSlidesArray.length) throw new Error('Slide khotbah tidak tersedia pada PC Master.');
            return selectSermonSlide(index);
        }
        case 'SERMON_DISPLAY_CLEAR': return toggleSermonDisplayClear();
        case 'SELECT_SONG':
            if (typeof payload.title !== 'string' || !Object.prototype.hasOwnProperty.call(songBank, payload.title)) throw new Error('Lagu tidak tersedia pada Bank Lagu PC Master.');
            return loadSongToQueue(payload.title);
        case 'OPEN_SONGS': return switchTab('lagu');
        case 'TOGGLE_ACTION':
            if (!['clear', 'black', 'logo'].includes(payload.target)) throw new Error('Aksi tampilan tidak valid.');
            return toggleAction(payload.target);
        case 'CAMERA_ON': {
            let state = 'unknown';
            try { if (navigator.permissions?.query) state = (await navigator.permissions.query({ name: 'camera' })).state; } catch (_) {}
            if (state === 'denied') { showToast('Izin Kamera Master Ditolak', 'Izinkan kamera situs WebPresenter Pro melalui pengaturan situs pada PC Master.', 'warning'); return; }
            const started = await turnOnCamera();
            if (!started) showToast('Kamera Master Belum Aktif', 'Periksa izin kamera browser dan perangkat kamera pada komputer Master.', 'warning');
            return started;
        }
        case 'CAMERA_OFF': return turnOffCamera();
        case 'SELECT_BACKGROUND': {
            if (payload.backgroundId) {
                if (payload.backgroundId === 'current' && configBg?.value) return applyBg(configBg.type, configBg.value);
                const item = (mediaGalleryArray || []).find(entry => 'library:' + entry.id === payload.backgroundId);
                if (!item) throw new Error('Background tidak ditemukan di galeri PC Master.');
                return applyBg(item.type, item.data);
            }
            if (['color', 'gradient'].includes(payload.type) && typeof payload.value === 'string' && payload.value.length <= 180) return applyBg(payload.type, payload.value);
            if (payload.type === 'image' && /^https?:\/\//i.test(String(payload.value || ''))) return applyBg('image', payload.value);
            throw new Error('Pilihan background tidak valid.');
        }
        case 'SWITCH_VIDEO_SOURCE': {
            if (payload.videoId === 'current' && configBg?.type === 'video' && configBg.value) return applyBg('video', configBg.value);
            const item = (mediaGalleryArray || []).find(entry => 'library:' + entry.id === payload.videoId && entry.type === 'video');
            if (!item) throw new Error('Video tidak ditemukan di galeri PC Master.');
            return applyBg('video', item.data);
        }
        case 'OPEN_BIBLE': return switchTab('alkitab');
        case 'SELECT_BIBLE_TRANSLATION':
            if (!Array.isArray(bibleTranslations) || !bibleTranslations.some(item => item.id === payload.translationId)) throw new Error('Terjemahan Alkitab tidak ditemukan pada akun Master.');
            return changeBibleTranslation(payload.translationId);
        case 'SHOW_BIBLE_VERSE':
            if (!payload || typeof payload.kitab !== 'string' || !payload.kitab || !Number.isFinite(Number(payload.pasal))) throw new Error('Referensi ayat tidak valid.');
            return loadVerseToQueue(payload);
        case 'OPEN_BACKGROUND': return switchTab('media');
        case 'OPEN_SYSTEM_SETTINGS': return switchTab('pengaturan');
        case 'SET_FONT_SIZE':
            if (!['jemaat', 'stage'].includes(payload.target)) throw new Error('Target ukuran font tidak valid.');
            return changeFontSize(payload.target, String(payload.value));
        case 'SET_CHURCH_NAME': return updateChurchName(String(payload.value || ''));
        case 'SET_MOTION_SETTING': {
            const value = payload.value;
            if (payload.key === 'preset') return selectWorshipMotionPreset(String(value));
            if (payload.key === 'enabled') return changeWorshipMotionEnabled(Boolean(value));
            if (payload.key === 'duration') return changeWorshipMotionDuration(Number(value));
            if (payload.key === 'trigger') return changeWorshipMotionTrigger(String(value));
            if (payload.key === 'bundle' && value && typeof value === 'object') {
                if (Object.prototype.hasOwnProperty.call(WORSHIP_MOTION_PRESETS, value.preset)) worshipMotionPreset = value.preset;
                worshipMotionEnabled = value.enabled !== false;
                worshipMotionDuration = Math.max(200, Math.min(1500, Number(value.duration) || 750));
                worshipMotionTrigger = value.trigger === 'song-start' ? 'song-start' : 'every-slide';
                worshipMotionConfigOpen = true;
                renderWorshipMotionPanel();
                saveWorshipMotionSettings();
                return;
            }
            throw new Error('Pengaturan Motion tidak valid.');
        }
        case 'OPEN_PDF': case 'PDF_NEXT_PAGE': case 'PDF_PREV_PAGE':
            throw new Error('PDF masih berada di ruang WL/Pengkhotbah lokal dan belum memiliki output presentasi Operator Master.');
        case 'AUDIO_TOGGLE':
            throw new Error('Dashboard Operator belum memiliki pemutar audio mandiri yang dapat dikendalikan dari Remote.');
        default: throw new Error('Action Remote tidak dikenal: ' + action);
    }
}

function wppDetachMasterCommandListener() {
    if (wppCommandRef && wppCommandCallback) wppCommandRef.off('child_added', wppCommandCallback);
    wppCommandRef = null; wppCommandCallback = null;
}
function wppStartMasterHeartbeat() {
    if (wppMasterHeartbeatStarted || wppMasterHeartbeatTimer || !wppSessionRef || !wppIsMaster) return;
    // Set the lock before any RTDB write: local snapshots can fire synchronously.
    wppMasterHeartbeatStarted = true;
    const sessionRef = wppSessionRef;
    const presence = sessionRef.child('presence/master/' + WPP_MASTER_TAB_ID);
    presence.onDisconnect()
        .set({ online: false, lastSeen: firebase.database.ServerValue.TIMESTAMP })
        .catch(error => console.warn('onDisconnect Master gagal didaftarkan.', error));
    const heartbeat = () => {
        if (!wppMasterHeartbeatStarted || !wppIsMaster || wppSessionRef !== sessionRef) return;
        // One atomic write reduces duplicate value events and avoids recursive start attempts.
        sessionRef.child('presence/master/' + WPP_MASTER_TAB_ID).set({
            online: true,
            lastSeen: firebase.database.ServerValue.TIMESTAMP
        }).catch(error => console.warn('Heartbeat Master gagal.', error));
    };
    wppMasterHeartbeatTimer = setInterval(heartbeat, 20000);
    heartbeat();
}
function wppStopMasterHeartbeat() {
    wppMasterHeartbeatStarted = false;
    if (wppMasterHeartbeatTimer) clearInterval(wppMasterHeartbeatTimer);
    wppMasterHeartbeatTimer = null;
}


async function wppReconcileTrustedDevices(sessionData) {
    if (!wppIsMaster || !wppSessionRef) return;
    const devices = sessionData?.devices || {};
    for (const [deviceId, device] of Object.entries(devices)) {
        if (!device || device.status !== 'approved') continue;
        const trusted = wppTrustedApprovals[deviceId];
        const trustedHere = Boolean(
            trusted && trusted.status === 'approved' &&
            trusted.uid === device.uid &&
            trusted.publicKey && trusted.publicKey === device.publicKey
        );
        if (!trustedHere) {
            await wppSessionRef.child('devices/' + deviceId).update({
                status: 'pending',
                reapprovalRequired: true
            }).catch(error => console.warn('Perangkat lama menunggu persetujuan ulang.', deviceId, error));
        }
    }
}
async function wppStartMasterSession() {
    if (wppMasterStartInFlight) return;
    if (currentAppAccessMode !== 'operator' || !firebaseActive || !currentUser || !activeGerejaId) {
        showToast('Master Tidak Dapat Dimulai', 'Pilih Mode Operator dan pastikan profil GKIN HUB memiliki gerejaId aktif.', 'warning');
        return;
    }

    const ref = wppGetSessionRef();
    if (!ref) {
        showToast('Master Tidak Dapat Dimulai', 'Referensi Firebase untuk sesi gereja belum tersedia.', 'error');
        return;
    }

    wppMasterStartInFlight = true;
    wppUpdateUi();

    // Audio activation is useful for future media controls, but must never delay
    // the Master connection handshake.
    try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) {
            if (!wppAudioUnlockContext || wppAudioUnlockContext.state === 'closed') {
                wppAudioUnlockContext = new AudioContextClass();
            }
            if (wppAudioUnlockContext.state !== 'running') {
                wppAudioUnlockContext.resume().catch(error => console.info('Audio unlock dilewati:', error));
            }
        }
    } catch (unlockError) {
        console.info('Audio unlock tidak tersedia atau tidak diperlukan pada browser ini.', unlockError);
    }

    try {
        // Read only the lease and its presence instead of downloading the entire
        // session tree (catalog, device list and command queue).
        const masterSnapshot = await ref.child('master').once('value');
        const old = masterSnapshot.val() || wppSessionData?.master || null;
        let presence = null;
        if (old?.deviceId) {
            const presenceSnapshot = await ref.child('presence/master/' + (old.sessionId || old.deviceId)).once('value');
            presence = presenceSnapshot.val();
        }

        const seen = Number(presence?.lastSeen || old?.lastSeen || old?.startedAt || 0);
        const looksOnline = old?.status === 'online' && seen > 0 && (wppNow() - seen) < 70000 && presence?.online !== false;
        let takeover = Boolean(old && old.deviceId !== remoteDeviceId && !looksOnline);
        if (looksOnline && old.deviceId !== remoteDeviceId) {
            takeover = await customConfirm('Ambil Alih Operator Master', 'Master saat ini adalah ' + (old.deviceName || 'perangkat lain') + '. Mengambil alih akan memutus kendali perangkat tersebut. Lanjutkan?');
            if (!takeover) return;
        }

        // Preserve the existing ownership checks and lease transaction.
        await ref.child('ownerUid').set(currentUser.uid);
        await ref.child('churchId').set(activeGerejaId);
        const startedAt = wppNow();
        localStorage.setItem(WPP_MASTER_TAB_LOCK_KEY, WPP_MASTER_TAB_ID);
        const masterRecord = {
            deviceId: remoteDeviceId,
            sessionId: WPP_MASTER_TAB_ID,
            deviceName: wppDeviceName(),
            uid: currentUser.uid,
            status: 'online',
            startedAt,
            lastSeen: startedAt
        };
        const result = await ref.child('master').transaction(existing => {
            if (existing && existing.status === 'online' && existing.deviceId !== remoteDeviceId && !takeover) {
                if (wppNow() - Number(existing.lastSeen || existing.startedAt || 0) < 70000) return;
            }
            return masterRecord;
        }, undefined, false);
        if (!result.committed) throw new Error('Master lain masih aktif. Pastikan komputer tersebut sudah offline atau gunakan Ambil Alih.');

        // Make the Master responsive immediately after the lease is secured.
        wppIsMaster = true;
        wppMultiDeviceRole = 'master';
        wppLoadTrustedApprovals();
        wppSessionData = Object.assign({}, wppSessionData || {}, {
            ownerUid: currentUser.uid,
            churchId: activeGerejaId,
            master: masterRecord
        });
        wppStartMasterHeartbeat();
        wppAttachMasterCommandListener();
        wppUpdateUi();
        showToast('Sesi Master Aktif', 'PC ini sekarang menjadi pusat eksekusi perintah Remote.', 'success');

        // Catalog/state hydration and reapproval checks run in parallel in the
        // background. A slow camera enumeration or old-device check no longer
        // blocks the Remote pairing window from opening.
        Promise.all([
            wppPublishMasterCatalog(),
            wppPublishLiveState(),
            ref.child('devices').once('value').then(snapshot =>
                wppReconcileTrustedDevices({ devices: snapshot.val() || {} })
            )
        ]).catch(error => {
            console.warn('Pemuatan awal data Master belum lengkap.', error);
            showToast('Master Aktif · Sinkronisasi', 'Sesi sudah aktif, sebagian informasi perangkat/media masih disinkronkan.', 'warning');
        });
    } catch (error) {
        wppIsMaster = false;
        if (localStorage.getItem(WPP_MASTER_TAB_LOCK_KEY) === WPP_MASTER_TAB_ID) localStorage.removeItem(WPP_MASTER_TAB_LOCK_KEY);
        showToast('Gagal Memulai Master', error.message || 'Sesi Master tidak dapat dimulai.', 'error');
    } finally {
        wppMasterStartInFlight = false;
        wppUpdateUi();
    }
}
async function wppStopMasterSession() {
    if (!wppIsMaster || !wppSessionRef || wppMasterStopInFlight) return;

    // Stop local command execution immediately; the UI must not wait for the
    // Firebase round-trip before showing that the operator is ending the session.
    wppMasterStopInFlight = true;
    wppIsMaster = false;
    wppStopMasterHeartbeat();
    wppDetachMasterCommandListener();
    if (localStorage.getItem(WPP_MASTER_TAB_LOCK_KEY) === WPP_MASTER_TAB_ID) localStorage.removeItem(WPP_MASTER_TAB_LOCK_KEY);
    wppUpdateUi();

    const masterRef = wppSessionRef.child('master');
    const presence = wppSessionRef.child('presence/master/' + WPP_MASTER_TAB_ID);
    let leaseClosed = false;
    try {
        const results = await Promise.all([
            masterRef.transaction(existing => {
                if (!existing || existing.deviceId !== remoteDeviceId || existing.sessionId !== WPP_MASTER_TAB_ID) return;
                return Object.assign({}, existing, { status: 'offline', lastSeen: wppNow() });
            }, undefined, false),
            presence.set({ online: false, lastSeen: firebase.database.ServerValue.TIMESTAMP }),
            presence.onDisconnect().cancel()
        ]);
        leaseClosed = Boolean(results[0]?.committed);
        if (leaseClosed) {
            showToast('Sesi Master Berakhir', 'PC ini sudah berhenti menerima perintah Remote.', 'success');
        } else {
            showToast('Sesi Master Lokal Berakhir', 'PC ini berhenti menerima perintah. Status sesi cloud sudah berubah atau tidak lagi dimiliki perangkat ini.', 'warning');
        }
    } catch (error) {
        console.warn('Status sesi Master belum berhasil diperbarui ke Firebase.', error);
        showToast('Master Dihentikan di PC', 'PC ini berhenti menerima perintah, tetapi Firebase belum mengonfirmasi status offline. Periksa koneksi internet.', 'warning');
    } finally {
        wppMasterStopInFlight = false;
        wppUpdateUi();
    }
}
async function wppToggleMasterSession() {
    if (wppMasterStartInFlight || wppMasterStopInFlight) return;
    return wppIsMaster ? wppStopMasterSession() : wppStartMasterSession();
}

async function approveWppRemoteDevice(id) {
    if (!wppIsMaster || !wppSessionRef) return;
    const device = wppSessionData?.devices?.[id]; if (!device || device.status !== 'pending' || device.uid !== currentUser?.uid) return;
    const permissions = wppDefaultPermissions();
    wppTrustedApprovals[id] = { status: 'approved', uid: device.uid, name: device.name || 'Perangkat Remote', permissions, approvedAt: wppNow() };
    wppSaveTrustedApprovals();
    try { await wppSessionRef.child('devices/' + id).update({ status: 'approved', permissions, approvedAt: firebase.database.ServerValue.TIMESTAMP }); showToast('Remote Disetujui', (device.name || 'Perangkat') + ' sekarang dapat menggunakan izin aktif.', 'success'); }
    catch (error) { delete wppTrustedApprovals[id]; wppSaveTrustedApprovals(); showToast('Persetujuan Gagal', error.message, 'error'); }
    wppUpdateUi();
}
async function updateWppRemotePermissions(id, value) {
    if (!wppIsMaster || !wppSessionRef || !wppTrustedApprovals[id]) return;
    const permissions = {}; WPP_PERMISSION_KEYS.forEach(key => permissions[key] = value[key] === true);
    wppTrustedApprovals[id] = Object.assign({}, wppTrustedApprovals[id], { permissions }); wppSaveTrustedApprovals();
    try { await wppSessionRef.child('devices/' + id + '/permissions').set(permissions); }
    catch (error) { showToast('Izin Gagal Diperbarui', error.message, 'error'); }
}
async function revokeWppRemoteDevice(id) {
    if (!wppIsMaster || !wppSessionRef) return;
    delete wppTrustedApprovals[id]; wppSaveTrustedApprovals();
    try { await wppSessionRef.child('devices/' + id).update({ status: 'revoked', revokedAt: firebase.database.ServerValue.TIMESTAMP }); showToast('Akses Dicabut', 'Perangkat tidak dapat mengirim perintah lagi.', 'success'); }
    catch (error) { showToast('Gagal Mencabut Akses', error.message, 'error'); }
    wppUpdateUi();
}

function wppAttachMasterCommandListener() {
    if (!wppSessionRef || wppCommandRef || !wppIsMaster) return;
    wppCommandRef = wppSessionRef.child('commands');
    wppCommandCallback = snapshot => {
        const id = snapshot.key, command = snapshot.val();
        wppMasterCommandQueue = wppMasterCommandQueue.then(() => wppProcessMasterCommand(id, command)).catch(error => console.error('Antrean perintah Master gagal.', error));
    };
    wppCommandRef.on('child_added', wppCommandCallback, error => showToast('Remote Error', error.message, 'error'));
}
async function wppProcessMasterCommand(id, command) {
    if (!id || !command || !wppIsMaster || !wppSessionRef) return;
    const startedAt = Number(wppSessionData?.master?.startedAt || 0), createdAt = Number(command.createdAt || 0);
    const sender = String(command.senderId || ''), action = String(command.action || '').toUpperCase(), permission = wppActionPermission(action);
    if (!createdAt || createdAt < startedAt) { await wppSessionRef.child('commands/' + id).remove(); return; }
    const device = wppSessionData?.devices?.[sender], trusted = wppTrustedApprovals[sender];
    const approved = Boolean(device && device.status === 'approved' && device.uid === command.senderUid && command.senderUid === currentUser?.uid && trusted?.status === 'approved' && trusted.uid === command.senderUid);
    const allowed = Boolean(approved && permission && device.permissions?.[permission] === true && trusted.permissions?.[permission] === true);
    if (!allowed) { await wppSessionRef.child('commands/' + id).remove(); console.warn('Perintah ditolak oleh validasi Master.', sender, action); return; }
    try { await wppExecuteMasterAction(action, command.payload || {}); }
    catch (error) { showToast('Perintah Remote Gagal', error.message || action, 'error'); console.error('Eksekusi Remote gagal.', error); }
    finally { await wppSessionRef.child('commands/' + id).remove(); }
}
async function wppExecuteMasterAction(action, payload) {
    switch (action) {
        case 'NEXT_SLIDE': return navigateSlide('down');
        case 'PREV_SLIDE': return navigateSlide('up');
        case 'SELECT_SLIDE': return selectSlide(Number(payload.index));
        case 'SELECT_SERMON_SLIDE': return selectSermonSlide(Number(payload.index));
        case 'TOGGLE_ACTION':
            if (!['clear', 'black', 'logo'].includes(payload.target)) throw new Error('Aksi tampilan tidak valid.');
            return toggleAction(payload.target);
        case 'CAMERA_ON': {
            let state = 'unknown';
            try { if (navigator.permissions?.query) state = (await navigator.permissions.query({ name: 'camera' })).state; } catch (_) {}
            if (state === 'denied') { showToast('Izin Kamera Master Ditolak', 'Izinkan kamera situs melalui pengaturan browser PC Master.', 'warning'); return; }
            if (state === 'prompt' || state === 'unknown') {
                showToast('Izin Kamera PC Master', 'Browser PC Master mungkin menampilkan permintaan izin kamera. Pastikan izin diberikan pada komputer Master, bukan HP Remote.', 'warning');
            }
            const started = await turnOnCamera();
            if (!started) showToast('Kamera Master Belum Aktif', 'Periksa izin kamera browser dan perangkat kamera di PC Master.', 'warning');
            return started;
        }
        case 'CAMERA_OFF': return turnOffCamera();
        case 'SELECT_BACKGROUND': {
            if (payload.backgroundId) {
                const item = (mediaGalleryArray || []).find(entry => 'library:' + entry.id === payload.backgroundId);
                if (!item) throw new Error('Background tidak ditemukan di galeri PC Master.');
                return applyBg(item.type, item.data);
            }
            if (['color', 'gradient'].includes(payload.type) && typeof payload.value === 'string' && payload.value.length <= 180) return applyBg(payload.type, payload.value);
            if (payload.type === 'image' && /^https?:\/\//i.test(String(payload.value || ''))) return applyBg('image', payload.value);
            throw new Error('Pilihan background tidak valid.');
        }
        case 'SWITCH_VIDEO_SOURCE': {
            if (payload.videoId === 'current' && configBg?.type === 'video' && configBg.value) return applyBg('video', configBg.value);
            const video = (mediaGalleryArray || []).find(entry => 'library:' + entry.id === payload.videoId && entry.type === 'video');
            if (!video) throw new Error('Video tidak ditemukan di galeri PC Master.');
            return applyBg('video', video.data);
        }
        case 'OPEN_BIBLE': return switchTab('alkitab');
        case 'SHOW_BIBLE_VERSE':
            if (!payload || typeof payload.kitab !== 'string' || !payload.kitab || !Number.isFinite(Number(payload.pasal))) throw new Error('Referensi ayat tidak valid.');
            return loadVerseToQueue(payload);
        case 'OPEN_BACKGROUND': return switchTab('media');
        case 'OPEN_SYSTEM_SETTINGS': return switchTab('pengaturan');
        case 'OPEN_PDF': case 'PDF_NEXT_PAGE': case 'PDF_PREV_PAGE':
            throw new Error('PDF masih berada di ruang WL/Pengkhotbah lokal dan belum memiliki output presentasi Operator Master.');
        case 'AUDIO_TOGGLE': throw new Error('Dashboard Operator belum memiliki pemutar audio mandiri untuk dikendalikan dari Remote.');
        default: throw new Error('Action Remote tidak dikenal: ' + action);
    }
}

async function wppPublishMasterCatalog() {
    if (!wppIsMaster || !wppSessionRef) return;
    const backgrounds = (mediaGalleryArray || []).map(item => ({ id: 'library:' + item.id, name: item.name || 'Background', type: item.type === 'video' ? 'video' : 'image' }));
    if (configBg && ['image', 'video'].includes(configBg.type) && configBg.value && !backgrounds.some(item => item.type === configBg.type && item.id === 'current')) {
        backgrounds.unshift({ id: 'current', name: 'Background Aktif di PC Master', type: configBg.type });
    }
    const videos = backgrounds.filter(item => item.type === 'video');
    let cameras = [{ id: 'default', name: 'Kamera PC Master' }];
    try {
        if (navigator.mediaDevices?.enumerateDevices) {
            const found = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'videoinput');
            if (found.length) cameras = found.map((device, index) => ({ id: 'camera:' + (index + 1), name: device.label || ('Kamera Master ' + (index + 1)) }));
        }
    } catch (_) {}
    const sermonSlides = (sermonSlidesArray || []).map((item, index) => ({ id: 'sermon:' + index, index, name: item.name || ('Slide ' + (index + 1)) }));
    wppCatalogCache = { backgrounds, pdfs: [], cameras, videos, sermonSlides };
    await wppSessionRef.child('masterCatalog').set(wppCatalogCache).catch(error => console.warn('Katalog Master gagal diperbarui.', error));
}
function wppBuildLiveState(payload = {}) {
    const sermonMode = currentMode === 'sermon';
    const activeIndex = sermonMode ? currentSermonIndex : activeSlideIndex;
    const totalSlides = sermonMode ? (Array.isArray(sermonSlidesArray) ? sermonSlidesArray.length : 0) : (Array.isArray(activeSlides) ? activeSlides.length : 0);
    const slide = !sermonMode ? (activeSlides?.[activeSlideIndex] || null) : null;
    const verse = currentMode === 'bible' ? String(slide?.displayReference || slide?.reference || slide?.header || '') : '';
    const background = (mediaGalleryArray || []).find(item => item.type === configBg?.type && item.data === configBg?.value);
    const currentBackgroundId = background ? 'library:' + background.id : (['image', 'video'].includes(configBg?.type) ? 'current' : (configBg?.type || 'color'));
    return {
        mode: currentMode || payload.currentMode || '',
        songId: currentMode === 'song' ? (activeSongTitle || '') : '',
        slideIndex: Number.isInteger(activeIndex) ? activeIndex : -1,
        totalSlides,
        cameraOn: Boolean(isCameraLive), backgroundId: currentBackgroundId,
        bibleRef: verse, pdfName: '', pdfPage: 1, audioPlaying: false,
        sermonDisplayCleared: Boolean(sermonDisplayCleared),
        updatedAt: firebase.database.ServerValue.TIMESTAMP
    };
}
async function wppPublishLiveState(payload = {}) {
    if (!wppIsMaster || !wppSessionRef) return;
    wppLiveStateCache = wppBuildLiveState(payload);
    await wppSessionRef.child('liveState').set(wppLiveStateCache).catch(error => console.warn('Live State gagal diperbarui.', error));
}
function publishWppLiveState(payload) { if (wppIsMaster) wppPublishLiveState(payload); }
function publishWppMasterCatalog() { if (wppIsMaster) wppPublishMasterCatalog(); }

function startWppMultiDeviceEngine(role = '') {
    if (wppMultiDeviceStarted && wppSessionRef) return;
    wppMultiDeviceRole = role || (wppIsMultiRemoteMode() ? 'remote_operator' : 'operator');
    if (!firebaseActive || !currentUser || !activeGerejaId) {
        wppRemoteStatus = isWppRemoteDevice() ? 'offline' : wppRemoteStatus;
        wppUpdateUi();
        showToast('Multi-Device Belum Siap', 'Akun ini belum memiliki gerejaId aktif pada profil GKIN HUB. Hubungi Administrator gereja.', 'warning');
        return;
    }
    wppMultiDeviceStarted = true;
    wppLoadTrustedApprovals(); wppSessionRef = wppGetSessionRef();
    firebase.database().ref('.info/serverTimeOffset').on('value', snapshot => { wppServerTimeOffset = Number(snapshot.val() || 0); });
    wppStartSessionListener();
    if (isWppRemoteDevice()) {
        wppRemoteStatus = 'offline';
        wppUpdateUi();
        // Prepare/import the device identity while the user is viewing the app,
        // not after the Master has already appeared online.
        wppGetDeviceKeyPair().catch(error => {
            console.error('Persiapan keamanan Remote gagal.', error);
            wppPairingErrorMessage = error.message || 'Kunci keamanan Remote tidak dapat disiapkan.';
            wppRemoteStatus = 'pairing_error';
            wppUpdateUi();
        });
    }
}
function stopWppMultiDeviceEngine() {
    if (wppRemoteSettingTimer) clearTimeout(wppRemoteSettingTimer);
    wppRemoteSettingTimer = null;
    if (wppSessionRef && wppSessionCallback) wppSessionRef.off('value', wppSessionCallback);
    wppDetachMasterCommandListener();
    wppStopMasterHeartbeat(); wppStopRemoteHeartbeat();
    wppSessionRef = null; wppSessionCallback = null; wppSessionData = null; wppCommandRef = null; wppCommandCallback = null;
    wppIsMaster = false; wppMultiDeviceStarted = false; wppMultiDeviceRole = ''; wppRemoteStatus = 'offline'; wppRemotePermissions = {};
    wppMasterHeartbeatStarted = false;
    wppDeviceKeyPair = null; wppDeviceKeyPairPromise = null; wppDevicePublicKeyCache = '';
    wppPairingRequestInFlight = false; wppPairingErrorMessage = '';
    wppMasterStartInFlight = false;
    wppMasterStopInFlight = false;
    wppUpdateUi();
}
function wppStartSessionListener() {
    if (!wppSessionRef || wppSessionCallback) return;
    wppSessionCallback = snapshot => {
        wppSessionData = snapshot.val() || null;
        if (isWppRemoteDevice()) wppHandleRemoteSessionUpdate();
        else {
            const master = wppSessionData?.master;
            wppIsMaster = Boolean(master && master.deviceId === remoteDeviceId && master.status === 'online');
            if (wppIsMaster && master && master.deviceId === remoteDeviceId && master.status === 'online') {
                wppAttachMasterCommandListener();
                wppStartMasterHeartbeat();
            } else {
                wppIsMaster = false;
                wppStopMasterHeartbeat();
                wppDetachMasterCommandListener();
            }
        }
        wppUpdateUi();
    };
    wppSessionRef.on('value', wppSessionCallback, error => showToast('Multi-Device Error', error.message || 'Sesi tidak dapat dibaca.', 'error'));
}
function wppHandleRemoteSessionUpdate() {
    const master = wppSessionData?.master; wppRemoteMasterName = master?.deviceName || '';
    if (!wppSessionData || wppSessionData.ownerUid !== currentUser?.uid || !wppIsMasterOnline()) {
        wppRemoteStatus = 'offline'; wppRemoteDeviceRecord = null; wppRemotePermissions = {}; return;
    }
    if (master.deviceId === remoteDeviceId) { wppRemoteStatus = 'offline'; return; }
    const device = wppSessionData.devices?.[remoteDeviceId];
    if (device?.status === 'revoked') { wppRemoteStatus = 'revoked'; wppRemoteDeviceRecord = device; wppRemotePermissions = {}; return; }
    if (!device) { wppRemoteStatus = 'pending'; wppRegisterRemoteDevice().catch(error => console.warn('Pairing gagal.', error)); return; }
    wppRemoteDeviceRecord = device; wppRemoteStatus = device.status || 'pending';
    wppRemotePermissions = device.status === 'approved' ? (device.permissions || {}) : {};
    wppLiveStateCache = wppSessionData.liveState || null; wppCatalogCache = wppSessionData.masterCatalog || { backgrounds: [], pdfs: [], cameras: [], videos: [] };
    if (device.status === 'approved') wppStartRemoteHeartbeat(); else wppStopRemoteHeartbeat();
}
async function wppRegisterRemoteDevice() {
    if (!isWppRemoteDevice() || !wppSessionRef || !wppIsMasterOnline()) return;
    const old = wppSessionData?.devices?.[remoteDeviceId]; if (old?.status === 'revoked') return;
    await wppSessionRef.child('devices/' + remoteDeviceId).set({
        uid: currentUser.uid, name: wppDeviceName(), role: 'remote_operator',
        status: old?.status === 'approved' ? 'approved' : 'pending',
        lastSeen: firebase.database.ServerValue.TIMESTAMP, permissions: old?.permissions || wppDefaultPermissions()
    });
    wppRemoteStatus = old?.status === 'approved' ? 'approved' : 'pending'; wppRemotePermissions = old?.permissions || {}; wppUpdateUi();
}
function wppStartRemoteHeartbeat() {
    if (wppRemoteHeartbeatTimer || !wppSessionRef || !isWppRemoteDevice()) return;
    wppDevicePresenceRef = wppSessionRef.child('presence/devices/' + remoteDeviceId);
    wppDevicePresenceRef.onDisconnect().set({ online: false, lastSeen: firebase.database.ServerValue.TIMESTAMP });
    const beat = () => {
        if (!wppSessionRef || wppRemoteStatus !== 'approved') return;
        Promise.all([
            wppSessionRef.child('devices/' + remoteDeviceId + '/lastSeen').set(firebase.database.ServerValue.TIMESTAMP),
            wppDevicePresenceRef.set({ online: true, lastSeen: firebase.database.ServerValue.TIMESTAMP })
        ]).catch(error => console.warn('Presence Remote gagal.', error));
    };
    beat(); wppRemoteHeartbeatTimer = setInterval(beat, 20000);
}
function wppStopRemoteHeartbeat() {
    if (wppRemoteHeartbeatTimer) clearInterval(wppRemoteHeartbeatTimer);
    wppRemoteHeartbeatTimer = null;
    if (wppDevicePresenceRef) { wppDevicePresenceRef.onDisconnect().cancel().catch(() => {}); wppDevicePresenceRef = null; }
}
async function wppCopyRemoteLink() {
    if (!['https:', 'http:'].includes(window.location.protocol)) { showToast('Link Remote Tidak Valid', 'Buka WebPresenter Pro melalui HTTPS atau localhost.', 'warning'); return; }
    const url = new URL(window.location.href); url.search = ''; url.searchParams.set('multiRemote', '1');
    try { await navigator.clipboard.writeText(url.toString()); showToast('Link Remote Disalin', 'Buka tautan di perangkat kedua dan login menggunakan akun gereja yang sama.', 'success'); }
    catch (_) { showToast('Link Mode Remote', url.toString(), 'info'); }
}
function wppUpdateRemoteMediaGallery(container) {
    const target = container || document.getElementById('media-gallery-container');
    if (!target || !isWppRemoteDevice()) return false;
    target.replaceChildren();
    const items = wppCatalogCache.backgrounds || [];
    if (!items.length) {
        const empty = document.createElement('div'); empty.className = 'text-center py-4 text-gray-500 italic text-[11px] border border-dashed border-gray-800 rounded-lg p-3';
        empty.textContent = 'Katalog background PC Master belum tersedia.'; target.appendChild(empty); return true;
    }
    const grid = document.createElement('div'); grid.className = 'grid grid-cols-2 gap-2';
    items.forEach(item => {
        const button = document.createElement('button'); button.type = 'button';
        button.className = 'bg-gray-800 p-2 rounded-lg border border-gray-700 hover:border-purple-500 transition text-left';
        const permission = 'background';
        button.disabled = wppRemoteStatus !== 'approved' || wppRemotePermissions[permission] !== true;
        const name = document.createElement('span'); name.className = 'block text-[10px] text-gray-200 truncate'; name.textContent = item.name || 'Background';
        const type = document.createElement('span'); type.className = 'block text-[9px] text-gray-500 mt-1'; type.textContent = item.type === 'video' ? 'Video · PC Master' : 'Gambar · PC Master';
        button.append(name, type);
        button.addEventListener('click', () => item.type === 'video' ? sendWppRemoteCommand('SWITCH_VIDEO_SOURCE', { videoId: item.id }) : wppRemoteSelectBackground(item.id));
        grid.appendChild(button);
    });
    target.appendChild(grid); return true;
}

window.addEventListener('storage', event => {
    if (event.key === WPP_MASTER_TAB_LOCK_KEY && wppIsMaster && event.newValue !== WPP_MASTER_TAB_ID) {
        wppIsMaster = false;
        wppStopMasterHeartbeat();
        wppDetachMasterCommandListener();
        wppUpdateUi();
    }
});

let wppTouchStartPoint = null;
let wppSwipeNavigationBound = false;
function wppBindRemoteNavigationGestures() {
    if (wppSwipeNavigationBound) return;
    const zone = document.getElementById('slides-queue-container');
    if (!zone) return;
    wppSwipeNavigationBound = true;
    zone.style.touchAction = 'pan-y';
    zone.title = 'Geser ke kiri untuk slide berikutnya, ke kanan untuk slide sebelumnya.';
    zone.addEventListener('touchstart', event => {
        if (!isWppRemoteDevice() || !event.touches || !event.touches.length) return;
        const touch = event.touches[0];
        wppTouchStartPoint = { x: touch.clientX, y: touch.clientY };
    }, { passive: true });
    zone.addEventListener('touchend', event => {
        if (!isWppRemoteDevice() || !wppTouchStartPoint || !event.changedTouches || !event.changedTouches.length) return;
        const touch = event.changedTouches[0];
        const dx = touch.clientX - wppTouchStartPoint.x;
        const dy = touch.clientY - wppTouchStartPoint.y;
        wppTouchStartPoint = null;
        if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
        if (dx < 0) sendWppRemoteCommand('NEXT_SLIDE', {});
        else sendWppRemoteCommand('PREV_SLIDE', {});
    }, { passive: true });
    const subtitle = document.getElementById('active-content-subtitle');
    if (subtitle) subtitle.textContent = 'Remote Master aktif: geser ke kiri/kanan pada area antrean untuk berpindah slide. Pilih lagu melalui menu Bank Lagu.';
}

function wppUpdateRemoteSermonList(container) {
    const target = container || document.getElementById('sermon-list-container');
    if (!target || !isWppRemoteDevice()) return false;
    target.replaceChildren();
    const items = wppCatalogCache.sermonSlides || [];
    const badge = document.getElementById('sermon-counter-badge');
    if (badge) badge.textContent = items.length + ' Slide · PC Master';
    if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'text-center py-8 text-gray-500 italic text-[11px] border border-dashed border-gray-800 rounded-lg p-4';
        empty.textContent = 'Belum ada slide khotbah di PC Master. Unggah gambar PPT dari komputer Operator.';
        target.appendChild(empty);
        return true;
    }
    const live = wppLiveStateCache || {};
    items.forEach(item => {
        const button = document.createElement('button');
        button.type = 'button';
        const isActive = live.mode === 'sermon' && Number(live.slideIndex) === Number(item.index);
        button.className = 'w-full rounded-lg border ' + (isActive ? 'border-blue-500 bg-blue-950/30' : 'border-gray-800 bg-gray-800/40 hover:border-blue-500') + ' p-3 text-left flex items-center gap-3 transition';
        button.disabled = wppRemoteStatus !== 'approved' || wppRemotePermissions.slides !== true;
        const number = document.createElement('span');
        number.className = 'shrink-0 rounded bg-gray-900 px-2 py-1 text-[10px] font-mono text-gray-400';
        number.textContent = String(Number(item.index) + 1);
        const name = document.createElement('span');
        name.className = 'min-w-0 flex-1 text-[11px] text-gray-200 truncate';
        name.textContent = item.name || ('Slide ' + (Number(item.index) + 1));
        button.append(number, name);
        button.addEventListener('click', () => sendWppRemoteCommand('SELECT_SERMON_SLIDE', { index: Number(item.index) }));
        target.appendChild(button);
    });
    return true;
}
