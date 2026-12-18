/* WebPresenter Pro — output windows, presentation rendering, monitor selection, OBS, and remote control. */

/*
 * PeerJS is only needed for legacy direct camera streams between the Operator
 * and output windows. Load it on demand so login, WL, and Remote Operator
 * startup do not download this dependency.
 */
let wppPeerJsLoadPromise = null;

function ensurePeerJsLoaded() {
    if (typeof window.Peer === 'function') return Promise.resolve(window.Peer);
    if (wppPeerJsLoadPromise) return wppPeerJsLoadPromise;

    wppPeerJsLoadPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
        script.async = true;
        script.dataset.wppPeerjsLoader = 'true';
        script.onload = () => {
            if (typeof window.Peer === 'function') {
                resolve(window.Peer);
                return;
            }
            wppPeerJsLoadPromise = null;
            script.remove();
            reject(new Error('Library PeerJS berhasil diunduh tetapi tidak menyediakan API Peer.'));
        };
        script.onerror = () => {
            wppPeerJsLoadPromise = null;
            script.remove();
            reject(new Error('Library PeerJS tidak dapat dimuat. Periksa koneksi internet.'));
        };
        document.head.appendChild(script);
    });

    return wppPeerJsLoadPromise;
}

function queueSettingsCloudUpdate(patch) {
    Object.assign(pendingSettingsPatch, patch);
    clearTimeout(settingsSaveTimer);
    settingsSaveTimer = setTimeout(async () => {
        if (!firebaseActive || !currentUser || Object.keys(pendingSettingsPatch).length === 0) return;
        const update = pendingSettingsPatch;
        pendingSettingsPatch = {};
        try {
            await getPresenterSettingsRef().set({
                ...update,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                updatedBy: currentUser.uid
            }, { merge: true });
        } catch (error) {
            console.error('Gagal menyimpan pengaturan presenter ke Firestore.', error);
            showToast('Firestore Error', `Pengaturan presenter gagal disimpan: ${error.message}`, 'error');
        }
    }, 350);
}

function getAuthenticatedOutputDatabase(expectedUid = currentUser?.uid) {
    if (!firebaseActive || !expectedUid || typeof firebase === 'undefined' || typeof firebase.app !== 'function') return null;

    try {
        // Auth and Realtime Database must come from the same default Compat app.
        const app = firebase.app();
        if (app.name !== '[DEFAULT]' || app.options?.projectId !== firebaseConfig.projectId) return null;
        const auth = app.auth();
        const database = app.database();
        const authenticatedUser = auth.currentUser;

        // currentUser is assigned only after onAuthStateChanged/profile validation.
        // Re-check live Auth after debounce timers to prevent stale-account writes.
        if (!authenticatedUser || authenticatedUser.uid !== expectedUid || currentUser?.uid !== expectedUid) return null;
        return { uid: expectedUid, database };
    } catch (error) {
        console.warn('Konteks Auth/Realtime Database belum siap untuk output.', error);
        return null;
    }
}

function listenToCloudLiveState() {
    const context = getAuthenticatedOutputDatabase();
    if (!context) {
        console.info('Live state listener dilewati: sesi Firebase Auth belum siap atau UID tidak cocok.');
        return;
    }

    if (liveStateRef) liveStateRef.off();
    liveStateRef = context.database.ref(`rooms/${context.uid}/live_state`);
    liveStateRef.on('value', snapshot => {
        const data = snapshot.val();
        if (data && isOutputView()) {
            const viewMode = new URLSearchParams(window.location.search).get('view');
            processIncomingStateDirect(viewMode, data);
        }
    }, error => {
        console.error('Live state cloud gagal dibaca.', error);
    });
}

function isCloudSafeMediaValue(value) {
    return typeof value === 'string' && !value.startsWith('data:') && !value.startsWith('blob:');
}

function queueCloudLiveState(payload) {
    const initialContext = getAuthenticatedOutputDatabase();
    if (!initialContext) return;

    const ownerUid = initialContext.uid;
    const overlayToken = OBS_OVERLAY_TOKEN_REGEX.test(obsOverlayToken) ? obsOverlayToken : '';
    pendingCloudLiveState = {
        ...payload,
        // Camera metadata is safe to sync; the media stream travels over WebRTC.
        bg: payload.bg && (payload.bg.type === 'camera' || isCloudSafeMediaValue(payload.bg.value))
            ? payload.bg
            : { type: 'color', value: '#030712', localOnlyMedia: true },
        sermonImage: isCloudSafeMediaValue(payload.sermonImage) ? payload.sermonImage : '',
        localMediaPendingStorageMigration: Boolean(
            (payload.sermonImage && !isCloudSafeMediaValue(payload.sermonImage)) ||
            (payload.bg && payload.bg.value && !isCloudSafeMediaValue(payload.bg.value))
        )
    };

    clearTimeout(liveStateWriteTimer);
    liveStateWriteTimer = setTimeout(async () => {
        const state = pendingCloudLiveState;
        pendingCloudLiveState = null;

        // Re-check the authenticated UID after the debounce timer.
        const context = getAuthenticatedOutputDatabase(ownerUid);
        if (!state || !context) return;

        const writes = [];
        const roomRef = context.database.ref(`rooms/${ownerUid}/live_state`);
        writes.push(
            roomRef.set(state).catch(error => {
                console.error('Live state room gagal dikirim.', { uid: ownerUid, path: roomRef.toString(), error });
                throw error;
            })
        );

        if (overlayToken && overlayToken === obsOverlayToken) {
            const overlayRef = context.database.ref(`public_overlays/${overlayToken}`);
            writes.push(
                overlayRef.transaction(current => {
                    const storedOwnerUid = current?.ownerUid || '';
                    if (storedOwnerUid && storedOwnerUid !== ownerUid) return;

                    const storedSentAt = Number(current?.state?.sentAt || 0);
                    const nextSentAt = Number(state.sentAt || 0);
                    if (!Number.isFinite(nextSentAt) || nextSentAt <= 0 || storedSentAt >= nextSentAt) return;

                    // current === null is the first-publish case: claim the token and
                    // write its initial state atomically in this transaction.
                    return { ownerUid, updatedAt: Date.now(), state };
                }, undefined, false).then(result => {
                    if (!result.committed) {
                        const existingOwnerUid = result.snapshot?.child('ownerUid').val();
                        if (existingOwnerUid && existingOwnerUid !== ownerUid) {
                            throw new Error('Token OBS sudah dimiliki akun Firebase lain.');
                        }
                    }
                    return result;
                }).catch(error => {
                    console.error('Overlay OBS publik gagal dikirim.', { uid: ownerUid, path: overlayRef.toString(), error });
                    throw error;
                })
            );
        }

        const results = await Promise.allSettled(writes);
        if (results.every(result => result.status === 'rejected')) {
            console.error('Semua kanal live state gagal dikirim.', results.map(result => result.reason));
        }
    }, 80);
}

function startCameraStreamForOutputPeer(peerId) {
    if (!peer || !peerId || !cameraStream || !isCameraLive) return;
    const existing = cameraMediaConnections[peerId];
    if (existing) {
        try { existing.close(); } catch (error) {}
        delete cameraMediaConnections[peerId];
    }

    try {
        const call = peer.call(peerId, cameraStream, {
            metadata: { type: 'webpresenter-camera', source: 'operator-master' }
        });
        if (!call) return;
        cameraMediaConnections[peerId] = call;
        call.on('close', () => {
            if (cameraMediaConnections[peerId] === call) delete cameraMediaConnections[peerId];
        });
        call.on('error', error => console.error('Pengiriman kamera ke layar output gagal.', error));
    } catch (error) {
        console.error('Koneksi video output gagal dibuat.', error);
    }
}

function broadcastCameraStreamToOutputs() {
    if (!peer || !cameraStream || !isCameraLive) return;
    Object.keys(registeredOutputPeers).forEach(peerId => startCameraStreamForOutputPeer(peerId));
}

function stopCameraStreamsToOutputs() {
    Object.keys(cameraMediaConnections).forEach(peerId => {
        const call = cameraMediaConnections[peerId];
        if (call) {
            try { call.close(); } catch (error) {}
        }
        delete cameraMediaConnections[peerId];
    });
}

function refreshOutputCameraBackground() {
    if (!outputCurrentBackground || outputCurrentBackground.type !== 'camera') return;
    if (outputViewMode === 'obs') {
        applyObsOverlayBackground(outputCurrentBackground);
        return;
    }

    let element = null;
    if (outputViewMode === 'jemaat') element = document.getElementById('jemaat-wrapper');
    else if (outputViewMode === 'stage') element = document.getElementById('stage-view');
    if (element) applyLiveBackgroundStyles(element, outputCurrentBackground);
}

function connectOutputCameraDataConnection() {
    if (!outputMediaPeer || !outputMediaPeer.open || !outputMasterPeerId) return;
    // Jangan menutup koneksi yang masih dalam proses membuka (open=false).
    if (outputMediaDataConnection &&
        outputMediaDataConnection.peer === outputMasterPeerId) return;

    if (outputMediaDataConnection) {
        try { outputMediaDataConnection.close(); } catch (error) {}
        outputMediaDataConnection = null;
    }

    outputMediaDataConnection = outputMediaPeer.connect(outputMasterPeerId, { reliable: true });
    outputMediaDataConnection.on('open', () => {
        outputMediaDataConnection.send({ type: 'register-output', mode: outputViewMode });
    });
    outputMediaDataConnection.on('error', error => {
        console.error('Pendaftaran output ke komputer Operator gagal.', error);
    });
}

async function connectOutputCameraPeer(mode, masterPeerId) {
    if (!['jemaat', 'stage', 'obs'].includes(mode)) return;
    const resolvedMasterId = masterPeerId ||
        (window.opener && window.opener.webPresenterPeerId) || '';
    if (!resolvedMasterId) return;

    try {
        await ensurePeerJsLoaded();
    } catch (error) {
        console.warn('Fitur kamera langsung pada layar output tidak tersedia.', error);
        return;
    }
    if (typeof window.Peer !== 'function') return;

    outputViewMode = mode;
    if (outputMasterPeerId !== resolvedMasterId) {
        outputMasterPeerId = resolvedMasterId;
        if (outputMediaDataConnection) {
            try { outputMediaDataConnection.close(); } catch (error) {}
            outputMediaDataConnection = null;
        }
    }

    if (!outputMediaPeer) {
        outputMediaPeer = new window.Peer();
        outputMediaPeer.on('open', () => connectOutputCameraDataConnection());
        outputMediaPeer.on('call', incomingCall => {
            if (outputMediaCall && outputMediaCall !== incomingCall) {
                try { outputMediaCall.close(); } catch (error) {}
            }
            outputMediaCall = incomingCall;
            incomingCall.answer();
            incomingCall.on('stream', stream => {
                cameraStream = stream;
                refreshOutputCameraBackground();
            });
            incomingCall.on('close', () => {
                if (outputMediaCall === incomingCall) outputMediaCall = null;
                cameraStream = null;
                refreshOutputCameraBackground();
            });
            incomingCall.on('error', error => console.error('Penerimaan stream kamera dari master gagal.', error));
        });
        outputMediaPeer.on('error', error => {
            console.warn('Koneksi video langsung output belum tersedia.', error);
        });
    }

    connectOutputCameraDataConnection();
}

function stopReceivedOutputCamera() {
    if (outputMediaCall) {
        const call = outputMediaCall;
        outputMediaCall = null;
        try { call.close(); } catch (error) {}
    }
    cameraStream = null;
}

function applyObsOverlayBackground(bgObj) {
    const wrapper = document.getElementById('obs-wrapper');
    const chromaBg = document.getElementById('obs-chroma-bg');
    if (!wrapper) return;

    if (bgObj && bgObj.type === 'camera') {
        if (chromaBg) chromaBg.style.display = 'none';
        applyLiveBackgroundStyles(wrapper, bgObj);
        return;
    }

    if (chromaBg) {
        chromaBg.style.display = '';
        chromaBg.style.background = '#00ff00';
    }
    const cameraVideo = wrapper.querySelector('.bg-video-loop');
    if (cameraVideo) cameraVideo.remove();
    wrapper.style.backgroundColor = '#00ff00';
    wrapper.style.backgroundImage = 'none';
    wrapper.style.background = '#00ff00';
}

function activateDedicatedRemoteLayout() {
    if (new URLSearchParams(window.location.search).get('remote') !== '1') return;

    const header = document.querySelector('body > header');
    const main = document.querySelector('body > main');
    if (header) header.classList.add('hidden');
    if (!main) return;

    const children = Array.from(main.children);
    const nav = children[0];
    const sidePanel = children[1];
    const centerPanel = children[2];
    const previewPanel = children[3];

    if (nav) nav.classList.add('hidden');
    if (centerPanel) centerPanel.classList.add('hidden');
    if (previewPanel) previewPanel.classList.add('hidden');
    if (sidePanel) {
        sidePanel.className = 'w-full max-w-xl mx-auto bg-gray-950 flex flex-col overflow-hidden min-h-screen';
    }

    ['alkitab', 'lagu', 'khotbah', 'playlist', 'media', 'pengaturan'].forEach(name => {
        const panel = document.getElementById(`panel-${name}`);
        if (panel) panel.classList.add('hidden');
    });
    const legacyRemoteUi = document.getElementById('legacy-remote-ui');
    if (legacyRemoteUi) legacyRemoteUi.classList.remove('hidden');
    document.getElementById('wpp-master-control-area')?.classList.add('hidden');
    const remotePanel = document.getElementById('panel-remote');
    if (remotePanel) {
        remotePanel.classList.remove('hidden');
        remotePanel.className = 'flex flex-col min-h-screen p-4 sm:p-6';
    }

    main.className = 'flex-1 w-full overflow-y-auto bg-gray-950';
    document.body.className = 'min-h-full bg-gray-950 text-gray-100 overflow-y-auto';
}

function getRemoteRoomRef(childPath = '') {
    if (!firebaseActive || !currentUser) return null;
    const base = firebase.database().ref(`rooms/${currentUser.uid}/remote`);
    return childPath ? base.child(childPath) : base;
}

function isRemoteSessionFresh(session) {
    if (!session || session.enabled !== true) return false;
    const heartbeatAt = Number(session.heartbeatAt || session.startedAt || 0);
    return heartbeatAt > 0 && (Date.now() - heartbeatAt) < 70000;
}

function updateRemotePanel() {
    const deviceEl = document.getElementById('remote-device-id');
    const badge = document.getElementById('remote-cloud-badge');
    const status = document.getElementById('remote-cloud-status');
    const liveIndicator = document.getElementById('remote-live-indicator');
    const disableBtn = document.getElementById('btn-disable-remote-master');
    const remoteCameraBtn = document.getElementById('btn-remote-camera');

    if (deviceEl) deviceEl.textContent = `Device: ${remoteDeviceId}`;
    if (!badge || !status) return;

    const fresh = isRemoteSessionFresh(remoteSessionData);
    if (remoteCameraBtn) remoteCameraBtn.disabled = !fresh;
    if (typeof updateCameraButtonUI === 'function' && currentAppAccessMode === 'operator') {
        updateCameraButtonUI();
    }
    if (remoteMasterActive && fresh) {
        badge.className = 'px-2 py-0.5 rounded-full bg-emerald-950/70 border border-emerald-800 text-[9px] text-emerald-400';
        badge.textContent = 'MASTER AKTIF';
        status.className = 'mt-2 text-[10px] leading-relaxed text-emerald-400';
        status.textContent = 'Komputer ini menerima perintah remote Firebase secara realtime.';
        if (liveIndicator) liveIndicator.textContent = 'Master perangkat ini';
        if (disableBtn) disableBtn.disabled = false;
    } else if (fresh) {
        badge.className = 'px-2 py-0.5 rounded-full bg-sky-950/70 border border-sky-800 text-[9px] text-sky-400';
        badge.textContent = 'REMOTE SIAP';
        status.className = 'mt-2 text-[10px] leading-relaxed text-sky-300';
        status.textContent = 'Master ditemukan. Tombol kontrol di bawah akan dikirim ke komputer operator.';
        if (liveIndicator) liveIndicator.textContent = 'Terhubung ke master';
        if (disableBtn) disableBtn.disabled = true;
    } else {
        badge.className = 'px-2 py-0.5 rounded-full bg-gray-950 border border-gray-700 text-[9px] text-gray-500';
        badge.textContent = 'BELUM AKTIF';
        status.className = 'mt-2 text-[10px] leading-relaxed text-gray-500';
        status.textContent = 'Aktifkan Master pada komputer operator. Perangkat remote wajib login dengan akun gereja yang sama.';
        if (liveIndicator) liveIndicator.textContent = 'Menunggu master';
        if (disableBtn) disableBtn.disabled = true;
    }
}

function stopRemoteHeartbeat() {
    if (remoteHeartbeatTimer) {
        clearInterval(remoteHeartbeatTimer);
        remoteHeartbeatTimer = null;
    }
}

function startRemoteHeartbeat() {
    if (remoteHeartbeatTimer || !remoteMasterActive || !remoteSessionRef) return;

    const heartbeat = () => {
        if (!remoteMasterActive || !remoteSessionRef) return;
        remoteSessionRef.update({
            enabled: true,
            masterDeviceId: remoteDeviceId,
            heartbeatAt: firebase.database.ServerValue.TIMESTAMP
        }).catch(error => console.error('Heartbeat remote gagal.', error));
    };
    remoteHeartbeatTimer = setInterval(heartbeat, 20000);
}

function detachRemoteCommandListener() {
    if (remoteCommandRef && remoteCommandCallback) {
        remoteCommandRef.off('value', remoteCommandCallback);
    }
    remoteCommandCallback = null;
}

function attachRemoteCommandListener() {
    if (!remoteCommandRef || remoteCommandCallback) return;
    remoteCommandCallback = snapshot => {
        const command = snapshot.val();
        if (!remoteMasterActive || !command || !command.id) return;
        if (command.id === lastHandledRemoteCommandId) return;

        const issuedAt = Number(command.issuedAt || 0);
        if (!issuedAt || Date.now() - issuedAt > 30000) return;
        lastHandledRemoteCommandId = command.id;

        if (command.action === 'nav' && ['up', 'down'].includes(command.direction)) {
            navigateSlide(command.direction);
        } else if (command.action === 'toggle' && ['clear', 'black', 'logo'].includes(command.target)) {
            toggleAction(command.target);
        } else if (command.action === 'camera') {
            // Perintah kamera selalu dijalankan oleh komputer Master yang menerima remote.
            toggleLiveCamera();
        }
    };
    remoteCommandRef.on('value', remoteCommandCallback, error => {
        console.error('Perintah remote gagal dibaca.', error);
        showToast('Remote Error', error.message, 'error');
    });
}

function stopRemoteCloudControl() {
    if (remoteSessionRef && remoteSessionCallback) remoteSessionRef.off('value', remoteSessionCallback);
    if (remoteLivePreviewRef && remoteLivePreviewCallback) remoteLivePreviewRef.off('value', remoteLivePreviewCallback);
    detachRemoteCommandListener();
    stopRemoteHeartbeat();
    if (remoteStatusTimer) {
        clearInterval(remoteStatusTimer);
        remoteStatusTimer = null;
    }

    remoteSessionRef = null;
    remoteCommandRef = null;
    remoteLivePreviewRef = null;
    remoteSessionCallback = null;
    remoteLivePreviewCallback = null;
    remoteSessionData = null;
    remoteMasterActive = false;
    updateRemotePanel();
}

function startRemoteCloudControl() {
    stopRemoteCloudControl();
    const query = new URLSearchParams(window.location.search);
    // Master Remote hanya aktif pada role Operator. Halaman remote khusus tetap diizinkan.
    if (!firebaseActive || !currentUser || isOutputView()) return;
    if (query.get('remote') !== '1' && currentAppAccessMode !== 'operator') return;

    remoteSessionRef = getRemoteRoomRef('session');
    remoteCommandRef = getRemoteRoomRef('command');
    remoteLivePreviewRef = firebase.database().ref(`rooms/${currentUser.uid}/live_state`);

    remoteSessionCallback = snapshot => {
        remoteSessionData = snapshot.val();
        const fresh = isRemoteSessionFresh(remoteSessionData);
        remoteMasterActive = Boolean(fresh && remoteSessionData.masterDeviceId === remoteDeviceId);

        if (remoteMasterActive) {
            attachRemoteCommandListener();
            startRemoteHeartbeat();
        } else {
            detachRemoteCommandListener();
            stopRemoteHeartbeat();
        }
        updateRemotePanel();
    };
    remoteSessionRef.on('value', remoteSessionCallback, error => {
        console.error('Status remote gagal dimuat.', error);
        showToast('Remote Error', `Status remote gagal dimuat: ${error.message}`, 'error');
    });

    remoteLivePreviewCallback = snapshot => {
        const state = snapshot.val() || {};
        const curr = document.getElementById('remote-current-text');
        const next = document.getElementById('remote-next-text');
        const cameraBtn = document.getElementById('btn-remote-camera');
        const cameraLabel = document.getElementById('txt-remote-camera');
        const cameraActive = state.cameraLive === true || (state.bg && state.bg.type === 'camera');
        remoteMasterCameraLive = Boolean(cameraActive);
        if (typeof updateCameraButtonUI === 'function' && currentAppAccessMode === 'operator') {
            updateCameraButtonUI();
        }

        if (cameraBtn) {
            cameraBtn.setAttribute('aria-pressed', cameraActive ? 'true' : 'false');
            cameraBtn.className = cameraActive
                ? 'bg-rose-700 hover:bg-rose-600 border border-rose-600 rounded-lg py-3 text-white font-semibold text-[11px] flex items-center justify-center gap-2'
                : 'bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-lg py-3 text-purple-300 font-semibold text-[11px] flex items-center justify-center gap-2';
        }
        if (cameraLabel) cameraLabel.textContent = cameraActive ? 'Matikan Kamera' : 'Nyalakan Kamera';
        if (curr) {
            const currentPreview = [state.currentReference, state.currentText].filter(Boolean).join('\n');
            curr.textContent = currentPreview || (state.currentMode === 'sermon' ? 'Slide khotbah sedang tampil.' : 'Belum ada teks aktif.');
        }
        if (next) {
            const nextPreview = [state.nextReference, state.nextText].filter(Boolean).join('\n');
            next.textContent = nextPreview || '-';
        }
    };
    remoteLivePreviewRef.on('value', remoteLivePreviewCallback);
    remoteStatusTimer = setInterval(updateRemotePanel, 10000);
    updateRemotePanel();
}

async function enableRemoteMaster() {
    if (currentAppAccessMode !== 'operator') {
        showToast('Remote', 'Pilih Mode Operator terlebih dahulu untuk mengaktifkan Remote Master.', 'warning');
        return;
    }
    if (!firebaseActive || !currentUser) {
        showToast('Remote', 'Silakan masuk ke akun Firebase terlebih dahulu.', 'warning');
        return;
    }

    if (isRemoteSessionFresh(remoteSessionData) && remoteSessionData.masterDeviceId !== remoteDeviceId) {
        const replace = await customConfirm('Ganti Master Remote', 'Ada perangkat master lain yang masih aktif. Jadikan perangkat ini sebagai master baru?');
        if (!replace) return;
    }

    try {
        const sessionRef = getRemoteRoomRef('session');
        await sessionRef.set({
            enabled: true,
            masterDeviceId: remoteDeviceId,
            masterLabel: navigator.userAgentData?.platform || navigator.platform || 'WebPresenter Operator',
            startedAt: firebase.database.ServerValue.TIMESTAMP,
            heartbeatAt: firebase.database.ServerValue.TIMESTAMP
        });
        showToast('Remote Aktif', 'Komputer ini sekarang menerima kontrol jarak jauh melalui Firebase.', 'success');
    } catch (error) {
        showToast('Remote Error', error.message, 'error');
    }
}

async function disableRemoteMaster() {
    if (!remoteMasterActive || !remoteSessionRef) {
        showToast('Remote', 'Perangkat ini bukan master remote yang aktif.', 'warning');
        return;
    }
    try {
        await remoteSessionRef.update({
            enabled: false,
            heartbeatAt: firebase.database.ServerValue.TIMESTAMP
        });
        showToast('Remote Nonaktif', 'Penerimaan kontrol jarak jauh telah dihentikan.', 'success');
    } catch (error) {
        showToast('Remote Error', error.message, 'error');
    }
}

async function sendCloudRemoteCommand(action, options = {}) {
    if (!firebaseActive || !currentUser) {
        showToast('Remote', 'Silakan masuk menggunakan akun gereja yang sama.', 'warning');
        return;
    }
    if (!isRemoteSessionFresh(remoteSessionData)) {
        showToast('Remote', 'Master belum aktif atau koneksinya sudah kedaluwarsa.', 'warning');
        return;
    }

    const command = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        action,
        senderDeviceId: remoteDeviceId,
        issuedAt: firebase.database.ServerValue.TIMESTAMP,
        ...options
    };

    try {
        await getRemoteRoomRef('command').set(command);
    } catch (error) {
        showToast('Remote Error', `Perintah gagal dikirim: ${error.message}`, 'error');
    }
}

async function copyRemoteUrl() {
    if (!['http:', 'https:'].includes(window.location.protocol)) {
        showToast('Link Remote Tidak Valid', 'Jalankan aplikasi dari hosting HTTPS atau server lokal. File yang dibuka langsung melalui file:// tidak dapat menghasilkan link remote antarperangkat.', 'error');
        return;
    }
    const remoteUrl = `${window.location.origin}${window.location.pathname}?remote=1`;
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(remoteUrl);
        } else {
            const temp = document.createElement('textarea');
            temp.value = remoteUrl;
            temp.style.position = 'fixed';
            temp.style.opacity = '0';
            document.body.appendChild(temp);
            temp.select();
            document.execCommand('copy');
            temp.remove();
        }
        showToast('Link Remote', 'Link remote berhasil disalin. Login dengan akun gereja yang sama pada perangkat tujuan.', 'success');
    } catch (error) {
        showToast('Link Remote', remoteUrl, 'info');
    }
}

function getScreenIdentity(screenObj) {
    if (!screenObj) return 'unknown';
    return [
        screenObj.label || '',
        screenObj.left ?? screenObj.availLeft ?? 0,
        screenObj.top ?? screenObj.availTop ?? 0,
        screenObj.width || screenObj.availWidth || 0,
        screenObj.height || screenObj.availHeight || 0
    ].join('|');
}

function getScreenDimensions(screenObj) {
    return {
        width: Number(screenObj?.width || screenObj?.availWidth || 0),
        height: Number(screenObj?.height || screenObj?.availHeight || 0),
        availWidth: Number(screenObj?.availWidth || screenObj?.width || 0),
        availHeight: Number(screenObj?.availHeight || screenObj?.height || 0),
        left: Number(screenObj?.left ?? screenObj?.availLeft ?? 0),
        top: Number(screenObj?.top ?? screenObj?.availTop ?? 0)
    };
}

function getScreenDisplayName(screenObj, index, allScreens = []) {
    const rawLabel = String(screenObj?.label || '').trim();
    const baseLabel = rawLabel || (screenObj?.isInternal ? 'Layar Laptop' : 'Monitor');
    const duplicateCount = allScreens.filter(item => String(item?.label || '').trim() === rawLabel).length;
    return duplicateCount > 1 || !rawLabel ? `${baseLabel} · Layar ${index + 1}` : baseLabel;
}

function savePersistedScreenAssignments() {
    try {
        localStorage.setItem(OUTPUT_SCREEN_ASSIGNMENTS_KEY, JSON.stringify(persistedOutputScreenIds));
    } catch (error) {
        console.warn('Penetapan layar tidak dapat disimpan ke localStorage.', error);
    }
}

function assignOutputToScreen(mode, targetScreen) {
    if (!['jemaat', 'stage'].includes(mode) || !targetScreen) return;
    assignedOutputScreens[mode] = targetScreen;
    persistedOutputScreenIds[mode] = getScreenIdentity(targetScreen);
    savePersistedScreenAssignments();
}

function restoreManagedScreenAssignments(details) {
    const screens = Array.from(details?.screens || [window.screen]);
    let storageChanged = false;

    ['jemaat', 'stage'].forEach(mode => {
        const savedId = persistedOutputScreenIds[mode];
        if (!savedId) {
            assignedOutputScreens[mode] = null;
            return;
        }

        const match = screens.find(screenObj => getScreenIdentity(screenObj) === savedId) || null;
        assignedOutputScreens[mode] = match;
        if (!match) {
            delete persistedOutputScreenIds[mode];
            storageChanged = true;
        }
    });

    if (storageChanged) savePersistedScreenAssignments();
}

function getAssignedScreenLabel(mode, details = managedScreenDetails) {
    const screenObj = assignedOutputScreens[mode];
    if (!screenObj) return '';
    const screens = Array.from(details?.screens || [screenObj]);
    const index = Math.max(0, screens.findIndex(item => getScreenIdentity(item) === getScreenIdentity(screenObj)));
    return getScreenDisplayName(screenObj, index, screens);
}

function updateScreenDetectionStatus(message, theme = 'normal') {
    const el = document.getElementById('screen-detection-status');
    if (!el) return;
    el.textContent = message;
    el.className = theme === 'success'
        ? 'px-4 py-2.5 text-[9px] text-emerald-400 border-t border-gray-800 bg-gray-950/40 leading-relaxed'
        : theme === 'warning'
            ? 'px-4 py-2.5 text-[9px] text-amber-400 border-t border-gray-800 bg-gray-950/40 leading-relaxed'
            : 'px-4 py-2.5 text-[9px] text-gray-500 border-t border-gray-800 bg-gray-950/40 leading-relaxed';
}

function updateScreenAssignmentStatus(details = managedScreenDetails) {
    const jemaatLabel = getAssignedScreenLabel('jemaat', details);
    const stageLabel = getAssignedScreenLabel('stage', details);
    const parts = [];
    if (jemaatLabel) parts.push(`Jemaat: ${jemaatLabel}`);
    if (stageLabel) parts.push(`Stage: ${stageLabel}`);

    if (parts.length) {
        updateScreenDetectionStatus(parts.join(' • '), 'success');
    }
}

function refreshOpenScreenPickerAfterTopologyChange() {
    const modal = document.getElementById('screen-picker-modal');
    if (!modal || modal.classList.contains('hidden') || !screenPickerState.mode || !managedScreenDetails) return;
    screenPickerState.details = managedScreenDetails;
    screenPickerState.screens = Array.from(managedScreenDetails.screens || [window.screen]);
    renderScreenPickerOptions();
}

async function detectManagedScreens() {
    if (managedScreenDetails) {
        restoreManagedScreenAssignments(managedScreenDetails);
        return managedScreenDetails;
    }

    if (!window.isSecureContext || !('getScreenDetails' in window)) {
        const fallbackDetails = {
            screens: [window.screen],
            currentScreen: window.screen,
            fallback: true,
            fallbackReason: !window.isSecureContext
                ? 'Fitur pemilihan monitor memerlukan HTTPS atau localhost.'
                : 'Browser ini belum mendukung Window Management API.'
        };
        restoreManagedScreenAssignments(fallbackDetails);
        updateScreenDetectionStatus('Pemilihan monitor terbatas. Output akan dibuka pada layar aktif.', 'warning');
        return fallbackDetails;
    }

    try {
        managedScreenDetails = await window.getScreenDetails();
        restoreManagedScreenAssignments(managedScreenDetails);

        if (!screenChangeListenerBound) {
            managedScreenDetails.addEventListener('screenschange', () => {
                restoreManagedScreenAssignments(managedScreenDetails);
                updateScreenDetectionStatus(`${managedScreenDetails.screens.length} layar terdeteksi. Susunan layar diperbarui.`, 'success');
                updateScreenAssignmentStatus(managedScreenDetails);
                refreshOpenScreenPickerAfterTopologyChange();
            });
            screenChangeListenerBound = true;
        }

        updateScreenDetectionStatus(`${managedScreenDetails.screens.length} layar terdeteksi. Pilih output untuk menetapkan monitor.`, 'success');
        updateScreenAssignmentStatus(managedScreenDetails);
        return managedScreenDetails;
    } catch (error) {
        console.warn('Izin Window Management tidak tersedia.', error);
        const fallbackDetails = {
            screens: [window.screen],
            currentScreen: window.screen,
            fallback: true,
            fallbackReason: 'Izin deteksi beberapa layar ditolak atau tidak tersedia.'
        };
        restoreManagedScreenAssignments(fallbackDetails);
        updateScreenDetectionStatus('Izin deteksi layar tidak tersedia. Output memakai layar aktif.', 'warning');
        return fallbackDetails;
    }
}

function chooseOutputScreen(mode, details) {
    const screens = Array.from(details?.screens || [window.screen]);
    const assigned = assignedOutputScreens[mode];
    if (assigned) {
        const stillAvailable = screens.find(item => getScreenIdentity(item) === getScreenIdentity(assigned));
        if (stillAvailable) return stillAvailable;
    }

    const current = details?.currentScreen || screens.find(item => item.isPrimary || item.primary) || screens[0];
    const currentId = getScreenIdentity(current);
    const outsideOperator = screens
        .filter(item => getScreenIdentity(item) !== currentId)
        .sort((a, b) => {
            const aSize = getScreenDimensions(a);
            const bSize = getScreenDimensions(b);
            return (bSize.availWidth * bSize.availHeight) - (aSize.availWidth * aSize.availHeight);
        });

    if (mode === 'jemaat') {
        const stageId = assignedOutputScreens.stage ? getScreenIdentity(assignedOutputScreens.stage) : '';
        return outsideOperator.find(item => getScreenIdentity(item) !== stageId) || outsideOperator[0] || current;
    }

    if (mode === 'stage') {
        const jemaatId = assignedOutputScreens.jemaat ? getScreenIdentity(assignedOutputScreens.jemaat) : '';
        return outsideOperator.find(item => getScreenIdentity(item) !== jemaatId) || outsideOperator[0] || current;
    }

    return current;
}

function setScreenPickerLoading(mode) {
    const modal = document.getElementById('screen-picker-modal');
    const title = document.getElementById('screen-picker-title');
    const subtitle = document.getElementById('screen-picker-subtitle');
    const options = document.getElementById('screen-picker-options');
    const count = document.getElementById('screen-picker-count');
    const iconWrap = document.getElementById('screen-picker-icon-wrap');
    const icon = document.getElementById('screen-picker-icon');
    if (!modal || !title || !subtitle || !options || !count) return;

    const isStage = mode === 'stage';
    title.textContent = isStage ? 'Pilih layar untuk Stage View' : 'Pilih layar untuk Jemaat';
    subtitle.textContent = isStage
        ? 'Tetapkan monitor yang akan digunakan oleh singer, speaker, atau operator panggung.'
        : 'Tetapkan monitor yang akan digunakan sebagai tampilan utama jemaat.';
    count.textContent = 'Mendeteksi...';
    options.innerHTML = `
        <div class="py-10 flex flex-col items-center justify-center text-gray-500 text-xs">
            <i data-lucide="loader" class="w-6 h-6 mb-2 animate-spin ${isStage ? 'text-purple-400' : 'text-sky-400'}"></i>
            Mendeteksi layar yang tersedia...
        </div>`;

    if (iconWrap && icon) {
        iconWrap.className = isStage
            ? 'w-9 h-9 rounded-lg bg-purple-950/70 border border-purple-900/70 text-purple-400 flex items-center justify-center shrink-0'
            : 'w-9 h-9 rounded-lg bg-sky-950/70 border border-sky-900/70 text-sky-400 flex items-center justify-center shrink-0';
        icon.setAttribute('data-lucide', isStage ? 'monitor-play' : 'projector');
    }

    modal.classList.remove('hidden');
    if (window.lucide) lucide.createIcons();
}

function renderScreenPickerOptions() {
    const { mode, details, screens } = screenPickerState;
    const options = document.getElementById('screen-picker-options');
    const count = document.getElementById('screen-picker-count');
    const note = document.getElementById('screen-picker-note');
    if (!options || !count || !mode) return;

    const currentId = getScreenIdentity(details?.currentScreen || window.screen);
    count.textContent = `${screens.length} layar`;
    options.innerHTML = '';

    if (note) {
        note.textContent = details?.fallback
            ? `${details.fallbackReason || 'Deteksi multi-monitor tidak tersedia'} Output tetap dapat dibuka pada layar aktif.`
            : 'Klik salah satu layar. Penetapan akan disimpan pada browser ini untuk penggunaan berikutnya.';
        note.className = details?.fallback
            ? 'text-[9px] text-amber-400 leading-relaxed'
            : 'text-[9px] text-gray-500 leading-relaxed';
    }

    screens.forEach((screenObj, index) => {
        const identity = getScreenIdentity(screenObj);
        const dims = getScreenDimensions(screenObj);
        const isCurrent = identity === currentId;
        const isPrimary = Boolean(screenObj.isPrimary || screenObj.primary);
        const isInternal = Boolean(screenObj.isInternal);
        const isAssignedHere = assignedOutputScreens[mode] && getScreenIdentity(assignedOutputScreens[mode]) === identity;
        const assignedModes = ['jemaat', 'stage'].filter(targetMode => assignedOutputScreens[targetMode] && getScreenIdentity(assignedOutputScreens[targetMode]) === identity);
        const displayName = getScreenDisplayName(screenObj, index, screens);

        const button = document.createElement('button');
        button.type = 'button';
        button.className = `w-full text-left p-3.5 rounded-xl border transition flex items-center gap-3 group ${
            isAssignedHere
                ? (mode === 'stage' ? 'border-purple-600 bg-purple-950/25' : 'border-sky-600 bg-sky-950/25')
                : 'border-gray-700 bg-gray-950/45 hover:bg-gray-800/70 hover:border-gray-600'
        }`;
        button.addEventListener('click', () => selectScreenForOutput(index));

        const iconBox = document.createElement('span');
        iconBox.className = `w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
            isAssignedHere
                ? (mode === 'stage' ? 'bg-purple-950/70 border-purple-800 text-purple-400' : 'bg-sky-950/70 border-sky-800 text-sky-400')
                : 'bg-gray-900 border-gray-700 text-gray-400 group-hover:text-white'
        }`;
        iconBox.innerHTML = '<i data-lucide="monitor" class="w-5 h-5"></i>';

        const content = document.createElement('span');
        content.className = 'flex-1 min-w-0';

        const headingRow = document.createElement('span');
        headingRow.className = 'flex items-center gap-2 flex-wrap';
        const name = document.createElement('span');
        name.className = 'font-semibold text-[11px] text-gray-100';
        name.textContent = displayName;
        headingRow.appendChild(name);

        const addBadge = (label, className) => {
            const badge = document.createElement('span');
            badge.className = `px-1.5 py-0.5 rounded-full border text-[8px] font-bold uppercase tracking-wide ${className}`;
            badge.textContent = label;
            headingRow.appendChild(badge);
        };

        if (isPrimary) addBadge('Utama', 'bg-emerald-950/60 border-emerald-800 text-emerald-400');
        if (isCurrent) addBadge('Operator', 'bg-amber-950/60 border-amber-800 text-amber-400');
        if (isInternal) addBadge('Internal', 'bg-gray-900 border-gray-700 text-gray-400');
        if (assignedModes.includes('jemaat')) addBadge('Jemaat', 'bg-sky-950/60 border-sky-800 text-sky-400');
        if (assignedModes.includes('stage')) addBadge('Stage', 'bg-purple-950/60 border-purple-800 text-purple-400');

        const resolution = document.createElement('span');
        resolution.className = 'block text-[10px] font-mono text-gray-500 mt-1';
        resolution.textContent = `${dims.width} × ${dims.height} • posisi ${dims.left}, ${dims.top}`;

        const detail = document.createElement('span');
        detail.className = 'block text-[9px] text-gray-600 mt-0.5';
        detail.textContent = dims.width !== dims.availWidth || dims.height !== dims.availHeight
            ? `Area kerja tersedia ${dims.availWidth} × ${dims.availHeight}`
            : 'Area kerja menggunakan seluruh resolusi layar';

        content.append(headingRow, resolution, detail);

        const action = document.createElement('span');
        action.className = `shrink-0 text-[9px] font-semibold ${
            isAssignedHere ? (mode === 'stage' ? 'text-purple-400' : 'text-sky-400') : 'text-gray-600 group-hover:text-gray-300'
        }`;
        action.textContent = isAssignedHere ? 'PILIHAN AKTIF' : 'PILIH';

        button.append(iconBox, content, action);
        options.appendChild(button);
    });

    if (window.lucide) lucide.createIcons();
}

async function openOutputScreenPicker(mode, options = {}) {
    if (!['jemaat', 'stage'].includes(mode)) return;
    const dropdown = document.getElementById('dropdown-menu');
    if (dropdown) dropdown.classList.add('hidden');
    if (!options.fromBatch) outputPickerBatchQueue = [];

    screenPickerState = { mode, details: null, screens: [] };
    setScreenPickerLoading(mode);

    try {
        const details = await detectManagedScreens();
        screenPickerState = {
            mode,
            details,
            screens: Array.from(details?.screens || [window.screen])
        };
        renderScreenPickerOptions();
    } catch (error) {
        console.error('Pemilih layar gagal dibuka.', error);
        closeScreenPickerModal();
        showToast('Deteksi Layar Gagal', error.message || 'Layar tidak dapat dideteksi.', 'error');
    }
}

function closeScreenPickerModal(cancelBatch = true) {
    const modal = document.getElementById('screen-picker-modal');
    if (modal) modal.classList.add('hidden');
    screenPickerState = { mode: '', details: null, screens: [] };
    if (cancelBatch) outputPickerBatchQueue = [];
}

function writeOutputLoadingPage(popup, mode) {
    if (!popup || popup.closed) return;
    try {
        popup.document.open();
        popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Menyiapkan ${mode === 'stage' ? 'Stage View' : 'Layar Jemaat'}</title></head><body style="margin:0;background:#030712;color:#94a3b8;font-family:Arial,sans-serif;display:grid;place-items:center;height:100vh"><div style="text-align:center"><div style="font-size:14px;font-weight:700;color:#e5e7eb;margin-bottom:8px">Menyiapkan output...</div><div style="font-size:12px">Jendela sedang dipindahkan ke layar pilihan.</div></div><\/body><\/html>`);
        popup.document.close();
    } catch (error) {
        console.warn('Halaman loading output tidak dapat ditulis.', error);
    }
}

function selectScreenForOutput(index) {
    const { mode, details, screens } = screenPickerState;
    const targetScreen = screens[index];
    if (!mode || !targetScreen) return;

    const name = mode === 'jemaat' ? 'LayarJemaat' : 'LayarStage';
    const popup = window.open('about:blank', name, 'popup=yes,width=640,height=360');
    if (!popup) {
        showToast('Popup Diblokir', 'Izinkan popup untuk WebPresenter agar output dapat dibuka.', 'warning');
        return;
    }

    writeOutputLoadingPage(popup, mode);
    assignOutputToScreen(mode, targetScreen);
    configureOutputPopup(popup, mode, details, targetScreen);

    const hasNextOutput = outputPickerBatchQueue.length > 0;
    closeScreenPickerModal(false);
    if (hasNextOutput) {
        setTimeout(openNextOutputPickerFromBatch, 120);
    }
}

function openNextOutputPickerFromBatch() {
    const nextMode = outputPickerBatchQueue.shift();
    if (!nextMode) return;
    openOutputScreenPicker(nextMode, { fromBatch: true });
}

function getOutputUrl(mode) {
    if (mode === 'obs') {
        const obsUrl = getObsBrowserSourceUrl();
        if (obsUrl) return obsUrl;
    }
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('view', mode);
    url.searchParams.set('autofullscreen', '1');
    return url.toString();
}

function positionOutputPopup(popup, targetScreen) {
    if (!popup || popup.closed || !targetScreen) return;
    const dims = getScreenDimensions(targetScreen);
    const width = dims.availWidth || dims.width || 1024;
    const height = dims.availHeight || dims.height || 576;
    const left = Number(targetScreen.availLeft ?? targetScreen.left ?? dims.left ?? 0);
    const top = Number(targetScreen.availTop ?? targetScreen.top ?? dims.top ?? 0);

    try {
        popup.moveTo(left, top);
        popup.resizeTo(width, height);
    } catch (error) {
        console.warn('Browser membatasi moveTo/resizeTo.', error);
    }
}

function configureOutputPopup(popup, mode, details, explicitTargetScreen = null) {
    if (!popup || popup.closed) return;
    const targetScreen = explicitTargetScreen || chooseOutputScreen(mode, details);
    if (!targetScreen) {
        showToast('Layar Tidak Tersedia', 'Monitor tujuan tidak ditemukan.', 'error');
        popup.close();
        return;
    }

    assignOutputToScreen(mode, targetScreen);
    outputWindowRefs[mode] = popup;
    positionOutputPopup(popup, targetScreen);

    popup.addEventListener('load', () => {
        positionOutputPopup(popup, targetScreen);
        try {
            const root = popup.document.documentElement;
            if (root && root.requestFullscreen) {
                // Fullscreen dengan parameter screen masih belum konsisten
                // pada sebagian Chrome/Edge multi-monitor.
                const fullscreenPromise = root.requestFullscreen();
                if (fullscreenPromise && fullscreenPromise.catch) fullscreenPromise.catch(() => {});
            }
        } catch (error) {
            // Fullscreen dapat membutuhkan klik kedua; helper pada window output menangani fallback.
        }
    }, { once: true });

    // Load halaman output terlebih dahulu sebelum memindahkan window.
    // Beberapa browser lebih konsisten memindahkan popup setelah halaman tujuan aktif.
    popup.location.replace(getOutputUrl(mode));

    setTimeout(() => {
        positionOutputPopup(popup, targetScreen);
    }, 800);

    setTimeout(broadcastState, 400);
    updateScreenAssignmentStatus(details);

    const screens = Array.from(details?.screens || [targetScreen]);
    const index = Math.max(0, screens.findIndex(item => getScreenIdentity(item) === getScreenIdentity(targetScreen)));
    const label = getScreenDisplayName(targetScreen, index, screens);
    showToast(
        'Output Ditetapkan',
        `${mode === 'jemaat' ? 'Layar Jemaat' : 'Stage View'} menggunakan ${label}.`,
        'success'
    );
}

function openOutputOnBestScreen(mode) {
    return openOutputScreenPicker(mode);
}

function openAllDetectedOutputs() {
    const dropdown = document.getElementById('dropdown-menu');
    if (dropdown) dropdown.classList.add('hidden');
    outputPickerBatchQueue = ['jemaat', 'stage'];
    openNextOutputPickerFromBatch();
}

function openStandardOutput(mode) {
    const dropdown = document.getElementById('dropdown-menu');
    if (dropdown) dropdown.classList.add('hidden');
    const popup = window.open(getOutputUrl(mode), mode === 'obs' ? 'LayarOBS' : `Output-${mode}`, 'popup=yes,width=1920,height=1080');
    if (!popup) showToast('Popup Diblokir', 'Izinkan popup untuk membuka output.', 'warning');
    setTimeout(broadcastState, 300);
}

async function openObsBrowserSource() {
    const dropdown = document.getElementById('dropdown-menu');
    if (dropdown) dropdown.classList.add('hidden');

    if (!(window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
        showToast('Hosting Diperlukan', 'OBS Browser Source memerlukan WebPresenter yang dibuka melalui alamat HTTP/HTTPS, bukan file lokal.', 'warning');
        return;
    }

    try {
        const token = await ensureObsOverlayToken();
        if (!token) {
            showToast('Login Diperlukan', 'Masuk ke akun Firebase terlebih dahulu agar link overlay OBS dapat dibuat.', 'warning');
            return;
        }

        const url = getObsBrowserSourceUrl();
        refreshObsLinkUi();
        const popup = window.open(url, 'LayarOBS', 'popup=yes,width=1920,height=1080');
        if (!popup) showToast('Popup Diblokir', 'Izinkan popup untuk membuka preview overlay OBS.', 'warning');
        setTimeout(broadcastState, 250);
    } catch (error) {
        console.error('Gagal membuka overlay OBS.', error);
        showToast('Overlay OBS Gagal', error.message || 'Token overlay tidak dapat dibuat.', 'error');
    }
}

function installOutputFullscreenHelper(mode) {
    if (!['jemaat', 'stage'].includes(mode)) return;
    const button = document.createElement('button');
    button.id = 'output-fullscreen-helper';
    button.textContent = 'Klik untuk Fullscreen';
    button.style.cssText = 'position:fixed;right:14px;top:14px;z-index:9999;background:rgba(15,23,42,.86);color:#fff;border:1px solid rgba(148,163,184,.45);border-radius:8px;padding:8px 12px;font:600 12px sans-serif;cursor:pointer;';
    button.onclick = async () => {
        try {
            await document.documentElement.requestFullscreen();
            button.remove();
        } catch (error) {
            console.warn('Fullscreen ditolak browser.', error);
        }
    };
    document.body.appendChild(button);

    document.addEventListener('fullscreenchange', () => {
        if (document.fullscreenElement && button.isConnected) button.remove();
    });

    if (new URLSearchParams(window.location.search).get('autofullscreen') === '1') {
        setTimeout(() => button.click(), 150);
    }
}

function renderQueue() {
    const container = document.getElementById('slides-queue-container');
    container.innerHTML = '';
    if(activeSlides.length === 0) {
        container.innerHTML = `
            <div class="h-full flex flex-col items-center justify-center text-center p-6 text-gray-500 italic text-xs">
                <i data-lucide="layers" class="w-8 h-8 mb-2 text-gray-600"></i> Tidak ada antrean slide aktif. Pilih Alkitab atau Lagu di kiri.
            </div>`;
        if (window.lucide) {
            lucide.createIcons();
        }
        return;
    }
    activeSlides.forEach((slide, idx) => {
        const block = document.createElement('div');
        block.id = `queue-slide-${idx}`;
        const isActive = idx === activeSlideIndex;
        block.className = `p-3 rounded-lg border text-left transition cursor-pointer slide-item group ${isActive ? 'bg-sky-950/60 border-sky-600 shadow-lg shadow-sky-950/40' : 'bg-gray-900/60 border-gray-800 hover:border-gray-700'}`;
        const titleRow = document.createElement('div');
        titleRow.className = 'flex items-center justify-between mb-1';
        const heading = document.createElement('span');
        heading.className = `text-[10px] uppercase font-mono tracking-wider ${isActive ? 'text-sky-400' : 'text-gray-500 group-hover:text-gray-400'}`;
        heading.textContent = slide.header || '';
        const slideLabel = document.createElement('span');
        slideLabel.className = 'text-[10px] font-mono text-gray-600';
        slideLabel.textContent = `${slide.wartaPage ? 'Halaman' : 'Slide'} ${idx + 1}`;
        titleRow.append(heading, slideLabel);
        const preview = document.createElement('p');
        preview.className = `text-xs ${isActive ? 'text-white font-semibold' : 'text-gray-300'} whitespace-pre-wrap leading-relaxed`;
        preview.textContent = slide.text || '';
        block.append(titleRow, preview);
        block.onclick = () => selectSlide(idx);
        container.appendChild(block);
    });
}

function selectSlide(index) {
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        sendWppRemoteCommand('SELECT_SLIDE', { index: Number(index) });
        return;
    }
    turnOffCamera(); 
    
    actionStates.clear = false;
    updateActionButtonsUI();
    if(index < 0 || index >= activeSlides.length) return;
    const prevIdx = activeSlideIndex;
    activeSlideIndex = index;
    
    const prevEl = document.getElementById(`queue-slide-${prevIdx}`);
    if(prevEl) {
        prevEl.className = 'p-3 rounded-lg border text-left transition cursor-pointer slide-item group bg-gray-900/60 border-gray-800 hover:border-gray-700';
        const span = prevEl.querySelector('span');
        if(span) span.className = 'text-[10px] uppercase font-mono tracking-wider text-gray-500 group-hover:text-gray-400';
        const p = prevEl.querySelector('p');
        if(p) p.className = 'text-xs text-gray-300';
    }
    const currEl = document.getElementById(`queue-slide-${index}`);
    if(currEl) {
        currEl.className = 'p-3 rounded-lg border text-left transition cursor-pointer slide-item group bg-sky-950/60 border-sky-600 shadow-lg shadow-sky-950/40';
        const span = currEl.querySelector('span');
        if(span) span.className = 'text-[10px] uppercase font-mono tracking-wider text-sky-400';
        const p = currEl.querySelector('p');
        if(p) p.className = 'text-xs text-white font-semibold';
        currEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    
    const monJemaatImg = document.getElementById('monitor-jemaat-img');
    if (monJemaatImg) monJemaatImg.classList.add('hidden');
    
    updateOperatorPreviews();
    broadcastState();
}

function toggleAction(action) {
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        if (['clear', 'black', 'logo'].includes(action)) sendWppRemoteCommand('TOGGLE_ACTION', { target: action });
        return;
    }
    actionStates[action] = !actionStates[action];
    if (action === 'clear') {
        if(actionStates.clear) { actionStates.black = false; actionStates.logo = false; }
    } else if (action === 'black') {
        if(actionStates.black) { actionStates.clear = false; actionStates.logo = false; }
    } else if (action === 'logo') {
        if(actionStates.logo) { actionStates.clear = false; actionStates.black = false; }
    }
    updateActionButtonsUI();
    updateOperatorPreviews();
    broadcastState();
}

function updateActionButtonsUI() {
    const acts = ['clear', 'black', 'logo'];
    acts.forEach(a => {
        const btn = document.getElementById(`btn-action-${a}`);
        if(!btn) return;
        if (actionStates[a]) {
            if(a === 'clear') btn.className = "bg-amber-600 text-white border border-amber-500 rounded-xl py-3 flex flex-col items-center justify-center gap-1 transition shadow-lg shadow-amber-950";
            if(a === 'black') btn.className = "bg-rose-700 text-white border border-rose-600 rounded-xl py-3 flex flex-col items-center justify-center gap-1 transition shadow-lg shadow-rose-950";
            if(a === 'logo') btn.className = "bg-sky-600 text-white border border-sky-500 rounded-xl py-3 flex flex-col items-center justify-center gap-1 transition shadow-lg shadow-sky-950";
        } else {
            if(a === 'clear') btn.className = "bg-gray-800 hover:bg-gray-700 text-amber-400 border border-gray-700 rounded-xl py-3 flex flex-col items-center justify-center gap-1 transition";
            if(a === 'black') btn.className = "bg-gray-800 hover:bg-gray-700 text-rose-500 border border-gray-700 rounded-xl py-3 flex flex-col items-center justify-center gap-1 transition";
            if(a === 'logo') btn.className = "bg-gray-800 hover:bg-gray-700 text-sky-400 border border-gray-700 rounded-xl py-3 flex flex-col items-center justify-center gap-1 transition";
        }
    });
}

function updateBibleReferenceElement(element, value) {
    if (!element) return;
    const cleanValue = String(value || '').trim();
    element.textContent = cleanValue;
    element.classList.toggle('hidden', !cleanValue);
}

function getSlideDisplayReference(slide) {
    if (!slide || currentMode !== 'bible') return '';
    return String(slide.displayReference || slide.reference || slide.header || '').trim();
}

function updateOperatorPreviews() {
    const monJemaat = document.getElementById('monitor-jemaat');
    const monJemaatReference = document.getElementById('monitor-jemaat-reference');
    const monStageCurr = document.getElementById('monitor-stage-curr');
    const monStageReference = document.getElementById('monitor-stage-reference');
    const monStageNext = document.getElementById('monitor-stage-next');
    const monStageNextReference = document.getElementById('monitor-stage-next-reference');
    const currentSlide = activeSlides[activeSlideIndex] || null;
    const nextSlide = activeSlides[activeSlideIndex + 1] || null;
    
    const monJemaatBg = document.getElementById('monitor-jemaat-bg');
    const monStageBg = document.getElementById('monitor-stage-bg');
    const monStageWartaOverlay = document.getElementById('monitor-stage-warta-overlay');
    const monJemaatImg = document.getElementById('monitor-jemaat-img');
    const monStageImg = document.getElementById('monitor-stage-img');
    const monStageNextBox = monStageNext ? monStageNext.parentElement : null;

    if (monJemaatImg) monJemaatImg.classList.add('hidden');
    if (monStageImg) monStageImg.classList.add('hidden');
    if (monStageWartaOverlay) {
        monStageWartaOverlay.classList.add('hidden');
        monStageWartaOverlay.replaceChildren();
    }

    if(monJemaat) {
        if (actionStates.black) {
            monJemaat.textContent = '';
            if(monJemaatBg) applyLiveBackgroundStyles(monJemaatBg, { type: 'color', value: '#000000' });
        } else if (actionStates.logo) {
            monJemaat.textContent = currentChurchName;
            if(monJemaatBg) applyLiveBackgroundStyles(monJemaatBg, { type: 'color', value: '#111827' });
        } else if (actionStates.clear) {
            monJemaat.textContent = '';
            if(monJemaatBg) applyLiveBackgroundStyles(monJemaatBg, configBg);
        } else if (currentMode === 'sermon' && sermonDisplayCleared) {
            // Clear khusus khotbah hanya menyembunyikan gambar PPT; state Clear Text tetap utuh.
            monJemaat.textContent = '';
            if(monJemaatBg) applyLiveBackgroundStyles(monJemaatBg, configBg);
        } else {
            if (currentMode === 'sermon' && sermonSlidesArray[currentSermonIndex]) {
                monJemaat.textContent = '';
                if (monJemaatImg) {
                    monJemaatImg.src = sermonSlidesArray[currentSermonIndex].data;
                    monJemaatImg.classList.remove('hidden');
                }
            } else if (currentMode === 'warta' && currentSlide && currentSlide.wartaPage) {
                renderWartaPage(monJemaat, currentSlide.wartaPage);
                if(monJemaatBg) applyLiveBackgroundStyles(monJemaatBg, configBg);
            } else {
                monJemaat.textContent = currentSlide ? currentSlide.text : '';
                if(monJemaatBg) applyLiveBackgroundStyles(monJemaatBg, configBg);
            }
        }
    }
    
    if(monStageCurr) {
        // Prioritas aksi harus sama dengan layar jemaat: Black > Logo > Clear > konten.
        if (actionStates.black) {
            monStageCurr.textContent = '';
            if(monStageNext) monStageNext.textContent = '';
            if(monStageNextBox) monStageNextBox.classList.add('hidden');
            if(monStageBg) applyLiveBackgroundStyles(monStageBg, { type: 'color', value: '#000000' });
        } else if (actionStates.logo) {
            monStageCurr.textContent = '';
            if(monStageNext) monStageNext.textContent = '';
            if(monStageNextBox) monStageNextBox.classList.add('hidden');
            if(monStageBg) applyLiveBackgroundStyles(monStageBg, { type: 'color', value: '#111827' });
        } else if (actionStates.clear) {
            // Clear benar-benar menghapus teks current/next tetapi tetap mempertahankan kamera/background.
            monStageCurr.textContent = '';
            if(monStageNext) monStageNext.textContent = '';
            if(monStageNextBox) monStageNextBox.classList.add('hidden');
            if(monStageBg) applyLiveBackgroundStyles(monStageBg, configBg);
        } else if (currentMode === 'sermon' && sermonDisplayCleared) {
            // Tampilan khotbah dikosongkan terpisah; tidak mengubah Clear Text global.
            monStageCurr.textContent = '';
            if(monStageNext) monStageNext.textContent = '';
            if(monStageNextBox) monStageNextBox.classList.add('hidden');
            if(monStageBg) applyLiveBackgroundStyles(monStageBg, configBg);
        } else if (currentMode === 'sermon' && sermonSlidesArray[currentSermonIndex]) {
            monStageCurr.textContent = '';
            if (monStageImg) {
                monStageImg.src = sermonSlidesArray[currentSermonIndex].data;
                monStageImg.classList.remove('hidden');
            }
            if (monStageNext && monStageNextBox) {
                monStageNextBox.classList.remove('hidden');
                const nextSermon = sermonSlidesArray[currentSermonIndex + 1];
                monStageNext.textContent = nextSermon ? "SELANJUTNYA:\n" + nextSermon.name : 'SELANJUTNYA: (Selesai/Habis)';
            }
            if(monStageBg) applyLiveBackgroundStyles(monStageBg, configBg);
        } else {
            if (currentMode === 'warta' && currentSlide && currentSlide.wartaPage) {
                monStageCurr.textContent = '';
                renderWartaPage(monStageWartaOverlay, currentSlide.wartaPage);
                if (monStageWartaOverlay) monStageWartaOverlay.classList.remove('hidden');
            } else {
                monStageCurr.textContent = currentSlide ? currentSlide.text : '';
            }
            if(monStageNext && monStageNextBox) {
                if (currentMode === 'warta' || (configBg && configBg.type === 'camera')) {
                    monStageNext.textContent = '';
                    monStageNextBox.classList.add('hidden');
                } else {
                    monStageNextBox.classList.remove('hidden');
                    monStageNext.textContent = nextSlide ? "SELANJUTNYA:\n" + nextSlide.text : 'SELANJUTNYA: (Selesai/Habis)';
                }
            }
            if(monStageBg) applyLiveBackgroundStyles(monStageBg, configBg);
        }
    }

    const referencesVisible = currentMode === 'bible' && !actionStates.black && !actionStates.logo && !actionStates.clear;
    updateBibleReferenceElement(monJemaatReference, referencesVisible ? getSlideDisplayReference(currentSlide) : '');
    updateBibleReferenceElement(monStageReference, referencesVisible ? getSlideDisplayReference(currentSlide) : '');
    updateBibleReferenceElement(monStageNextReference, referencesVisible ? getSlideDisplayReference(nextSlide) : '');
}

function broadcastState() {
    // Jangan kirim state default (misalnya background hitam) sebelum role Operator dipilih.
    if (currentAppAccessMode !== 'operator') return;
    if (new URLSearchParams(window.location.search).get('remote') === '1') return;
    if (typeof wppIsMultiRemoteMode === 'function' && wppIsMultiRemoteMode()) return;
    const currentSlide = activeSlides[activeSlideIndex] || null;
    const nextSlide = activeSlides[activeSlideIndex + 1] || null;
    const sentAt = Math.max(Date.now(), lastBroadcastAt + 1);
    lastBroadcastAt = sentAt;
    
    const payload = {
        type: 'sync',
        sentAt: sentAt,
        states: { ...actionStates },
        bg: configBg,
        cameraLive: Boolean(isCameraLive),
        masterPeerId: myPeerId || '',
        fontJemaat: Number(fontSizeJemaat) || 7,
        fontStage: Number(fontSizeStage) || 12,
        worshipMotion: {
            enabled: worshipMotionEnabled !== false,
            preset: worshipMotionPreset || 'cinematic',
            target: 'jemaat',
            trigger: worshipMotionTrigger || 'every-slide',
            duration: Math.max(200, Math.min(1500, Number(worshipMotionDuration) || 750))
        },
        churchName: currentChurchName,
        currentText: currentSlide ? currentSlide.text : '',
        nextText: nextSlide ? nextSlide.text : '',
        currentReference: currentMode === 'bible' ? getSlideDisplayReference(currentSlide) : '',
        nextReference: currentMode === 'bible' ? getSlideDisplayReference(nextSlide) : '',
        bibleTranslation: currentMode === 'bible' ? getActiveBibleDisplayName() : '',
        currentMode: currentMode,
        currentSlideIndex: Number.isInteger(activeSlideIndex) ? activeSlideIndex : -1,
        currentWartaPage: currentMode === 'warta' && currentSlide && currentSlide.wartaPage ? currentSlide.wartaPage : null,
        sermonImage: currentMode === 'sermon' && sermonSlidesArray[currentSermonIndex] ? sermonSlidesArray[currentSermonIndex].data : '',
        sermonDisplayCleared: Boolean(sermonDisplayCleared)
    };
    
    if (localBroadcastChannel) {
        localBroadcastChannel.postMessage(payload);
    }

    if (firebaseActive && currentUser) {
        queueCloudLiveState(payload);
    }

    if (remoteConn && remoteConn.open) {
        remoteConn.send(payload);
    }
    if (peer) {
        for (let peerId in peer.connections) {
            peer.connections[peerId].forEach(c => {
                if (c.open) c.send(payload);
            });
        }
    }
    if (typeof publishWppLiveState === 'function') publishWppLiveState(payload);
}

async function initPeer() {
    // PeerJS hanya untuk PC Operator Master dan output lama; Remote Multi-Device tidak membuat Peer Master lokal.
    if (currentAppAccessMode !== 'operator' || peer || (typeof wppIsMultiRemoteMode === 'function' && wppIsMultiRemoteMode())) return;

    try {
        await ensurePeerJsLoaded();
    } catch (error) {
        console.warn('Fitur koneksi kamera langsung belum tersedia.', error);
        return;
    }

    // Periksa ulang setelah unduhan selesai; mode bisa berubah selama menunggu.
    if (currentAppAccessMode !== 'operator' || peer || (typeof wppIsMultiRemoteMode === 'function' && wppIsMultiRemoteMode())) return;
    peer = new window.Peer();
    peer.on('open', (id) => {
        myPeerId = id;
        // Expose ID secara eksplisit agar jendela output/OBS dapat meminta stream kamera master.
        window.webPresenterPeerId = id;
        const disp = document.getElementById('peer-id-display');
        if(disp) disp.textContent = id;
        broadcastState();
    });
    peer.on('connection', (connection) => {
        conn = connection;
        connection.on('open', () => broadcastState());
        connection.on('data', (data) => {
            if (!data) return;

            if (data.type === 'register-output') {
                registeredOutputPeers[connection.peer] = {
                    mode: ['jemaat', 'stage', 'obs'].includes(data.mode) ? data.mode : 'unknown'
                };
                if (cameraStream && isCameraLive) startCameraStreamForOutputPeer(connection.peer);
                return;
            }

            if (data.type === 'unregister-output') {
                delete registeredOutputPeers[connection.peer];
                const activeCall = cameraMediaConnections[connection.peer];
                if (activeCall) {
                    try { activeCall.close(); } catch (error) {}
                    delete cameraMediaConnections[connection.peer];
                }
                return;
            }

            if (currentAppAccessMode !== 'operator') return;
            if (data.type === 'command') {
                if (data.action === 'nav') navigateSlide(data.direction);
                else if (data.action === 'toggle') toggleAction(data.target);
                else if (data.action === 'camera') toggleLiveCamera();
            }
        });
        connection.on('close', () => {
            delete registeredOutputPeers[connection.peer];
            const activeCall = cameraMediaConnections[connection.peer];
            if (activeCall) {
                try { activeCall.close(); } catch (error) {}
                delete cameraMediaConnections[connection.peer];
            }
            if (conn === connection) conn = null;
        });
    });
}

async function connectToRemoteTarget() {
    const targetInput = document.getElementById('remote-target-id');
    const targetId = targetInput ? targetInput.value.trim() : '';
    if (!targetId) return;

    // This legacy direct connection may be opened before the lazy PeerJS
    // request finishes; wait for initialization before using peer.connect().
    if (typeof initPeer === 'function') await initPeer();
    if (!peer || typeof peer.connect !== 'function') {
        if (typeof showToast === 'function') {
            showToast('Koneksi belum tersedia', 'Fitur koneksi langsung belum siap. Coba lagi setelah beberapa saat.', 'error');
        }
        return;
    }
    if(remoteConn) remoteConn.close();
    
    remoteConn = peer.connect(targetId);
    remoteConn.on('open', () => {
        const statusEl = document.getElementById('connection-status');
        if(statusEl) {
            statusEl.textContent = "Terhubung Remote";
            statusEl.parentElement.className = "flex items-center gap-2 text-xs bg-amber-950/40 px-3 py-1.5 rounded-md border border-amber-800";
            statusEl.className = "text-amber-400 font-medium";
        }
        showToast("Sukses Konek", "Remote pengontrol terhubung ke monitor master utama.", "success");
        
        window.addEventListener('keydown', (e) => {
            if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
            if (e.key === 'ArrowDown' || e.key === ' ') {
                remoteConn.send({ type: 'command', action: 'nav', direction: 'down' });
            } else if (e.key === 'ArrowUp') {
                remoteConn.send({ type: 'command', action: 'nav', direction: 'up' });
            } else if (e.key.toLowerCase() === 'c') {
                remoteConn.send({ type: 'command', action: 'toggle', target: 'clear' });
            } else if (e.key.toLowerCase() === 'b') {
                remoteConn.send({ type: 'command', action: 'toggle', target: 'black' });
            } else if (e.key.toLowerCase() === 'l') {
                remoteConn.send({ type: 'command', action: 'toggle', target: 'logo' });
            } else if (e.key.toLowerCase() === 'k') {
                remoteConn.send({ type: 'command', action: 'camera' });
            }
        });
    });
    remoteConn.on('close', () => {
        const statusEl = document.getElementById('connection-status');
        if(statusEl) {
            statusEl.textContent = "Lokal Aktif";
            statusEl.parentElement.className = "flex items-center gap-2 text-xs bg-gray-800 px-3 py-1.5 rounded-md border border-gray-700";
            statusEl.className = "text-gray-300 font-medium";
        }
        remoteConn = null;
    });
}

function navigateSlide(direction) {
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        if (direction === 'down') sendWppRemoteCommand('NEXT_SLIDE', {});
        else if (direction === 'up') sendWppRemoteCommand('PREV_SLIDE', {});
        return;
    }
    if (currentMode === 'sermon' && sermonSlidesArray.length > 0) {
        let nextIdx = currentSermonIndex;
        if (direction === 'down') {
            nextIdx = currentSermonIndex + 1;
        } else if (direction === 'up') {
            nextIdx = currentSermonIndex - 1;
        }
        if (nextIdx >= 0 && nextIdx < sermonSlidesArray.length) {
            selectSermonSlide(nextIdx);
        }
        return;
    }
    if(activeSlides.length === 0) return;
    if(direction === 'down') {
        if(activeSlideIndex < activeSlides.length - 1) {
            selectSlide(activeSlideIndex + 1);
        }
    } else if (direction === 'up') {
        if(activeSlideIndex > 0) {
            selectSlide(activeSlideIndex - 1);
        }
    }
}

function renderPresentationView(mode) {
    document.body.className = "h-full bg-black flex items-center justify-center overflow-hidden";
    
   if (mode === 'jemaat') {
        document.title = "LAYAR JEMAAT - WebPresenter Pro";
        document.body.innerHTML = `
            <div id="jemaat-wrapper" class="w-full h-full flex items-center justify-center text-center transition-all duration-200 relative overflow-hidden" style="background-color: #030712; padding: 4vw;">
                <img id="jemaat-img" class="absolute inset-0 w-full h-full object-contain hidden" style="z-index: 15;">
                <div id="jemaat-text" class="text-white font-bold whitespace-pre-wrap tracking-wide text-long-distance z-10" style="font-size: 7vh; line-height: 1.35;"></div>
                <div id="jemaat-reference" class="hidden absolute left-1/2 bottom-[4vh] -translate-x-1/2 z-20 max-w-[92%] rounded-xl border border-white/15 bg-black/55 px-[2vw] py-[0.8vh] font-semibold tracking-wide text-white/95 backdrop-blur-md" style="font-size: 2.6vh; line-height: 1.2;"></div>
            </div>`;
    } else if (mode === 'stage') {
        document.title = "STAGE DISPLAY - WebPresenter Pro";
        document.body.innerHTML = `
            <div id="stage-view" class="w-full h-full bg-black overflow-hidden flex flex-col relative">
                <img id="stage-img" class="absolute inset-0 w-full h-full object-contain hidden" style="z-index: 15; opacity: 0.85;">
                <div id="stage-warta-overlay" class="hidden absolute inset-0 z-20 pointer-events-none"></div>
                <div id="stage-curr-container" class="h-[68%] flex flex-col items-center justify-center p-8 border-b border-zinc-900 z-10 relative transition-all duration-300">
                    <div id="stage-reference" class="hidden mb-4 max-w-[95%] rounded-xl border border-sky-700/50 bg-sky-950/70 px-5 py-2 text-center font-bold uppercase tracking-widest text-sky-300" style="font-size: 3.2vh; line-height: 1.15;"></div>
                    <div id="stage-curr" class="text-center font-bold text-yellow-400 w-full transition-opacity duration-150 select-none uppercase tracking-wide leading-tight drop-shadow-lg">
                    </div>
                </div>

                <div id="stage-next-container" class="h-[32%] flex flex-col items-center justify-center p-6 bg-blue-950/70 border-t border-blue-900/50 z-10 relative backdrop-blur-sm transition-all duration-300">
                    <div id="stage-next-reference" class="hidden mb-2 max-w-[95%] text-center font-bold uppercase tracking-widest text-sky-300" style="font-size: 2.4vh; line-height: 1.1;"></div>
                    <div id="stage-next" class="text-center font-semibold text-white w-full transition-opacity duration-150 select-none normal-case tracking-wide leading-snug line-clamp-3 overflow-hidden drop-shadow-md">
                    </div>
                </div>

            </div>`;
    
    } else if (mode === 'obs') {
        document.title = "OBS BROWSER SOURCE - WebPresenter Pro";
        document.documentElement.style.background = 'transparent';
        document.body.className = "h-full overflow-hidden";
        document.body.style.background = 'transparent';
        document.body.innerHTML = `
            <style>
                /*
                 * OBS CHROMA KEY BACKGROUND
                 * Gunakan hijau murni agar Browser Source stabil di OBS.
                 * Di OBS tambahkan filter Chroma Key -> warna hijau.
                 */
                html, body {
                    width:100%;
                    height:100%;
                    margin:0;
                    padding:0;
                    overflow:hidden;
                    background:#00ff00 !important;
                }
                #obs-wrapper {
                    position:relative;
                    width:100vw;
                    height:100vh;
                    box-sizing:border-box;
                    display:flex;
                    flex-direction:column;
                    align-items:center;
                    justify-content:flex-end;
                    text-align:center;
                    padding:48px;
                    overflow:hidden;
                    background:#00ff00 !important;
                    background-image:none !important;
                }
                #obs-text { color:#fff; font-family:Arial,Helvetica,sans-serif; font-weight:700; white-space:pre-wrap; letter-spacing:.025em; background:rgba(0,0,0,.70); padding:16px 32px; border-radius:16px; border:1px solid rgba(55,65,81,.40); font-size:4.5vh; line-height:1.4; max-width:85%; box-sizing:border-box; text-shadow:0 3px 8px rgba(0,0,0,.95); opacity:1; transform:translateY(0); transition:opacity .3s, transform .3s; }
                #obs-reference { color:rgba(255,255,255,.96); font-family:Arial,Helvetica,sans-serif; font-weight:600; letter-spacing:.025em; background:rgba(0,0,0,.75); padding:8px 20px; border-radius:12px; border:1px solid rgba(255,255,255,.15); font-size:2.3vh; line-height:1.15; max-width:85%; margin-bottom:8px; box-sizing:border-box; opacity:1; transform:translateY(0); transition:opacity .3s, transform .3s; }
                #obs-chroma-bg {
                    position:absolute;
                    inset:0;
                    width:100%;
                    height:100%;
                    background:#00ff00 !important;
                    z-index:0;
                    pointer-events:none;
                }
                #obs-img { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; z-index:15; }
                #obs-warta-overlay { position:absolute; inset:0; z-index:25; pointer-events:none; }
                #obs-reference, #obs-text { position:relative; z-index:20; }
                .hidden { display:none !important; }
                #obs-text.opacity-0, #obs-reference.opacity-0 { opacity:0 !important; }
                #obs-text.translate-y-4, #obs-reference.translate-y-4 { transform:translateY(1rem) !important; }
                #obs-debug-status { position:fixed; left:12px; top:12px; z-index:99999; max-width:70vw; padding:8px 10px; border-radius:8px; background:rgba(127,29,29,.92); color:#fff; font:600 13px/1.35 Arial,sans-serif; white-space:pre-wrap; }
            </style>
            <div id="obs-wrapper">
                <div id="obs-chroma-bg" aria-hidden="true"></div>
                <img id="obs-img" class="hidden">
                <div id="obs-warta-overlay" class="hidden"></div>
                <div id="obs-reference" class="hidden opacity-0 translate-y-4"></div>
                <div id="obs-text" class="opacity-0 translate-y-4"></div>
            </div>
            <div id="obs-debug-status" class="hidden"></div>`;
    }

    installOutputFullscreenHelper(mode);

    const obsDebugEnabled = mode === 'obs' && new URLSearchParams(window.location.search).get('debug') === '1';
    const obsDebugStatus = document.getElementById('obs-debug-status');
    function setObsDebugStatus(message, healthy = false) {
        if (!obsDebugEnabled || !obsDebugStatus) return;
        obsDebugStatus.classList.remove('hidden');
        obsDebugStatus.style.background = healthy ? 'rgba(6,78,59,.92)' : 'rgba(127,29,29,.92)';
        obsDebugStatus.textContent = String(message || '');
    }
    if (obsDebugEnabled) setObsDebugStatus('OBS: menyiapkan koneksi Firebase…');

    window.processIncomingStateDirect = function(targetMode, data) {
        processIncomingState(data);
    }

    let lastProcessedStateAt = 0;

    function processIncomingState(data) {
        if (!data) return;

        // Output tidak pernah membuka kamera perangkatnya sendiri. Output terdaftar ke
        // komputer Operator dan menerima stream kamera master melalui PeerJS/WebRTC.
        outputViewMode = mode;
        const masterPeerId = data.masterPeerId ||
            (window.opener && window.opener.webPresenterPeerId) || '';
        if (masterPeerId) connectOutputCameraPeer(mode, masterPeerId);

        // BroadcastChannel, PeerJS, dan Firebase dapat mengirim payload yang sama.
        // Abaikan duplikat/pesan lama agar state Clear terbaru tidak ditimpa kembali.
        if (data.sentAt) {
            if (data.sentAt <= lastProcessedStateAt) return;
            lastProcessedStateAt = data.sentAt;
        }

        // Ubah state kamera hanya dari pesan terbaru agar update lama tidak mematikan stream.
        if (data.bg) {
            outputCurrentBackground = data.bg;
            if (data.bg.type !== 'camera') stopReceivedOutputCamera();
        }

        const states = data.states || { clear: false, black: false, logo: false };

        if (mode === 'jemaat' || mode === 'obs') {
            const txt = document.getElementById('jemaat-text') || document.getElementById('obs-text');
            const referenceEl = document.getElementById(mode === 'jemaat' ? 'jemaat-reference' : 'obs-reference');
            const wrapper = document.getElementById('jemaat-wrapper') || document.getElementById('obs-wrapper');
            
            const imgEl = document.getElementById(mode === 'jemaat' ? 'jemaat-img' : 'obs-img');
            const wartaOverlay = mode === 'obs' ? document.getElementById('obs-warta-overlay') : null;
            if (imgEl) imgEl.classList.add('hidden');
            if (wartaOverlay) {
                wartaOverlay.classList.add('hidden');
                wartaOverlay.replaceChildren();
            }

            if (txt && wrapper) {
                // Simpan teks sebelumnya agar animasi hanya diputar ketika slide lirik benar-benar berganti.
                const previousPresentationText = txt.textContent;
                const setReference = (value, visible = true) => {
                    if (!referenceEl) return;
                    const cleanValue = visible ? String(value || '').trim() : '';
                    referenceEl.textContent = cleanValue;
                    referenceEl.classList.toggle('hidden', !cleanValue);
                    if (mode === 'obs') {
                        referenceEl.classList.toggle('opacity-0', !cleanValue);
                        referenceEl.classList.toggle('translate-y-4', !cleanValue);
                    }
                };

                if (mode === 'obs') {
                    txt.setAttribute('data-base-font', '4.2');
                } else {
                    txt.setAttribute('data-base-font', data.fontJemaat || '7');
                }

                if (states.black) {
                    txt.textContent = '';
                    setReference('', false);
                    if (mode === 'jemaat') {
                        applyLiveBackgroundStyles(wrapper, { type: 'color', value: '#000000' });
                    } else {
                        txt.classList.add('opacity-0', 'translate-y-4');
                        if (mode === 'obs') applyObsOverlayBackground({ type: 'color', value: '#000000' });
                    }
                } else if (states.logo) {
                    setReference('', false);
                    if (mode === 'jemaat') {
                        txt.textContent = data.churchName;
                        applyLiveBackgroundStyles(wrapper, { type: 'color', value: '#111827' });
                    } else {
                        txt.textContent = '';
                        txt.classList.add('opacity-0', 'translate-y-4');
                        if (mode === 'obs') applyObsOverlayBackground({ type: 'color', value: '#111827' });
                    }
                } else if (states.clear) {
                    txt.textContent = '';
                    setReference('', false);
                    if (mode === 'jemaat') {
                        applyLiveBackgroundStyles(wrapper, data.bg);
                    } else {
                        txt.classList.add('opacity-0', 'translate-y-4');
                        if (mode === 'obs') applyObsOverlayBackground(data.bg);
                    }
                } else if (data.currentMode === 'sermon' && data.sermonDisplayCleared) {
                    // Clear PPT khusus khotbah hanya menyembunyikan gambar pada output.
                    txt.textContent = '';
                    setReference('', false);
                    if (mode === 'jemaat') {
                        applyLiveBackgroundStyles(wrapper, data.bg);
                    } else {
                        txt.classList.add('opacity-0', 'translate-y-4');
                        if (mode === 'obs') applyObsOverlayBackground(data.bg);
                    }
                } else {
                    if (data.currentMode === 'sermon' && data.sermonImage) {
                        txt.textContent = '';
                        setReference('', false);
                        if (imgEl) {
                            imgEl.src = data.sermonImage;
                            imgEl.classList.remove('hidden');
                        }
                        if (mode === 'obs') {
                            txt.classList.remove('opacity-0', 'translate-y-4');
                        }
                    } else {
                        if (data.currentMode === 'warta' && data.currentWartaPage) {
                            if (mode === 'obs' && wartaOverlay) {
                                txt.textContent = '';
                                txt.classList.add('opacity-0', 'translate-y-4');
                                setReference('', false);
                                renderWartaPage(wartaOverlay, data.currentWartaPage);
                                wartaOverlay.classList.remove('hidden');
                            } else {
                                renderWartaPage(txt, data.currentWartaPage);
                            }
                        } else {
                            txt.textContent = data.currentText;
                        }
                        setReference(data.currentMode === 'bible' ? data.currentReference : '', data.currentMode === 'bible');
                        
                        if (mode === 'jemaat') {
                            applyLiveBackgroundStyles(wrapper, data.bg);
                        } else if (mode === 'obs') {
                            // OBS tetap memakai chroma hijau untuk latar biasa, tetapi kamera
                            // berasal dari stream komputer Operator ketika kamera diaktifkan.
                            applyObsOverlayBackground(data.bg);

                            if (data.currentText && !(data.currentMode === 'warta' && data.currentWartaPage)) {
                                txt.classList.remove('opacity-0', 'translate-y-4');
                            } else {
                                txt.classList.add('opacity-0', 'translate-y-4');
                            }
                        }
                    }
                }
                // Motion Grafis diproses hanya pada Layar Jemaat untuk teks lirik lagu.
                // Preset dan cara pemakaian dikirim bersama payload agar semua output mengikuti pengaturan operator.
                const motion = data.worshipMotion && typeof data.worshipMotion === 'object'
                    ? data.worshipMotion
                    : { enabled: true, preset: 'cinematic', target: 'jemaat', trigger: 'every-slide', duration: 750 };
                const motionPresets = ['cinematic', 'rise', 'blur', 'zoom', 'slide', 'glow'];
                const motionPreset = motionPresets.includes(String(motion.preset || ''))
                    ? String(motion.preset)
                    : 'cinematic';
                const motionTrigger = motion.trigger === 'song-start' ? 'song-start' : 'every-slide';
                const motionDuration = Number.isFinite(Number(motion.duration))
                    ? Math.max(200, Math.min(1500, Number(motion.duration)))
                    : 750;
                const lyricTextVisible = mode === 'jemaat' && data.currentMode === 'song' &&
                    !states.black && !states.logo && !states.clear &&
                    !data.sermonDisplayCleared && String(data.currentText || '').trim().length > 0;
                const motionCanRunNow = motionTrigger === 'every-slide' || Number(data.currentSlideIndex) === 0;
                const motionActive = lyricTextVisible &&
                    motion.enabled !== false &&
                    motion.target === 'jemaat' &&
                    motionCanRunNow;
                const motionClasses = motionPresets.map(preset => 'wp-worship-' + preset);

                txt.classList.remove(...motionClasses);
                if (motionActive && previousPresentationText !== txt.textContent) {
                    txt.style.setProperty('--wp-motion-duration', motionDuration + 'ms');
                    void txt.offsetWidth; // Restart selected animation for the next lyric slide.
                    txt.classList.add('wp-worship-' + motionPreset);
                }

                autoFitText(); 
            }
        } else if (mode === 'stage') {
            const txtCurr = document.getElementById('stage-curr');
            const txtNext = document.getElementById('stage-next');
            const stageReference = document.getElementById('stage-reference');
            const stageNextReference = document.getElementById('stage-next-reference');
            const stageWrapper = document.getElementById('stage-view');
            const currContainer = document.getElementById('stage-curr-container');
            const nextContainer = document.getElementById('stage-next-container');
            const stageImg = document.getElementById('stage-img');
            const stageWartaOverlay = document.getElementById('stage-warta-overlay');

            if(!txtCurr || !txtNext || !stageWrapper || !currContainer || !nextContainer) return;

            if (stageImg) stageImg.classList.add('hidden');
            if (stageWartaOverlay) {
                stageWartaOverlay.classList.add('hidden');
                stageWartaOverlay.replaceChildren();
            }
            txtCurr.setAttribute('data-base-font', data.fontStage || '12');
            txtNext.setAttribute('data-base-font', '5.5');

            const setStageReference = (element, value) => {
                if (!element) return;
                const cleanValue = String(value || '').trim();
                element.textContent = cleanValue;
                element.classList.toggle('hidden', !cleanValue);
            };

            const clearStageReferences = () => {
                setStageReference(stageReference, '');
                setStageReference(stageNextReference, '');
            };

            const setStageFullScreen = (enabled) => {
                if (enabled) {
                    nextContainer.classList.add('hidden');
                    nextContainer.classList.remove('flex');
                    currContainer.classList.remove('h-[68%]', 'border-b');
                    currContainer.classList.add('h-full');
                } else {
                    nextContainer.classList.remove('hidden');
                    nextContainer.classList.add('flex');
                    currContainer.classList.remove('h-full');
                    currContainer.classList.add('h-[68%]', 'border-b');
                }
            };

            // Aksi global harus diproses sebelum konten slide.
            if (states.black) {
                txtCurr.textContent = '';
                txtNext.textContent = '';
                clearStageReferences();
                setStageFullScreen(true);
                applyLiveBackgroundStyles(stageWrapper, { type: 'color', value: '#000000' });
            } else if (states.logo) {
                txtCurr.textContent = '';
                txtNext.textContent = '';
                clearStageReferences();
                setStageFullScreen(true);
                applyLiveBackgroundStyles(stageWrapper, { type: 'color', value: '#111827' });
            } else if (states.clear) {
                // Inti perbaikan: current dan next dikosongkan, panel next disembunyikan,
                // sedangkan kamera/background tetap aktif tanpa ditimpa teks.
                txtCurr.textContent = '';
                txtNext.textContent = '';
                clearStageReferences();
                setStageFullScreen(true);
                applyLiveBackgroundStyles(stageWrapper, data.bg || { type: 'color', value: '#000000' });
            } else if (data.currentMode === 'sermon' && data.sermonDisplayCleared) {
                // Tidak menghapus slide atau mengaktifkan Clear Text global.
                txtCurr.textContent = '';
                txtNext.textContent = '';
                clearStageReferences();
                setStageFullScreen(true);
                applyLiveBackgroundStyles(stageWrapper, data.bg || { type: 'color', value: '#000000' });
            } else if (data.currentMode === 'sermon' && data.sermonImage) {
                txtCurr.textContent = '';
                txtNext.textContent = '';
                clearStageReferences();
                setStageFullScreen(true);
                if (stageImg) {
                    stageImg.src = data.sermonImage;
                    stageImg.classList.remove('hidden');
                }
                applyLiveBackgroundStyles(stageWrapper, data.bg || { type: 'color', value: '#000000' });
            } else {
                if (data.currentMode === 'warta' && data.currentWartaPage) {
                    txtCurr.textContent = '';
                    renderWartaPage(stageWartaOverlay, data.currentWartaPage);
                    if (stageWartaOverlay) stageWartaOverlay.classList.remove('hidden');
                    txtNext.textContent = '';
                    clearStageReferences();
                    setStageFullScreen(true);
                } else {
                    txtCurr.textContent = data.currentText || '';
                    setStageReference(stageReference, data.currentMode === 'bible' ? data.currentReference : '');
                    setStageReference(stageNextReference, data.currentMode === 'bible' ? data.nextReference : '');

                    if (data.bg && data.bg.type === 'camera') {
                        txtNext.textContent = '';
                        setStageReference(stageNextReference, '');
                        setStageFullScreen(true);
                    } else {
                        setStageFullScreen(false);
                        txtNext.textContent = data.nextText ? "SELANJUTNYA:\n" + data.nextText : "SELANJUTNYA: (Selesai/Habis)";
                    }
                }

                applyLiveBackgroundStyles(stageWrapper, data.bg || { type: 'color', value: '#000000' });
            }

            autoFitText();
        }
    }

    if (mode === 'obs' && isPublicObsOverlayView()) {
        const token = getPublicObsTokenFromUrl();
        setObsDebugStatus(`OBS: menghubungkan token ${token.slice(0, 8)}…`);

        initPublicObsFirebase().then(database => {
            if (publicObsOverlayReadRef) publicObsOverlayReadRef.off();
            if (publicObsConnectionRef) publicObsConnectionRef.off();

            publicObsConnectionRef = database.ref('.info/connected');
            publicObsConnectionRef.on('value', snapshot => {
                const connected = snapshot.val() === true;
                setObsDebugStatus(
                    connected ? 'OBS: Firebase terhubung; menunggu state operator…' : 'OBS: koneksi Firebase terputus/menghubungkan ulang…',
                    connected
                );
            });

            publicObsOverlayReadRef = database.ref(`public_overlays/${token}/state`);
            publicObsOverlayReadRef.on('value', snapshot => {
                if (!snapshot.exists()) {
                    setObsDebugStatus('OBS: token valid, tetapi belum ada state. Klik satu slide/lirik pada operator.', false);
                    return;
                }

                const state = snapshot.val();
                processIncomingState(state);
                const preview = String(state.currentText || '').replace(/\s+/g, ' ').slice(0, 70);
                setObsDebugStatus(
                    `OBS: state diterima (${state.currentMode || 'tanpa mode'})\n${preview || '[teks kosong / CLEAR aktif]'}`,
                    true
                );
            }, error => {
                console.error('Overlay OBS gagal membaca state publik.', error);
                setObsDebugStatus(`OBS: Firebase menolak pembacaan — ${error.code || error.message}`, false);
            });
        }).catch(error => {
            console.error('Firebase overlay OBS gagal diinisialisasi.', error);
            setObsDebugStatus(`OBS: Firebase SDK gagal — ${error.message}`, false);
        });
    }

    // Output publik bertoken sengaja hanya memakai Firebase. Fallback lokal sebelumnya
    // dapat membuat sebagian teks muncul sesekali dan menyamarkan kegagalan koneksi cloud.
    if (!isPublicObsOverlayView() && typeof BroadcastChannel !== 'undefined') {
        const clientChan = new BroadcastChannel('webpresenter_pro_local_sync');
        clientChan.onmessage = (e) => {
            processIncomingState(e.data);
        };
    }

    // Jendela output lokal dan OBS publik mendaftar ke Peer master yang sama.
    // ID master juga dikirim melalui Firebase untuk OBS/browser yang tidak memiliki window.opener.
    const openerMasterId = window.opener ? window.opener.webPresenterPeerId : '';
    if (openerMasterId) connectOutputCameraPeer(mode, openerMasterId);

}

function autoFitText() {
    const ids = ['jemaat-text', 'stage-curr', 'stage-next', 'obs-text'];

    ids.forEach(id => {
        const txt = document.getElementById(id);
        if (!txt) return; 

        let baseFontAttr = txt.getAttribute('data-base-font');
        let maxFont = baseFontAttr ? parseFloat(baseFontAttr) : 10;
        let currentSize = maxFont;
        txt.style.fontSize = currentSize + 'vh';

        let parentHeight = txt.parentElement.clientHeight || window.innerHeight;
        let parentWidth = txt.parentElement.clientWidth || window.innerWidth;

        let targetHeight = parentHeight * 0.85; 
        let targetWidth = parentWidth * 0.92;

        if (id === 'jemaat-text') {
            const reference = document.getElementById('jemaat-reference');
            if (reference && !reference.classList.contains('hidden')) {
                targetHeight = parentHeight * 0.72;
            }
            while (txt.scrollHeight > targetHeight && currentSize > 4) {
                currentSize -= 0.1;
                txt.style.fontSize = currentSize + 'vh';
            }
        } 
        else if (id === 'stage-curr' || id === 'stage-next') {
            const referenceId = id === 'stage-curr' ? 'stage-reference' : 'stage-next-reference';
            const reference = document.getElementById(referenceId);
            if (reference && !reference.classList.contains('hidden')) {
                targetHeight = Math.max(parentHeight * 0.55, parentHeight - reference.offsetHeight - 32);
            }
            let minFloor = (id === 'stage-curr') ? 5.5 : 3.8;
            while (txt.scrollHeight > targetHeight && currentSize > minFloor) {
                currentSize -= 0.1;
                txt.style.fontSize = currentSize + 'vh';
            }
        }
        else {
            while ((txt.scrollHeight > targetHeight || txt.scrollWidth > targetWidth) && currentSize > 2) {
                currentSize -= 0.1;
                txt.style.fontSize = currentSize + 'vh';
            }
        }
    });
}



// Keyboard shortcuts and responsive text fitting for presentation/output views.

window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
        return;
    }

    if (new URLSearchParams(window.location.search).get('remote') === '1') {
        if (e.key === 'ArrowDown' || e.key === ' ' || e.key === 'PageDown') {
            e.preventDefault();
            sendCloudRemoteCommand('nav', { direction: 'down' });
        } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
            e.preventDefault();
            sendCloudRemoteCommand('nav', { direction: 'up' });
        } else if (e.key.toLowerCase() === 'c') {
            sendCloudRemoteCommand('toggle', { target: 'clear' });
        } else if (e.key.toLowerCase() === 'b') {
            sendCloudRemoteCommand('toggle', { target: 'black' });
        } else if (e.key.toLowerCase() === 'l') {
            sendCloudRemoteCommand('toggle', { target: 'logo' });
        } else if (e.key.toLowerCase() === 'k') {
            sendCloudRemoteCommand('camera');
        }
        return;
    }

    if (e.key === 'ArrowDown' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        navigateSlide('down');
    } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        navigateSlide('up');
    } else if (e.key.toLowerCase() === 'c') {
        toggleAction('clear');
    } else if (e.key.toLowerCase() === 'b') {
        toggleAction('black');
    } else if (e.key.toLowerCase() === 'l') {
        toggleAction('logo');
    } else if (e.key.toLowerCase() === 'k' && typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        toggleLiveCamera();
    }
});

window.addEventListener('resize', () => { autoFitText(); });

