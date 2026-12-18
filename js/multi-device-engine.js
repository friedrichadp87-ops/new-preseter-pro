/* WebPresenter Pro — same-account Remote / Co-Operator engine.
   All control traffic stays inside rooms/{auth.uid}. */

const WPP_AUTO_MASTER_KEY = 'wppAutoMasterOnThisDevice';
const WPP_MASTER_TAB_LOCK_KEY = 'wppMasterTabLockV2';
const WPP_MASTER_TAB_ID = (window.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : ('master-tab-' + Date.now() + '-' + Math.random().toString(36).slice(2));
const WPP_MASTER_STALE_MS = 70000;
const WPP_HEARTBEAT_MS = 20000;

let wppRoomRef = null;
let wppMasterRef = null;
let wppLiveStateRef = null;
let wppActiveQueueRef = null;
let wppCatalogRef = null;
let wppCommandRef = null;
let wppMasterCallback = null;
let wppLiveStateCallback = null;
let wppActiveQueueCallback = null;
let wppCatalogCallback = null;
let wppCommandCallback = null;
let wppMasterHeartbeatTimer = null;
let wppMasterWatchTimer = null;
let wppIsMaster = false;
let wppMultiDeviceRole = 'operator';
let wppMasterRecord = null;
let wppMasterSessionId = '';
let wppMasterStartedAt = 0;
let wppServerTimeOffset = 0;
let wppServerOffsetRef = null;
let wppServerOffsetCallback = null;
let wppEngineStarted = false;
let wppMasterStartInFlight = false;
let wppMasterStopInFlight = false;
let wppMasterCommandQueue = Promise.resolve();
let wppMasterOnDisconnectRef = null;
let wppRemoteStatus = 'offline';
let wppRemoteMasterName = '';
let wppRemotePermissions = { slides: true, bible: true, background: true, camera: true, systemSettings: true };
let wppLiveStateCache = null;
let wppActiveQueueCache = null;
let wppActiveQueueId = '';
let wppActiveQueueSignature = '';
let wppNextActiveQueueId = '';
let wppActiveQueueSourceType = '';
let wppActiveQueueWriteQueue = Promise.resolve();
let wppApplyingRemoteQueue = false;
let wppCatalogCache = { backgrounds: [], videos: [], cameras: [], sermonSlides: [], motion: [] };

function wppNow() {
    return Date.now() + Number(wppServerTimeOffset || 0);
}

function wppDeviceName() {
    const platform = navigator.userAgentData?.platform || navigator.platform || 'Perangkat';
    return platform + (/android|iphone|ipad|mobile/i.test(navigator.userAgent || '') ? ' · Mobile' : ' · Desktop');
}

function wppAutoMasterEnabled() {
    try { return localStorage.getItem(WPP_AUTO_MASTER_KEY) === 'true'; }
    catch (_) { return false; }
}

function wppSetAutoMasterEnabled(enabled) {
    try {
        if (enabled) localStorage.setItem(WPP_AUTO_MASTER_KEY, 'true');
        else localStorage.removeItem(WPP_AUTO_MASTER_KEY);
    } catch (error) {
        console.warn('Preferensi Auto-Master tidak dapat disimpan pada perangkat ini.', error);
    }
    wppUpdateUi();
    if (enabled && currentAppAccessMode === 'operator' && !wppIsMaster && !wppIsMasterOnline()) {
        wppStartMasterSession({ automatic: true }).catch(error => console.warn('Auto-Master belum dapat dimulai.', error));
    }
}

function wppGetAuthenticatedDatabase() {
    if (!firebaseActive || !currentUser || typeof firebase === 'undefined' || typeof firebase.app !== 'function') return null;
    try {
        const app = firebase.app();
        if (app.name !== '[DEFAULT]' || app.options?.projectId !== firebaseConfig.projectId) return null;
        const auth = app.auth();
        if (!auth.currentUser || auth.currentUser.uid !== currentUser.uid) return null;
        return app.database();
    } catch (error) {
        console.warn('Firebase Auth/Database belum siap untuk Remote.', error);
        return null;
    }
}

function wppGetRoomRef() {
    const database = wppGetAuthenticatedDatabase();
    if (!database || !currentUser?.uid) return null;
    return database.ref('rooms/' + currentUser.uid);
}

function wppIsMultiRemoteMode() {
    return isWppRemoteDevice();
}

function isWppRemoteDevice() {
    return Boolean(
        currentAppAccessMode === 'operator' &&
        !wppIsMaster &&
        wppRemoteStatus === 'connected' &&
        wppMasterRecord &&
        wppMasterRecord.deviceId !== remoteDeviceId
    );
}

function wppMasterIsFresh(master) {
    if (!master || master.status !== 'online') return false;
    const lastSeen = Number(master.lastSeen || master.startedAt || 0);
    return lastSeen > 0 && (wppNow() - lastSeen) < WPP_MASTER_STALE_MS;
}

function wppIsMasterOnline() {
    return wppMasterIsFresh(wppMasterRecord);
}

function wppSetText(id, value) {
    const node = document.getElementById(id);
    if (node) node.textContent = String(value ?? '');
}

function wppUpdateUi() {
    const badge = document.getElementById('wpp-master-badge');
    const status = document.getElementById('wpp-master-status');
    const button = document.getElementById('wpp-master-toggle-button');
    const autoCheckbox = document.getElementById('wpp-auto-master-checkbox');
    const deviceId = document.getElementById('remote-device-id');
    const banner = document.getElementById('wpp-remote-banner');
    const bannerTitle = document.getElementById('wpp-remote-banner-title');
    const bannerDetail = document.getElementById('wpp-remote-banner-detail');
    const online = wppIsMasterOnline();
    const remote = isWppRemoteDevice();

    if (deviceId) deviceId.textContent = 'Device ID: ' + remoteDeviceId;
    if (autoCheckbox && autoCheckbox.checked !== wppAutoMasterEnabled()) autoCheckbox.checked = wppAutoMasterEnabled();

    if (badge) {
        badge.textContent = wppIsMaster && online
            ? 'MASTER AKTIF'
            : (remote ? 'TERHUBUNG KE MASTER' : 'BELUM AKTIF');
        badge.className = 'px-2 py-1 rounded-full text-[10px] font-bold border ' +
            (wppIsMaster && online
                ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                : (remote ? 'bg-sky-950 text-sky-300 border-sky-800' : 'bg-gray-900 text-gray-400 border-gray-700'));
    }

    if (status) {
        if (wppIsMaster && online) {
            status.textContent = 'Komputer ini adalah Master. Perangkat lain yang login dengan akun yang sama dapat langsung menjadi Co-Operator.';
            status.className = 'mt-2 text-[10px] text-emerald-300 leading-relaxed';
        } else if (remote) {
            status.textContent = 'Terhubung ke ' + (wppRemoteMasterName || wppMasterRecord?.deviceName || 'PC Master') + '. Semua aksi presentasi dikirim ke komputer Master.';
            status.className = 'mt-2 text-[10px] text-sky-300 leading-relaxed';
        } else if (online && wppMasterRecord?.deviceId === remoteDeviceId) {
            status.textContent = 'Master aktif pada perangkat ini. Muat ulang atau aktifkan sesi Master kembali untuk mengklaim tab ini.';
            status.className = 'mt-2 text-[10px] text-amber-300 leading-relaxed';
        } else {
            status.textContent = 'Belum ada Master aktif. Aplikasi tetap dapat digunakan secara lokal atau perangkat ini dapat diaktifkan sebagai Master.';
            status.className = 'mt-2 text-[10px] text-gray-500 leading-relaxed';
        }
    }

    if (button) {
        const busy = wppMasterStartInFlight || wppMasterStopInFlight;
        button.disabled = busy;
        button.setAttribute('aria-busy', busy ? 'true' : 'false');
        button.textContent = busy
            ? (wppMasterStartInFlight ? 'Mengaktifkan Master...' : 'Menonaktifkan Master...')
            : (wppIsMaster ? 'Nonaktifkan' : (online && wppMasterRecord?.deviceId !== remoteDeviceId ? 'Ambil Alih Master' : 'Aktifkan Master'));
        button.className = 'w-full mt-3 min-h-[44px] rounded-lg font-semibold py-2.5 transition disabled:opacity-60 disabled:cursor-wait ' +
            (wppIsMaster ? 'bg-rose-700 hover:bg-rose-600 text-white' : 'bg-emerald-600 hover:bg-emerald-500 text-white');
    }

    if (banner) {
        if (remote) {
            banner.classList.remove('hidden');
            if (bannerTitle) bannerTitle.textContent = 'Remote / Co-Operator · Terhubung';
            if (bannerDetail) {
                const live = wppLiveStateCache || {};
                const slide = Number(live.currentSlideIndex ?? live.slideIndex);
                bannerDetail.textContent = (wppRemoteMasterName || 'PC Master') +
                    (live.currentMode ? ' · ' + live.currentMode : '') +
                    (Number.isInteger(slide) && slide >= 0 ? ' · Slide ' + (slide + 1) : '');
            }
            banner.className = 'fixed z-[130] top-2 left-1/2 -translate-x-1/2 max-w-[min(94vw,620px)] w-max rounded-xl border border-emerald-800 bg-emerald-950/95 px-3 py-2 shadow-xl text-emerald-100';
        } else {
            banner.classList.add('hidden');
        }
    }

    const cameraButton = document.getElementById('btn-remote-camera');
    const cameraLabel = document.getElementById('txt-remote-camera');
    const cameraOn = Boolean(wppLiveStateCache?.cameraOn ?? wppLiveStateCache?.cameraLive);
    if (cameraButton) {
        cameraButton.disabled = false;
        cameraButton.setAttribute('aria-pressed', cameraOn ? 'true' : 'false');
        cameraButton.className = cameraOn
            ? 'bg-rose-700 hover:bg-rose-600 border border-rose-600 rounded-lg py-3 text-white font-semibold text-[11px] flex items-center justify-center gap-2'
            : 'bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-lg py-3 text-purple-300 font-semibold text-[11px] flex items-center justify-center gap-2';
    }
    if (cameraLabel) cameraLabel.textContent = cameraOn ? 'Matikan Kamera PC' : 'Nyalakan Kamera PC';

    const liveIndicator = document.getElementById('remote-live-indicator');
    if (liveIndicator) liveIndicator.textContent = wppIsMaster && online ? 'Master perangkat ini' : (remote ? 'Terhubung ke Master' : 'Menunggu Master');
}

function wppUpdateRemotePreview() {
    const state = wppLiveStateCache || {};
    const current = document.getElementById('remote-current-text');
    const next = document.getElementById('remote-next-text');
    if (current) {
        current.textContent = [state.currentReference, state.currentText].filter(Boolean).join('\n') ||
            (state.currentMode === 'sermon' ? 'Slide khotbah sedang tampil.' : 'Belum ada teks aktif.');
    }
    if (next) {
        next.textContent = [state.nextReference, state.nextText].filter(Boolean).join('\n') || '-';
    }
}

function wppApplyRemoteLiveState(data) {
    if (!data || typeof data !== 'object') return;
    wppLiveStateCache = Object.assign({}, data, {
        cameraOn: data.cameraLive === true || data.cameraOn === true
    });
    if (!isWppRemoteDevice()) {
        wppUpdateRemotePreview();
        wppUpdateUi();
        return;
    }

    if (Array.isArray(data.slideQueue) && (!wppActiveQueueCache ||
        (data.queueId && data.queueId !== wppActiveQueueCache.queueId))) {
        activeSlides = data.slideQueue.slice(0, 300).map(item => ({
            header: String(item?.header || ''),
            text: String(item?.text || ''),
            reference: String(item?.reference || ''),
            displayReference: String(item?.displayReference || ''),
            translation: String(item?.translation || ''),
            wartaPage: item?.wartaPage || null
        }));
        if (data.currentMode) currentMode = String(data.currentMode);
        if (currentMode === 'sermon') {
            currentSermonIndex = Number.isInteger(Number(data.currentSlideIndex)) ? Number(data.currentSlideIndex) : -1;
            activeSlideIndex = currentSermonIndex;
        } else {
            activeSlideIndex = Number.isInteger(Number(data.currentSlideIndex)) ? Number(data.currentSlideIndex) : -1;
        }
        if (typeof data.activeSongTitle === 'string') activeSongTitle = data.activeSongTitle;
        if (data.states && typeof data.states === 'object') {
            actionStates = {
                clear: data.states.clear === true,
                black: data.states.black === true,
                logo: data.states.logo === true
            };
        }
        if (data.worshipMotion && typeof data.worshipMotion === 'object') {
            const motion = data.worshipMotion;
            worshipMotionEnabled = motion.enabled !== false;
            if (typeof WORSHIP_MOTION_PRESETS !== 'undefined' &&
                Object.prototype.hasOwnProperty.call(WORSHIP_MOTION_PRESETS, motion.preset)) {
                worshipMotionPreset = motion.preset;
            }
            worshipMotionTarget = 'jemaat';
            worshipMotionTrigger = motion.trigger === 'song-start' ? 'song-start' : 'every-slide';
            worshipMotionDuration = Math.max(200, Math.min(1500, Number(motion.duration) || 750));
            if (typeof renderWorshipMotionPanel === 'function') renderWorshipMotionPanel();
        }
        if (data.bg && typeof data.bg === 'object' && data.bg.type !== 'camera' &&
            typeof data.bg.value === 'string' && !data.bg.value.startsWith('data:')) {
            configBg = { type: data.bg.type, value: data.bg.value };
        }
        renderQueue();
        updateActionButtonsUI();
        if (typeof updateOperatorPreviews === 'function') updateOperatorPreviews();
    } else if (wppActiveQueueCache && (!data.queueId || data.queueId === wppActiveQueueCache.queueId)) {
        const index = Number(data.currentSlideIndex);
        if (typeof data.currentMode === 'string') currentMode = data.currentMode;
        if (Number.isInteger(index)) {
            wppActiveQueueCache.activeIndex = index;
            activeSlideIndex = index;
            if (wppActiveQueueCache.sourceType === 'sermon') currentSermonIndex = index;
            renderQueue();
        }
        if (data.states && typeof data.states === 'object') {
            actionStates = {
                clear: data.states.clear === true,
                black: data.states.black === true,
                logo: data.states.logo === true
            };
        }
        if (data.bg && typeof data.bg === 'object' && data.bg.type !== 'camera' &&
            typeof data.bg.value === 'string' && !data.bg.value.startsWith('data:')) {
            configBg = { type: data.bg.type, value: data.bg.value };
        }
        updateActionButtonsUI();
        if (typeof updateOperatorPreviews === 'function') updateOperatorPreviews();
    }

    wppUpdateRemotePreview();
    wppUpdateUi();
    if (typeof updateCameraButtonUI === 'function') updateCameraButtonUI();
}


/* Remote / Master listener lifecycle.
   These helpers are intentionally kept together so every RTDB subscription
   has a single matching detach path. */
function wppAttachRemoteListeners() {
    if (!wppRoomRef || !isWppRemoteDevice()) return;

    if (!wppLiveStateRef) {
        wppLiveStateRef = wppRoomRef.child('live_state');
        wppLiveStateCallback = snapshot => {
            wppApplyRemoteLiveState(snapshot.val() || {});
        };
        wppLiveStateRef.on('value', wppLiveStateCallback, error => {
            console.error('Live state Master gagal dibaca.', error);
            wppSetText('wpp-master-status', 'Koneksi live state gagal: ' + (error.message || 'kesalahan Firebase.'));
        });
    }

    if (!wppActiveQueueRef) {
        wppActiveQueueRef = wppRoomRef.child('active_queue');
        wppActiveQueueCallback = snapshot => {
            const queue = snapshot.val();
            if (queue && queue.updatedBy !== remoteDeviceId) wppApplyRemoteQueue(queue);
        };
        wppActiveQueueRef.on('value', wppActiveQueueCallback, error => {
            console.error('Antrean slide Master gagal dibaca.', error);
            wppSetText('wpp-master-status', 'Antrean slide gagal dibaca: ' + (error.message || 'kesalahan Firebase.'));
        });
    }

    if (!wppCatalogRef) {
        wppCatalogRef = wppRoomRef.child('master_catalog');
        wppCatalogCallback = snapshot => {
            wppCatalogCache = Object.assign({
                backgrounds: [],
                videos: [],
                cameras: [],
                sermonSlides: [],
                motion: []
            }, snapshot.val() || {});

            if (typeof renderMediaGallery === 'function') renderMediaGallery();
            wppUpdateRemoteSermonList();
        };
        wppCatalogRef.on('value', wppCatalogCallback, error => {
            console.error('Katalog Master gagal dibaca.', error);
        });
    }
}

function wppDetachRemoteListeners() {
    if (wppLiveStateRef && wppLiveStateCallback) {
        wppLiveStateRef.off('value', wppLiveStateCallback);
    }
    if (wppCatalogRef && wppCatalogCallback) {
        wppCatalogRef.off('value', wppCatalogCallback);
    }
    if (wppActiveQueueRef && wppActiveQueueCallback) {
        wppActiveQueueRef.off('value', wppActiveQueueCallback);
    }

    wppLiveStateRef = null;
    wppLiveStateCallback = null;
    wppActiveQueueRef = null;
    wppActiveQueueCallback = null;
    wppCatalogRef = null;
    wppCatalogCallback = null;
}

function wppCreateQueueId() {
    return window.crypto?.randomUUID
        ? window.crypto.randomUUID()
        : 'queue-' + Date.now() + '-' + Math.random().toString(36).slice(2);
}

function wppQueueSourceType(mode = currentMode) {
    if (wppActiveQueueSourceType) return wppActiveQueueSourceType;
    if (mode === 'sermon' || mode === 'bible' || mode === 'song') return mode;
    if (mode === 'warta') return 'announcement';
    return '';
}

function wppGetLocalQueueSlides() {
    const sermonMode = currentMode === 'sermon';
    const slides = sermonMode ? (sermonSlidesArray || []) : (activeSlides || []);
    return slides.slice(0, 300).map((slide, index) => ({
        index,
        label: String(slide?.header || slide?.name || (currentMode === 'bible' ? `Ayat ${index + 1}` : `Slide ${index + 1}`)),
        text: String(sermonMode ? (slide?.name || '') : (slide?.text || '')),
        reference: String(slide?.displayReference || slide?.reference || '')
    }));
}

function wppGetActiveQueueMetadata() {
    const title = document.getElementById('active-content-title')?.textContent?.trim() || currentMode || 'Antrean Presentasi';
    const subtitle = document.getElementById('active-content-subtitle')?.textContent?.trim() || '';
    return {
        sourceType: wppQueueSourceType(),
        title: title.slice(0, 300),
        subtitle: subtitle.slice(0, 500)
    };
}

function wppPublishActiveQueue() {
    if (!wppIsMaster || !wppRoomRef || wppApplyingRemoteQueue || !currentMode) return false;
    const slides = wppGetLocalQueueSlides();
    if (!slides.length) return false;
    const metadata = wppGetActiveQueueMetadata();
    if (!['song', 'bible', 'sermon', 'announcement', 'playlist'].includes(metadata.sourceType)) return false;
    const signature = JSON.stringify({ ...metadata, slides });
    const slidesChanged = signature !== wppActiveQueueSignature;
    if (slidesChanged) {
        wppActiveQueueSignature = signature;
        wppActiveQueueId = wppNextActiveQueueId || wppCreateQueueId();
        wppNextActiveQueueId = '';
    }
    const activeIndex = currentMode === 'sermon' ? currentSermonIndex : activeSlideIndex;
    const queue = {
        queueId: wppActiveQueueId || wppCreateQueueId(),
        ...metadata,
        ...(slidesChanged ? { slides } : {}),
        activeIndex: Number.isInteger(Number(activeIndex)) ? Number(activeIndex) : -1,
        updatedAt: wppNow(),
        updatedBy: remoteDeviceId
    };
    wppActiveQueueId = queue.queueId;
    if (slidesChanged) {
        wppActiveQueueCache = { ...queue, slides, _localSignature: signature };
    }
    const ref = wppRoomRef.child('active_queue');
    wppActiveQueueWriteQueue = wppActiveQueueWriteQueue
        .catch(error => console.warn('Penulisan antrean sebelumnya gagal.', error))
        .then(() => slidesChanged ? ref.set(queue) : ref.update({
            activeIndex: queue.activeIndex,
            updatedAt: queue.updatedAt,
            updatedBy: queue.updatedBy
        }))
        .catch(error => console.error('Antrean slide Master gagal disinkronkan.', error));
    return true;
}

function wppPublishActiveQueueIndex() {
    if (!wppIsMaster || !wppRoomRef || wppApplyingRemoteQueue) return false;
    return wppPublishActiveQueue();
}

function wppLoadRemoteQueue(sourceType, title, subtitle, slides, initialIndex = 0) {
    if (!isWppRemoteDevice()) return false;
    if (!['song', 'bible', 'sermon', 'announcement', 'playlist'].includes(sourceType) ||
        !Array.isArray(slides) || !slides.length || slides.length > 300) {
        showToast('Antrean Tidak Valid', 'Daftar slide tidak dapat dikirim ke PC Master.', 'warning');
        return false;
    }
    return sendWppRemoteCommand('LOAD_QUEUE', {
        queueId: wppCreateQueueId(),
        sourceType,
        title: String(title || '').slice(0, 300),
        subtitle: String(subtitle || '').slice(0, 500),
        slides,
        initialIndex: Math.max(0, Math.min(slides.length - 1, Number(initialIndex) || 0))
    });
}

function wppApplyRemoteQueue(rawQueue) {
    if (!isWppRemoteDevice() || !rawQueue || !Array.isArray(rawQueue.slides)) return false;
    const sourceType = String(rawQueue.sourceType || '');
    if (!['song', 'bible', 'sermon', 'announcement', 'playlist'].includes(sourceType)) return false;
    const slides = rawQueue.slides.slice(0, 300).map((slide, index) => ({
        header: String(slide?.label || `Slide ${index + 1}`),
        text: String(slide?.text || ''),
        reference: String(slide?.reference || ''),
        displayReference: String(slide?.reference || ''),
        ...(slide?.wartaPage && typeof slide.wartaPage === 'object' ? { wartaPage: slide.wartaPage } : {})
    }));
    if (!slides.length) return false;
    const activeIndex = Math.max(0, Math.min(slides.length - 1, Number(rawQueue.activeIndex) || 0));
    wppApplyingRemoteQueue = true;
    try {
        wppActiveQueueCache = {
            queueId: String(rawQueue.queueId || ''),
            sourceType,
            title: String(rawQueue.title || ''),
            subtitle: String(rawQueue.subtitle || ''),
            slides: rawQueue.slides,
            activeIndex,
            updatedAt: Number(rawQueue.updatedAt || 0),
            updatedBy: String(rawQueue.updatedBy || '')
        };
        wppActiveQueueId = wppActiveQueueCache.queueId;
        wppActiveQueueSignature = '';
        wppActiveQueueSourceType = sourceType;
        currentMode = sourceType === 'announcement' ? 'warta' : (sourceType === 'playlist' ? 'song' : sourceType);
        activeSlides = slides;
        activeSlideIndex = activeIndex;
        if (currentMode === 'sermon') {
            sermonSlidesArray = slides.map(slide => ({ name: slide.header, data: '' }));
            currentSermonIndex = activeIndex;
        }
        if (sourceType === 'song' || sourceType === 'playlist') activeSongTitle = String(rawQueue.title || '');
        const title = document.getElementById('active-content-title');
        const subtitle = document.getElementById('active-content-subtitle');
        if (title) title.textContent = rawQueue.title || 'Antrean Master';
        if (subtitle) subtitle.textContent = rawQueue.subtitle || 'Antrean slide sedang disinkronkan dari PC Master.';
        renderQueue();
    } finally {
        wppApplyingRemoteQueue = false;
    }
    return true;
}

function wppAttachMasterCommandListener() {
    if (!wppRoomRef || wppCommandRef || !wppIsMaster) return;

    wppCommandRef = wppRoomRef.child('remote_commands');
    wppCommandCallback = snapshot => {
        const commandId = snapshot.key;
        const command = snapshot.val();
        if (!commandId || !command) return;

        // Execute in a serialized queue so fast taps from the Remote keep order.
        wppMasterCommandQueue = wppMasterCommandQueue
            .then(() => wppProcessMasterCommand(commandId, command))
            .catch(error => {
                console.error('Antrean perintah Master gagal.', error);
            });
    };

    wppCommandRef.on('child_added', wppCommandCallback, error => {
        console.error('Listener antrean Remote gagal.', error);
        showToast('Remote Error', error.message || 'Antrean perintah tidak dapat dibaca.', 'error');
    });
}

function wppDetachMasterCommandListener() {
    if (wppCommandRef && wppCommandCallback) {
        wppCommandRef.off('child_added', wppCommandCallback);
    }
    wppCommandRef = null;
    wppCommandCallback = null;
}

async function wppProcessMasterCommand(commandId, command) {
    if (!commandId || !command || !wppIsMaster || !wppRoomRef || !wppMasterRef) return;

    const commandRef = wppRoomRef.child('remote_commands/' + commandId);
    const senderDeviceId = String(command.senderDeviceId || '');
    const createdAt = Number(command.createdAt || 0);
    const localStartedAt = Number(wppMasterStartedAt || wppMasterRecord?.startedAt || 0);

    // A command from this PC, an empty sender, or an earlier Master session
    // must never be executed by the current Master.
    if (!senderDeviceId || senderDeviceId === remoteDeviceId ||
        !createdAt || !localStartedAt || createdAt < localStartedAt) {
        await commandRef.remove().catch(error => {
            console.warn('Perintah Remote kedaluwarsa belum dapat dihapus.', error);
        });
        return;
    }

    // Claim before execution; a reconnect or repeated child_added event will
    // not run an already claimed command a second time.
    const claim = await commandRef.transaction(current => {
        if (!current || current._processingBy) return;
        return Object.assign({}, current, {
            _processingBy: WPP_MASTER_TAB_ID,
            _processingAt: wppNow()
        });
    }, undefined, false);

    if (!claim.committed) return;

    let keepForNewMaster = false;
    try {
        const activeSnapshot = await wppMasterRef.once('value');
        const activeMaster = activeSnapshot.val() || {};
        const ownsLease = activeMaster.deviceId === remoteDeviceId &&
            activeMaster.sessionId === WPP_MASTER_TAB_ID &&
            activeMaster.status === 'online' &&
            wppIsMaster;

        if (!ownsLease) {
            // If a new Master already owns a newer session, release the claim
            // so that its command listener can process this still-valid command.
            const activeStartedAt = Number(activeMaster.startedAt || 0);
            keepForNewMaster = activeMaster.status === 'online' &&
                activeMaster.deviceId !== remoteDeviceId &&
                createdAt >= activeStartedAt;
            return;
        }

        const activeStartedAt = Number(activeMaster.startedAt || 0);
        if (!createdAt || createdAt < activeStartedAt || senderDeviceId === activeMaster.deviceId) return;

        await wppExecuteMasterAction(
            String(claim.snapshot.val()?.action || command.action || '').toUpperCase(),
            claim.snapshot.val()?.payload || command.payload || {}
        );
    } catch (error) {
        console.error('Perintah Remote gagal dieksekusi pada PC Master.', error);
        showToast('Perintah Remote Gagal', error.message || 'Tindakan tidak dapat dijalankan pada PC Master.', 'error');
    } finally {
        if (keepForNewMaster) {
            // Remove our temporary claim without deleting the command itself.
            await commandRef.transaction(current => {
                if (!current || current._processingBy !== WPP_MASTER_TAB_ID) return;
                const queued = Object.assign({}, current);
                delete queued._processingBy;
                delete queued._processingAt;
                return queued;
            }, undefined, false).catch(error => {
                console.warn('Klaim perintah tidak dapat dilepas untuk Master baru.', error);
            });
        } else {
            await commandRef.remove().catch(error => {
                console.warn('Perintah yang selesai belum dapat dihapus.', error);
            });
        }
    }
}

function wppStartMasterHeartbeat() {
    if (!wppIsMaster || !wppMasterRef || wppMasterHeartbeatTimer) return;

    let heartbeatInFlight = false;
    const masterRef = wppMasterRef;

    const heartbeat = async () => {
        if (!wppIsMaster || !masterRef || masterRef !== wppMasterRef || heartbeatInFlight) return;
        heartbeatInFlight = true;

        try {
            const timestamp = wppNow();
            const result = await masterRef.transaction(existing => {
                if (!existing ||
                    existing.deviceId !== remoteDeviceId ||
                    existing.sessionId !== WPP_MASTER_TAB_ID ||
                    existing.status !== 'online') {
                    return;
                }
                return Object.assign({}, existing, { lastSeen: timestamp });
            }, undefined, false);

            if (!result.committed) {
                // The lease was replaced or removed. Stop accepting commands
                // immediately instead of continuing as a ghost Master.
                wppIsMaster = false;
                wppStopMasterHeartbeat();
                wppDetachMasterCommandListener();
                if (localStorage.getItem(WPP_MASTER_TAB_LOCK_KEY) === WPP_MASTER_TAB_ID) {
                    localStorage.removeItem(WPP_MASTER_TAB_LOCK_KEY);
                }
                wppUpdateUi();
                return;
            }

            wppMasterRecord = result.snapshot.val() || wppMasterRecord;
        } catch (error) {
            console.warn('Heartbeat Master gagal memperbarui lastSeen.', error);
        } finally {
            heartbeatInFlight = false;
        }
    };

    // First heartbeat happens immediately; subsequent updates keep the lease fresh.
    heartbeat();
    wppMasterHeartbeatTimer = setInterval(heartbeat, WPP_HEARTBEAT_MS);
}

function wppStopMasterHeartbeat() {
    if (wppMasterHeartbeatTimer) {
        clearInterval(wppMasterHeartbeatTimer);
    }
    wppMasterHeartbeatTimer = null;
}

function wppListenToMaster() {
    if (!wppMasterRef || wppMasterCallback) return;
    wppMasterCallback = snapshot => {
        const master = snapshot.val() || null;
        wppMasterRecord = master;
        wppRemoteMasterName = master?.deviceName || '';
        const wasRemote = isWppRemoteDevice();
        const ownsLease = Boolean(wppIsMaster && master && master.deviceId === remoteDeviceId && master.sessionId === WPP_MASTER_TAB_ID && master.status === 'online');
        if (wppIsMaster && !ownsLease) {
            wppIsMaster = false;
            wppStopMasterHeartbeat();
            wppDetachMasterCommandListener();
            if (wppMasterOnDisconnectRef) { wppMasterOnDisconnectRef.onDisconnect().cancel().catch(() => {}); wppMasterOnDisconnectRef = null; }
            if (localStorage.getItem(WPP_MASTER_TAB_LOCK_KEY) === WPP_MASTER_TAB_ID) localStorage.removeItem(WPP_MASTER_TAB_LOCK_KEY);
        }
        const remoteNow = Boolean(!wppIsMaster && master && master.deviceId !== remoteDeviceId && wppMasterIsFresh(master));
        wppRemoteStatus = remoteNow ? 'connected' : 'offline';
        if (remoteNow) {
            wppAttachRemoteListeners();
            if (!wasRemote && typeof stopCameraStreamsToOutputs === 'function') stopCameraStreamsToOutputs();
        } else {
            wppDetachRemoteListeners();
            if (!wppIsMaster && !wppIsMasterOnline() && currentAppAccessMode === 'operator' && typeof initPeer === 'function') initPeer();
            if (wasRemote && wppAutoMasterEnabled() && !wppMasterStartInFlight) wppStartMasterSession({ automatic: true }).catch(error => console.warn('Auto-Master setelah Master offline gagal.', error));
        }
        wppUpdateUi();
    };
    wppMasterRef.on('value', wppMasterCallback, error => {
        console.error('Status Master gagal dibaca dari rooms/{uid}/master.', error);
        wppSetText('wpp-master-status', 'Gagal membaca status Master: ' + (error.message || 'periksa koneksi Firebase.'));
        wppUpdateUi();
    });
}

async function wppStartMasterSession(options = {}) {
    if (wppMasterStartInFlight) return false;
    if (currentAppAccessMode !== 'operator' || !firebaseActive || !currentUser) {
        if (!options.automatic) showToast('Master Belum Siap', 'Masuk ke akun gereja dan buka Mode Operator terlebih dahulu.', 'warning');
        return false;
    }
    const database = wppGetAuthenticatedDatabase();
    const roomRef = wppGetRoomRef();
    if (!database || !roomRef) {
        if (!options.automatic) showToast('Master Belum Siap', 'Autentikasi Firebase belum siap untuk mengaktifkan Master.', 'error');
        return false;
    }

    wppMasterStartInFlight = true;
    wppUpdateUi();
    const masterRef = roomRef.child('master');
    wppMasterRef = masterRef;
    const startedAt = wppNow();
    let leaseCommitted = false;
    const nextMaster = {
        deviceId: remoteDeviceId,
        deviceName: wppDeviceName(),
        status: 'online',
        startedAt,
        lastSeen: startedAt,
        sessionId: WPP_MASTER_TAB_ID
    };

    try {
        const currentSnapshot = await masterRef.once('value');
        const previous = currentSnapshot.val() || null;
        const previousFresh = wppMasterIsFresh(previous);
        let takeover = Boolean(previousFresh && previous.deviceId !== remoteDeviceId);
        if (takeover && options.automatic) {
            return false;
        }
        if (takeover && !options.automatic) {
            const accepted = await customConfirm(
                'Ambil Alih Master',
                (previous.deviceName || 'Perangkat lain') + ' masih menjadi Master. Mengambil alih akan menghentikan penerimaan perintah di perangkat tersebut. Lanjutkan?'
            );
            if (!accepted) return false;
        }

        // Register disconnect handling before publishing this device as Master.
        await masterRef.onDisconnect().update({
            status: 'offline',
            lastSeen: firebase.database.ServerValue.TIMESTAMP
        });
        wppMasterOnDisconnectRef = masterRef;

        const transaction = await masterRef.transaction(existing => {
            const fresh = wppMasterIsFresh(existing);
            const anotherDevice = existing && existing.deviceId !== remoteDeviceId;
            if (fresh && anotherDevice && !takeover) return;
            if (fresh && anotherDevice && options.automatic) return;
            return nextMaster;
        }, undefined, false);

        if (!transaction.committed) {
            if (wppMasterOnDisconnectRef) {
                await wppMasterOnDisconnectRef.onDisconnect().cancel().catch(() => {});
                wppMasterOnDisconnectRef = null;
            }
            if (!options.automatic) showToast('Master Masih Aktif', 'Ada komputer Master lain yang masih aktif. Gunakan Ambil Alih Master untuk menggantinya.', 'warning');
            return false;
        }

        leaseCommitted = true;
        wppMasterSessionId = WPP_MASTER_TAB_ID;
        wppMasterStartedAt = startedAt;
        wppMasterRecord = nextMaster;
        wppIsMaster = true;
        wppActiveQueueSignature = '';
        wppRemoteStatus = 'offline';
        localStorage.setItem(WPP_MASTER_TAB_LOCK_KEY, WPP_MASTER_TAB_ID);
        wppStartMasterHeartbeat();
        wppAttachMasterCommandListener();
        wppDetachRemoteListeners();
        wppUpdateUi();

        // The device taking over may previously have been a Co-Operator and
        // therefore never loaded PeerJS. Re-initialize it on the new Master PC
        // so its local camera can still stream to Jemaat, Stage and OBS outputs.
        if (typeof initPeer === 'function') {
            try { await initPeer(); }
            catch (peerError) { console.warn('PeerJS Master belum siap; presentasi tetap dapat berjalan tanpa kamera WebRTC.', peerError); }
        }

        // Catalog and overlay/live-state publishing are best-effort side effects.
        // A transient overlay error must never roll back a successfully acquired Master lease.
        try {
            await wppPublishMasterCatalog();
        } catch (catalogError) {
            console.warn('Master aktif, tetapi katalog belum berhasil disinkronkan.', catalogError);
        }

        try {
            wppPublishActiveQueue();
            await wppActiveQueueWriteQueue;
        } catch (queueError) {
            console.warn('Master aktif, tetapi antrean slide belum berhasil disinkronkan.', queueError);
        }

        try {
            if (typeof safeBroadcastState === 'function') {
                safeBroadcastState('aktivasi Master');
            } else if (typeof broadcastState === 'function') {
                broadcastState();
            }
        } catch (broadcastError) {
            // Live-state delivery is best-effort; do not roll back an acquired Master lease.
            console.warn('Master aktif, tetapi sinkronisasi live state/overlay gagal.', broadcastError);
        }
        if (!options.automatic) showToast('Master Aktif', 'PC ini sekarang menjadi pusat kendali. Perangkat dengan akun yang sama langsung dapat terhubung.', 'success');
        return true;
    } catch (error) {
        // If an error occurs after the transaction committed, explicitly release
        // our lease. Never leave a live RTDB Master record while local state says
        // this device is BELUM AKTIF.
        let leaseRolledBack = !leaseCommitted;
        if (leaseCommitted && masterRef) {
            try {
                const rollback = await masterRef.transaction(existing => {
                    if (!existing ||
                        existing.deviceId !== remoteDeviceId ||
                        existing.sessionId !== WPP_MASTER_TAB_ID) {
                        return;
                    }
                    return Object.assign({}, existing, {
                        status: 'offline',
                        lastSeen: wppNow()
                    });
                }, undefined, false);
                leaseRolledBack = Boolean(rollback.committed);
                if (leaseRolledBack) wppMasterRecord = rollback.snapshot.val() || wppMasterRecord;
            } catch (rollbackError) {
                console.error('Rollback lease Master gagal; lease akan kedaluwarsa melalui heartbeat/onDisconnect.', rollbackError);
            }
        }

        // Refresh the visible lease after rollback. If Firebase could not
        // confirm the rollback, mark only this local session offline so the UI
        // never reports "Master aktif di perangkat ini" while wppIsMaster=false.
        if (leaseCommitted) {
            try {
                const latestSnapshot = await masterRef.once('value');
                wppMasterRecord = latestSnapshot.val() || null;
            } catch (refreshError) {
                console.warn('Status Master terbaru belum dapat dibaca setelah rollback.', refreshError);
            }
        }
        if (wppMasterRecord?.deviceId === remoteDeviceId &&
            wppMasterRecord?.sessionId === WPP_MASTER_TAB_ID) {
            wppMasterRecord = Object.assign({}, wppMasterRecord, { status: 'offline' });
        }

        wppIsMaster = false;
        wppStopMasterHeartbeat();
        wppDetachMasterCommandListener();
        wppDetachRemoteListeners();
        wppMasterStartedAt = 0;
        wppMasterSessionId = '';
        if (localStorage.getItem(WPP_MASTER_TAB_LOCK_KEY) === WPP_MASTER_TAB_ID) {
            localStorage.removeItem(WPP_MASTER_TAB_LOCK_KEY);
        }

        const otherMasterStillOnline = wppMasterIsFresh(wppMasterRecord) &&
            wppMasterRecord?.deviceId !== remoteDeviceId;
        wppRemoteStatus = otherMasterStillOnline ? 'connected' : 'offline';
        if (otherMasterStillOnline) wppAttachRemoteListeners();

        if (wppMasterOnDisconnectRef && leaseRolledBack) {
            await wppMasterOnDisconnectRef.onDisconnect().cancel().catch(() => {});
            wppMasterOnDisconnectRef = null;
        }
        // Keep onDisconnect registered if rollback failed, as a second safety net.
        console.error('Master tidak dapat diaktifkan.', error);
        if (!options.automatic) showToast('Gagal Mengaktifkan Master', error.message || 'Sesi Master tidak dapat disimpan ke Firebase.', 'error');
        return false;
    } finally {
        wppMasterStartInFlight = false;
        wppUpdateUi();
    }
}

async function wppStopMasterSession() {
    if (!wppIsMaster || !wppMasterRef || wppMasterStopInFlight) return false;
    wppMasterStopInFlight = true;
    wppIsMaster = false;
    wppStopMasterHeartbeat();
    wppDetachMasterCommandListener();
    wppUpdateUi();

    try {
        const result = await wppMasterRef.transaction(existing => {
            if (!existing || existing.deviceId !== remoteDeviceId || existing.sessionId !== WPP_MASTER_TAB_ID) return;
            return Object.assign({}, existing, {
                status: 'offline',
                lastSeen: wppNow()
            });
        }, undefined, false);
        if (wppMasterOnDisconnectRef) {
            await wppMasterOnDisconnectRef.onDisconnect().cancel().catch(() => {});
            wppMasterOnDisconnectRef = null;
        }
        if (localStorage.getItem(WPP_MASTER_TAB_LOCK_KEY) === WPP_MASTER_TAB_ID) {
            localStorage.removeItem(WPP_MASTER_TAB_LOCK_KEY);
        }
        showToast(result.committed ? 'Master Nonaktif' : 'Master Lokal Nonaktif', result.committed
            ? 'PC ini berhenti menerima perintah Remote.'
            : 'PC ini berhenti menerima perintah; status cloud sudah berubah atau berpindah.', 'success');
        return Boolean(result.committed);
    } catch (error) {
        console.error('Master tidak dapat dinonaktifkan di Firebase.', error);
        showToast('Master Dihentikan Lokal', 'Koneksi Firebase belum mengonfirmasi status offline. Master akan kedaluwarsa setelah heartbeat berhenti.', 'warning');
        return false;
    } finally {
        wppMasterStopInFlight = false;
        wppUpdateUi();
    }
}

async function wppToggleMasterSession() {
    if (wppIsMaster) return wppStopMasterSession();
    return wppStartMasterSession();
}

function wppActionPermission(action) {
    return String(action || '').toUpperCase();
}

function wppCanRemotePerform(action) {
    if (!isWppRemoteDevice()) {
        if (!wppIsMaster && wppIsMasterOnline() && wppMasterRecord?.deviceId !== remoteDeviceId) {
            showToast('Remote Belum Siap', 'Perangkat sedang menyambungkan diri ke PC Master. Coba kembali sesaat lagi.', 'warning');
        }
        return false;
    }
    return true;
}

function wppSanitizePayload(value, depth = 0) {
    if (depth > 10) throw new Error('Payload Remote terlalu dalam.');
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') return value.slice(0, 12000);
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (Array.isArray(value)) return value.slice(0, 300).map(item => wppSanitizePayload(item, depth + 1));
    if (typeof value === 'object') {
        const out = {};
        Object.keys(value).slice(0, 80).forEach(key => {
            if (['.', '#', '$', '[', ']', '/'].some(character => key.includes(character))) return;
            const item = value[key];
            if (typeof item === 'function' || item === undefined) return;
            out[key] = wppSanitizePayload(item, depth + 1);
        });
        return out;
    }
    return null;
}

async function sendWppRemoteCommand(action, payload = {}) {
    const commandAction = String(action || '').toUpperCase();
    const safePayload = wppSanitizePayload(payload && typeof payload === 'object' ? payload : {});

    if (!isWppRemoteDevice()) {
        // The same controls remain useful on the physical Master PC or offline/local mode.
        if (wppIsMaster || !wppIsMasterOnline()) return wppExecuteMasterAction(commandAction, safePayload);
        return false;
    }

    if (!wppRoomRef || !wppIsMasterOnline()) {
        showToast('Master Offline', 'Koneksi ke PC Master terputus. Perangkat ini kembali dapat dipakai secara lokal.', 'warning');
        return false;
    }

    try {
        const ref = wppRoomRef.child('remote_commands').push();
        await ref.set({
            action: commandAction,
            payload: safePayload,
            senderDeviceId: remoteDeviceId,
            createdAt: firebase.database.ServerValue.TIMESTAMP
        });
        return true;
    } catch (error) {
        console.error('Perintah gagal dikirim ke PC Master.', error);
        showToast('Remote Error', 'Perintah gagal dikirim: ' + (error.message || 'kesalahan Firebase.'), 'error');
        return false;
    }
}

function wppQueueRemoteSetting(action, payload) {
    if (wppRemoteSettingTimer) clearTimeout(wppRemoteSettingTimer);
    wppRemoteSettingTimer = setTimeout(() => sendWppRemoteCommand(action, payload), 280);
}
let wppRemoteSettingTimer = null;

function wppRemoteSelectBackground(id) {
    return sendWppRemoteCommand('SELECT_BACKGROUND', { backgroundId: String(id || '') });
}

function wppSendBackgroundSelection(type, value) {
    if (!isWppRemoteDevice()) return false;
    const match = (wppCatalogCache.backgrounds || []).find(item =>
        item.type === type && (item.value === value || item.id === value)
    );
    if (match) return wppRemoteSelectBackground(match.id);
    if (['color', 'gradient'].includes(type) && typeof value === 'string' && value.length <= 180) {
        return sendWppRemoteCommand('SELECT_BACKGROUND', { type, value });
    }
    showToast('Background Tidak Tersedia', 'Pilih background dari katalog PC Master. File lokal perangkat Remote tidak dikirim ke komputer Master.', 'warning');
    return false;
}

async function wppExecuteMasterAction(action, payload = {}) {
    switch (String(action || '').toUpperCase()) {
        case 'NEXT_SLIDE': return navigateSlide('down');
        case 'PREV_SLIDE': return navigateSlide('up');
        case 'SELECT_SLIDE': {
            const index = Number(payload.index);
            if (!Number.isInteger(index) || index < 0 || index >= activeSlides.length) throw new Error('Indeks slide tidak tersedia pada PC Master.');
            return selectSlide(index);
        }
        case 'GOTO_SLIDE': {
            const index = Number(payload.index);
            if (!payload.queueId || payload.queueId !== wppActiveQueueId) throw new Error('Antrean Master berubah. Pilih slide dari daftar terbaru.');
            const slideCount = currentMode === 'sermon' ? sermonSlidesArray.length : activeSlides.length;
            if (!Number.isInteger(index) || index < 0 || index >= slideCount) throw new Error('Indeks slide tidak tersedia pada antrean Master.');
            return currentMode === 'sermon' ? selectSermonSlide(index) : selectSlide(index);
        }
        case 'LOAD_QUEUE': {
            const sourceType = String(payload.sourceType || '');
            const allowedTypes = ['song', 'bible', 'sermon', 'announcement', 'playlist'];
            const slides = Array.isArray(payload.slides) ? wppSanitizePayload(payload.slides) : [];
            if (!allowedTypes.includes(sourceType) || !slides.length || slides.length > 300) {
                throw new Error('Antrean slide Remote tidak valid.');
            }
            const initialIndex = Number(payload.initialIndex);
            if (!Number.isInteger(initialIndex) || initialIndex < 0 || initialIndex >= slides.length) {
                throw new Error('Slide awal pada antrean Remote tidak valid.');
            }
            if (sourceType === 'sermon') {
                if (!sermonSlidesArray.length || slides.length !== Math.min(sermonSlidesArray.length, 300)) {
                    throw new Error('Antrean khotbah tidak sesuai dengan slide yang tersedia di PC Master.');
                }
            }
            wppActiveQueueSourceType = sourceType;
            wppNextActiveQueueId = String(payload.queueId || '').slice(0, 100);
            wppActiveQueueSignature = '';
            currentMode = sourceType === 'announcement' ? 'warta' : (sourceType === 'playlist' ? 'song' : sourceType);
            if (sourceType === 'sermon') {
                activeSlideIndex = initialIndex;
                currentSermonIndex = initialIndex;
                const title = document.getElementById('active-content-title');
                const subtitle = document.getElementById('active-content-subtitle');
                if (title) title.textContent = String(payload.title || 'Khotbah PC Master');
                if (subtitle) subtitle.textContent = String(payload.subtitle || 'Slide khotbah PC Master.');
                return selectSermonSlide(initialIndex);
            }
            activeSlides = slides.map((slide, index) => ({
                header: String(slide?.label || `Slide ${index + 1}`),
                text: String(slide?.text || ''),
                reference: String(slide?.reference || ''),
                displayReference: String(slide?.reference || ''),
                ...(slide?.wartaPage && typeof slide.wartaPage === 'object' ? { wartaPage: slide.wartaPage } : {})
            }));
            activeSongTitle = sourceType === 'song' || sourceType === 'playlist' ? String(payload.title || '') : '';
            activeSlideIndex = initialIndex;
            actionStates.clear = false;
            updateActionButtonsUI();
            const title = document.getElementById('active-content-title');
            const subtitle = document.getElementById('active-content-subtitle');
            if (title) title.textContent = String(payload.title || 'Antrean Remote');
            if (subtitle) subtitle.textContent = String(payload.subtitle || 'Antrean dipilih dari perangkat Co-Operator.');
            renderQueue();
            return selectSlide(initialIndex);
        }
        case 'SELECT_SERMON_SLIDE': {
            const index = Number(payload.index);
            if (!Number.isInteger(index) || index < 0 || index >= sermonSlidesArray.length) throw new Error('Slide khotbah tidak tersedia pada PC Master.');
            return selectSermonSlide(index);
        }
        case 'SYNC_WARTA_QUEUE': {
            if (!Array.isArray(payload.slides) || !payload.slides.length || payload.slides.length > 200) throw new Error('Antrean Warta tidak valid.');
            activeSlides = payload.slides.map(item => ({
                header: String(item?.header || '').slice(0, 500),
                text: String(item?.text || '').slice(0, 6000),
                wartaPage: item?.wartaPage || null
            }));
            currentMode = 'warta';
            activeSlideIndex = Math.max(0, Math.min(activeSlides.length - 1, Number(payload.startIndex) || 0));
            actionStates.clear = false;
            updateActionButtonsUI();
            renderQueue();
            const subtitle = document.getElementById('active-content-subtitle');
            if (subtitle) subtitle.textContent = 'Warta Jemaat disinkronkan dari Co-Operator melalui GKIN HUB.';
            return selectSlide(activeSlideIndex);
        }
        case 'SERMON_DISPLAY_CLEAR': return toggleSermonDisplayClear();
        case 'SELECT_SONG':
            if (typeof payload.title !== 'string' || !Object.prototype.hasOwnProperty.call(songBank, payload.title)) {
                throw new Error('Lagu tidak tersedia pada Bank Lagu PC Master.');
            }
            return loadSongToQueue(payload.title);
        case 'OPEN_SONGS': return switchTab('lagu');
        case 'TOGGLE_ACTION':
            if (!['clear', 'black', 'logo'].includes(payload.target)) throw new Error('Aksi tampilan tidak valid.');
            return toggleAction(payload.target);
        case 'CAMERA_ON': {
            let permissionState = 'unknown';
            try { if (navigator.permissions?.query) permissionState = (await navigator.permissions.query({ name: 'camera' })).state; } catch (_) {}
            if (permissionState === 'denied') {
                showToast('Izin Kamera Master Ditolak', 'Izinkan kamera WebPresenter Pro melalui pengaturan situs pada PC Master.', 'warning');
                return false;
            }
            const started = await turnOnCamera();
            if (!started) showToast('Kamera Master Belum Aktif', 'Periksa izin kamera dan perangkat kamera pada PC Master.', 'warning');
            return started;
        }
        case 'CAMERA_OFF': return turnOffCamera();
        case 'CAMERA_TOGGLE': return toggleLiveCamera();
        case 'SELECT_BACKGROUND': {
            if (payload.backgroundId) {
                if (payload.backgroundId === 'current' && configBg?.value) return applyBg(configBg.type, configBg.value);
                const item = (mediaGalleryArray || []).find(entry => 'library:' + entry.id === payload.backgroundId);
                if (!item) throw new Error('Background tidak ditemukan di galeri PC Master.');
                return applyBg(item.type, item.data);
            }
            if (['color', 'gradient'].includes(payload.type) && typeof payload.value === 'string' && payload.value.length <= 180) {
                return applyBg(payload.type, payload.value);
            }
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
            if (!Array.isArray(bibleTranslations) || !bibleTranslations.some(item => item.id === payload.translationId)) {
                throw new Error('Terjemahan Alkitab tidak ditemukan pada akun Master.');
            }
            return changeBibleTranslation(payload.translationId);
        case 'SHOW_BIBLE_VERSE':
            if (typeof payload.kitab !== 'string' || !payload.kitab || !Number.isFinite(Number(payload.pasal))) {
                throw new Error('Referensi ayat tidak valid.');
            }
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
                broadcastState();
                return;
            }
            throw new Error('Pengaturan Motion tidak valid.');
        }
        default: throw new Error('Perintah Remote tidak dikenal: ' + action);
    }
}

async function wppPublishMasterCatalog() {
    if (!wppIsMaster || !wppRoomRef) return;
    const backgrounds = (mediaGalleryArray || []).map(item => ({
        id: 'library:' + item.id,
        name: item.name || 'Background',
        type: item.type === 'video' ? 'video' : 'image'
    }));
    if (configBg && ['image', 'video'].includes(configBg.type) && configBg.value &&
        !backgrounds.some(item => item.id === 'current')) {
        backgrounds.unshift({ id: 'current', name: 'Background Aktif di PC Master', type: configBg.type });
    }
    let cameras = [{ id: 'default', name: 'Kamera PC Master' }];
    try {
        if (navigator.mediaDevices?.enumerateDevices) {
            const found = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'videoinput');
            if (found.length) cameras = found.map((device, index) => ({
                id: 'camera:' + (index + 1),
                name: device.label || ('Kamera Master ' + (index + 1))
            }));
        }
    } catch (_) {}
    const sermonSlides = (sermonSlidesArray || []).slice(0, 300).map((item, index) => ({
        id: 'sermon:' + index,
        index,
        name: item.name || ('Slide ' + (index + 1))
    }));
    const motion = typeof WORSHIP_MOTION_PRESETS !== 'undefined'
        ? Object.keys(WORSHIP_MOTION_PRESETS).map(id => ({ id, name: id }))
        : [];
    wppCatalogCache = {
        backgrounds,
        videos: backgrounds.filter(item => item.type === 'video'),
        cameras,
        sermonSlides,
        motion
    };
    await wppRoomRef.child('master_catalog').set(wppCatalogCache)
        .catch(error => console.warn('Katalog Master gagal diperbarui.', error));
}

function wppPublishLiveState(payload = {}) {
    if (wppIsMaster && payload && typeof payload === 'object') {
        wppLiveStateCache = Object.assign({}, payload, {
            cameraOn: payload.cameraLive === true || payload.cameraOn === true
        });
    }
}

function publishWppLiveState(payload) {
    wppPublishLiveState(payload || {});
}

function publishWppMasterCatalog() {
    if (wppIsMaster) wppPublishMasterCatalog();
}

function wppPublishMasterCatalogCompat() {
    return wppPublishMasterCatalog();
}

function wppUpdateRemoteMediaGallery(container) {
    const target = container || document.getElementById('media-gallery-container');
    if (!target || !isWppRemoteDevice()) return false;
    target.replaceChildren();
    const items = wppCatalogCache.backgrounds || [];
    if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'text-center py-4 text-gray-500 italic text-[11px] border border-dashed border-gray-800 rounded-lg p-3';
        empty.textContent = 'Katalog media PC Master belum tersedia.';
        target.appendChild(empty);
        return true;
    }
    const grid = document.createElement('div');
    grid.className = 'grid grid-cols-2 gap-2';
    items.forEach(item => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'bg-gray-800 p-2 rounded-lg border border-gray-700 hover:border-purple-500 transition text-left';
        const name = document.createElement('span');
        name.className = 'block text-[10px] text-gray-200 truncate';
        name.textContent = item.name || 'Background';
        const type = document.createElement('span');
        type.className = 'block text-[9px] text-gray-500 mt-1';
        type.textContent = item.type === 'video' ? 'Video · PC Master' : 'Gambar · PC Master';
        button.append(name, type);
        button.addEventListener('click', () => item.type === 'video'
            ? sendWppRemoteCommand('SWITCH_VIDEO_SOURCE', { videoId: item.id })
            : wppRemoteSelectBackground(item.id));
        grid.appendChild(button);
    });
    target.appendChild(grid);
    return true;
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
        empty.textContent = 'Belum ada slide khotbah pada PC Master.';
        target.appendChild(empty);
        return true;
    }
    items.forEach(item => {
        const button = document.createElement('button');
        button.type = 'button';
        const active = wppLiveStateCache?.currentMode === 'sermon' &&
            Number(wppLiveStateCache.currentSlideIndex) === Number(item.index);
        button.className = 'w-full rounded-lg border ' +
            (active ? 'border-blue-500 bg-blue-950/30' : 'border-gray-800 bg-gray-800/40 hover:border-blue-500') +
            ' p-3 text-left flex items-center gap-3 transition';
        const label = document.createElement('span');
        label.className = 'text-[10px] font-mono text-gray-500';
        label.textContent = String(Number(item.index) + 1).padStart(2, '0');
        const name = document.createElement('span');
        name.className = 'text-[11px] text-gray-200 truncate';
        name.textContent = item.name || ('Slide ' + (Number(item.index) + 1));
        button.append(label, name);
        button.addEventListener('click', () => wppLoadRemoteQueue(
            'sermon',
            'Khotbah PPT PC Master',
            'Slide khotbah JPEG pada PC Master.',
            items.slice(0, 300).map(slide => ({
                header: String(slide.name || `Slide ${Number(slide.index) + 1}`),
                text: String(slide.name || '')
            })),
            Number(item.index)
        ));
        target.appendChild(button);
    });
    return true;
}

function startWppMultiDeviceEngine(role = 'operator') {
    if (wppEngineStarted && wppRoomRef) return;
    if (!firebaseActive || !currentUser || !getWppEngineReady()) {
        wppUpdateUi();
        return;
    }
    wppMultiDeviceRole = role || 'operator';
    const room = wppGetRoomRef();
    if (!room) return;
    wppEngineStarted = true;
    wppRoomRef = room;
    wppMasterRef = room.child('master');
    wppServerOffsetRef = firebase.database().ref('.info/serverTimeOffset');
    wppServerOffsetCallback = snapshot => {
        wppServerTimeOffset = Number(snapshot.val() || 0);
    };
    wppServerOffsetRef.on('value', wppServerOffsetCallback);
    wppListenToMaster();
    wppStartMasterWatchTimer();
    wppUpdateUi();
}

function getWppEngineReady() {
    const database = wppGetAuthenticatedDatabase();
    return Boolean(database && currentUser?.uid);
}

function stopWppMultiDeviceEngine(options = {}) {
    if (wppMasterWatchTimer) clearInterval(wppMasterWatchTimer);
    wppMasterWatchTimer = null;
    if (wppServerOffsetRef && wppServerOffsetCallback) {
        wppServerOffsetRef.off('value', wppServerOffsetCallback);
    }
    wppServerOffsetRef = null;
    wppServerOffsetCallback = null;
    if (wppMasterCallback && wppMasterRef) wppMasterRef.off('value', wppMasterCallback);
    wppDetachRemoteListeners();
    wppDetachMasterCommandListener();
    wppStopMasterHeartbeat();
    if (wppMasterOnDisconnectRef && !options.preserveOnDisconnect) {
        wppMasterOnDisconnectRef.onDisconnect().cancel().catch(() => {});
        wppMasterOnDisconnectRef = null;
    }
    wppRoomRef = null;
    wppMasterRef = null;
    wppMasterCallback = null;
    wppMasterRecord = null;
    wppMasterSessionId = '';
    wppMasterStartedAt = 0;
    wppCommandRef = null;
    wppEngineStarted = false;
    wppIsMaster = false;
    wppRemoteStatus = 'offline';
    wppLiveStateCache = null;
    wppActiveQueueCache = null;
    wppActiveQueueId = '';
    wppActiveQueueSignature = '';
    wppNextActiveQueueId = '';
    wppActiveQueueSourceType = '';
    wppCatalogCache = { backgrounds: [], videos: [], cameras: [], sermonSlides: [], motion: [] };
    wppUpdateUi();
}

function wppStartMasterWatchTimer() {
    if (wppMasterWatchTimer) return;
    wppMasterWatchTimer = setInterval(() => {
        if (wppRemoteStatus !== 'connected' || wppIsMaster || wppIsMasterOnline()) return;
        wppRemoteStatus = 'offline';
        wppDetachRemoteListeners();
        if (!wppIsMaster && currentAppAccessMode === 'operator' && typeof initPeer === 'function') initPeer();
        wppUpdateUi();
        if (wppAutoMasterEnabled() && currentAppAccessMode === 'operator' && !wppMasterStartInFlight) {
            wppStartMasterSession({ automatic: true }).catch(error => console.warn('Auto-Master setelah koneksi Master kedaluwarsa gagal.', error));
        }
    }, 10000);
}

function wppStartSessionListener() {
    if (wppMasterRef && !wppMasterCallback) wppListenToMaster();
}

function wppIsMasterOnlineForRoom(master) {
    return wppMasterIsFresh(master);
}

async function wppHandleAuthenticatedLogin() {
    if (!currentUser || !firebaseActive || isOutputView()) {
        if (!isOutputView()) showAppModeSelection();
        return;
    }
    let master = null;
    try {
        const room = wppGetRoomRef();
        const snapshot = room ? await room.child('master').once('value') : null;
        master = snapshot ? snapshot.val() : null;
    } catch (error) {
        console.warn('Status Master belum dapat diperiksa saat login.', error);
    }

    const masterOnline = wppMasterIsFresh(master);
    const autoMaster = wppAutoMasterEnabled();
    if ((masterOnline && master?.deviceId !== remoteDeviceId) || autoMaster) {
        enterAppMode('operator');
        if (autoMaster && (!masterOnline || master?.deviceId === remoteDeviceId)) {
            await wppStartMasterSession({ automatic: true });
        }
        return;
    }
    showAppModeSelection();
}

function wppHandleRoomCompatibility(action, options = {}) {
    if (action === 'nav') {
        return sendWppRemoteCommand(options.direction === 'up' ? 'PREV_SLIDE' : 'NEXT_SLIDE', {});
    }
    if (action === 'toggle') return sendWppRemoteCommand('TOGGLE_ACTION', { target: options.target });
    if (action === 'camera') {
        const cameraOn = Boolean(wppLiveStateCache?.cameraOn || wppLiveStateCache?.cameraLive);
        return sendWppRemoteCommand(cameraOn ? 'CAMERA_OFF' : 'CAMERA_ON', {});
    }
    return sendWppRemoteCommand(action, options);
}

// Compatibility for code paths retained from the former link-based Remote mode.
function wppCopyRemoteLink() {
    showToast('Remote Tanpa Link', 'Gunakan URL utama WebPresenter Pro dan login dengan akun gereja yang sama.', 'info');
}
