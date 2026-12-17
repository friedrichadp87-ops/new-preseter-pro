/* WebPresenter Pro — GKIN HUB authentication, Firebase access, and login UI. */

document.addEventListener("DOMContentLoaded", () => {
        // Overlay OBS publik tidak memerlukan Firebase Auth/persistence. OBS memakai
        // koneksi database publik bertoken agar tetap stabil pada browser internal CEF.
        if (isPublicObsOverlayView()) initPublicObsFirebase().catch(() => {});
        else initFirebase().catch(() => {});
        if (new URLSearchParams(window.location.search).get('launch') === 'gkinhub') {
            showAuthStatus('Anda diarahkan dari GKIN HUB. Masuk dengan email/password atau ID/PIN GKIN HUB yang sama.', 'sky');
        }

        const btnCancel = document.getElementById('confirm-modal-btn-cancel');
        const btnYes = document.getElementById('confirm-modal-btn-yes');
        const modal = document.getElementById('confirm-modal');
        const screenPickerModal = document.getElementById('screen-picker-modal');

        if (screenPickerModal) {
            screenPickerModal.addEventListener('click', event => {
                if (event.target === screenPickerModal) closeScreenPickerModal();
            });
        }

        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && screenPickerModal && !screenPickerModal.classList.contains('hidden')) {
                closeScreenPickerModal();
            }
        });

        if (btnCancel && btnYes) {
            btnCancel.onclick = () => {
                if (modal) modal.classList.add('hidden');
                if (confirmPromiseResolver) confirmPromiseResolver(false);
            };
            btnYes.onclick = () => {
                if (modal) modal.classList.add('hidden');
                if (confirmPromiseResolver) confirmPromiseResolver(true);
            };
        }
    });

    // --- FIREBASE AUTHENTICATION & REALTIME DATABASE (CLOUD-FIRST) ---
    function isOutputView() {
        return new URLSearchParams(window.location.search).has('view');
    }

    function getPublicObsTokenFromUrl() {
        const params = new URLSearchParams(window.location.search);
        const token = String(params.get('overlay') || '').trim();
        return OBS_OVERLAY_TOKEN_REGEX.test(token) ? token : '';
    }

    function isPublicObsOverlayView() {
        const params = new URLSearchParams(window.location.search);
        return params.get('view') === 'obs' && Boolean(getPublicObsTokenFromUrl());
    }

    function generateObsOverlayToken() {
        if (window.crypto && crypto.getRandomValues) {
            const bytes = new Uint8Array(32);
            crypto.getRandomValues(bytes);
            let binary = '';
            bytes.forEach(byte => { binary += String.fromCharCode(byte); });
            return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
        }
        return `obs_${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
    }

    function canManageSharedLibrary() {
        return Boolean(
            firebaseActive && currentUser && currentGkinhubProfile &&
            gkinhubUserHasPermission(currentGkinhubProfile, 'presenter.library.manage')
        );
    }

    // Semua akun aktif yang memang diberi akses WebPresenter boleh MENAMBAH lagu baru.
    // Pengubahan atau penghapusan lagu yang sudah ada tetap khusus pengelola perpustakaan.
    function canUploadSharedSongs() {
        if (firebaseActive && currentUser) {
            return Boolean(
                currentGkinhubProfile &&
                gkinhubUserHasPermission(currentGkinhubProfile, 'webpresenter.access')
            );
        }
        return !firebaseActive && userLoggedIn && !currentUser;
    }

    function requireSharedSongUploader() {
        if (canUploadSharedSongs()) return true;
        showToast('Izin Diperlukan', 'Login menggunakan akun gereja yang memiliki akses WebPresenter Pro untuk mengimpor lagu.', 'warning');
        return false;
    }

    // Mode offline tetap dapat menambah dan mengedit data lokal seperti versi lama.
    // Edit/hapus lagu bersama dan penghapusan node cloud tetap memerlukan role cloud manager.
    function canEditSharedLibrary() {
        return canManageSharedLibrary() || (!firebaseActive && userLoggedIn && !currentUser);
    }

    function requireSharedLibraryManager() {
        if (canManageSharedLibrary()) return true;
        showToast('Izin Diperlukan', 'Akun ini hanya dapat membaca Bank Lagu dan Alkitab bersama. Minta Administrator memberi izin "Kelola Perpustakaan Lagu & Alkitab" di GKIN HUB.', 'warning');
        return false;
    }

    function requireSharedLibraryEditor() {
        if (canEditSharedLibrary()) return true;
        return requireSharedLibraryManager();
    }

    function applySharedLibraryPermissionUI() {
        const canManage = canManageSharedLibrary();
        const canEdit = canEditSharedLibrary();
        document.querySelectorAll('[data-library-admin-only]').forEach(element => {
            element.classList.toggle('hidden', !canManage);
        });
        document.querySelectorAll('[data-library-editor-only]').forEach(element => {
            element.classList.toggle('hidden', !canEdit);
        });
        const canUpload = canUploadSharedSongs();
        document.querySelectorAll('[data-library-upload-only]').forEach(element => {
            element.classList.toggle('hidden', !canUpload);
        });
        const note = document.getElementById('shared-library-readonly-note');
        if (note) note.classList.toggle('hidden', canEdit || canUpload || !currentUser);
    }

    function getFirestoreDB() {
        if (typeof firebase === 'undefined' || typeof firebase.firestore !== 'function') {
            throw new Error('Firebase Firestore SDK belum dimuat.');
        }
        return firebase.firestore();
    }

    function getPresenterSettingsRef(uid = currentUser?.uid) {
        if (!uid) throw new Error('UID pengguna belum tersedia.');
        return getFirestoreDB().collection('users').doc(uid)
            .collection(PRESENTER_SETTINGS_SUBCOLLECTION).doc('main');
    }

    function getPresenterPlaylistRef(uid = currentUser?.uid) {
        if (!uid) throw new Error('UID pengguna belum tersedia.');
        return getFirestoreDB().collection('users').doc(uid)
            .collection(PRESENTER_PLAYLIST_SUBCOLLECTION).doc('main');
    }

    // timestampToMillis() sudah didefinisikan di js/state.js agar dipakai semua modul.

    async function ensureObsOverlayToken(user = currentUser) {
        if (!firebaseActive || !user) return '';

        // Selalu baca token milik UID yang sedang aktif. Jangan memakai token global
        // dari sesi sebelumnya ketika akun berganti pada browser/perangkat yang sama.
        const settingsRef = getPresenterSettingsRef(user.uid);
        const settingsSnapshot = await settingsRef.get();
        const settings = settingsSnapshot.exists ? (settingsSnapshot.data() || {}) : {};
        let token = String(settings.obsOverlayToken || '').trim();

        // Baca token lama dari RTDB untuk menjaga URL OBS yang sudah pernah dipasang.
        if (!OBS_OVERLAY_TOKEN_REGEX.test(token)) {
            try {
                const legacyTokenSnapshot = await firebase.database().ref(`users/${user.uid}/settings/obsOverlayToken`).once('value');
                token = String(legacyTokenSnapshot.val() || '').trim();
            } catch (error) {
                console.warn('Token OBS lama tidak dapat dibaca; token baru akan dibuat.', error);
            }
        }

        if (!OBS_OVERLAY_TOKEN_REGEX.test(token)) token = generateObsOverlayToken();
        await settingsRef.set({ obsOverlayToken: token, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
        obsOverlayToken = token;
        refreshObsLinkUi();
        return token;
    }
function getObsBrowserSourceUrl() {
    if (!OBS_OVERLAY_TOKEN_REGEX.test(obsOverlayToken)) return '';

    // Menggunakan tampilan OBS bawaan dari file utama
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('view', 'obs');
    url.searchParams.set('overlay', obsOverlayToken);
    return url.toString();
}

    function refreshObsLinkUi() {
        const obsContainer = document.getElementById('obs-link-container');
        const obsUrlInput = document.getElementById('obs-url-input');
        if (!obsContainer || !obsUrlInput || isOutputView()) return;

        const isRunningOnServer = window.location.protocol === 'http:' || window.location.protocol === 'https:';
        const url = isRunningOnServer ? getObsBrowserSourceUrl() : '';
        obsUrlInput.value = url;
        obsContainer.classList.toggle('hidden', !url);
    }

function getFriendlyAuthError(error) {
        const code = error?.code || '';
        const messages = {
            'auth/invalid-email': 'Format alamat email tidak valid.',
            'auth/invalid-credential': 'Email/ID Pengguna atau password/PIN tidak cocok. Gunakan akun yang sama seperti GKIN HUB.',
            'auth/user-not-found': 'Akun tidak ditemukan di Firebase Authentication.',
            'auth/wrong-password': 'Kata sandi salah.',
            'auth/user-disabled': 'Akun ini telah dinonaktifkan.',
            'auth/too-many-requests': 'Percobaan login terlalu banyak. Coba kembali beberapa saat lagi.',
            'auth/network-request-failed': 'Koneksi ke Firebase gagal. Periksa internet, firewall, dan pemblokir jaringan.',
            'auth/operation-not-allowed': 'Metode login ini belum diaktifkan pada Firebase Authentication.',
            'auth/unauthorized-domain': 'Domain aplikasi belum masuk daftar Authorized domains Firebase.',
            'auth/popup-blocked': 'Popup login diblokir oleh browser.',
            'auth/popup-closed-by-user': 'Jendela login Google ditutup sebelum proses selesai.',
            'staff/id-not-found': 'ID Pengguna tidak ditemukan.',
            'staff/account-disabled': 'Akun staf tidak aktif. Hubungi Administrator gereja.'
        };
        return messages[code] || error?.message || 'Terjadi kesalahan autentikasi yang tidak diketahui.';
    }

    function setAuthRequestState(isBusy) {
        authRequestInProgress = isBusy;
        const button = document.getElementById('auth-submit-btn');
        const text = document.getElementById('auth-btn-text');
        if (!button || !text) return;
        button.disabled = isBusy;
        button.classList.toggle('opacity-60', isBusy);
        button.classList.toggle('cursor-wait', isBusy);
        if (isBusy) text.textContent = authTab === 'login' ? 'Memproses Login...' : 'Membuat Akun...';
        else text.textContent = authTab === 'login' ? 'Masuk Sekarang' : 'Daftar Akun Baru';
    }

    function getGkinhubFirestore() {
        if (typeof firebase === 'undefined' || typeof firebase.firestore !== 'function') {
            throw new Error('Firebase Firestore SDK belum dimuat. Periksa script firebase-firestore-compat.js.');
        }
        return firebase.firestore();
    }

    function gkinhubStaffPassword(pin) {
        return 'GKINHUB#' + String(pin);
    }

    function gkinhubStaffIndexRef(loginId) {
        return getGkinhubFirestore().collection('staffLoginIndex').doc(String(loginId).trim().toUpperCase());
    }

    function gkinhubUserHasPermission(profile, permissionKey) {
        if (!profile || !permissionKey) return false;
        if (profile.role === 'Administrator') return true;
        const custom = profile.rolePermissions;
        if (custom && Object.prototype.hasOwnProperty.call(custom, permissionKey)) return custom[permissionKey] === true;
        if (profile.presenterAccess === true && permissionKey === 'webpresenter.access') return true;
        if (profile.role === 'Sekretaris') return permissionKey !== 'roles.manage';
        if (profile.role === 'Bendahara') {
            return ['dashboard.view','transactions.view','transactions.create','transactions.edit','transactions.delete','reports.view','warta.view','wartaAI.view'].includes(permissionKey);
        }
        return false;
    }

    async function ensureGkinhubChurchProfile(user, providerId) {
        if (!user || !user.uid) throw new Error('Firebase tidak mengembalikan identitas pengguna.');
        const db = getGkinhubFirestore();
        const userRef = db.collection('users').doc(user.uid);
        const existing = await userRef.get();
        if (existing.exists) {
            const profile = existing.data() || {};
            if (!profile.gerejaId) throw new Error('Profil GKIN HUB ditemukan tetapi belum memiliki gerejaId. Hubungi Administrator gereja.');
            if (profile.status && profile.status !== 'Aktif') throw new Error('Akun GKIN HUB tidak aktif. Hubungi Administrator gereja.');
            return profile;
        }

        // Kompatibilitas akun WebPresenter lama: gunakan nama gereja lama bila tersedia.
        let legacyChurchName = '';
        try {
            const legacySnapshot = await firebase.database().ref(`users/${user.uid}`).once('value');
            const legacy = legacySnapshot.val() || {};
            legacyChurchName = legacy.profile?.churchName || legacy.settings?.churchName || '';
        } catch (error) {
            console.warn('Profil lama WebPresenter tidak dapat dibaca:', error);
        }
        const promptedChurchName = legacyChurchName || window.prompt(
            'Akun Firebase berhasil masuk. Untuk menghubungkan akun ke GKIN HUB, masukkan nama gereja. Jika Anda staf dari gereja yang sudah terdaftar, batalkan dan minta Administrator membuatkan ID staf.'
        );
        if (!promptedChurchName || !String(promptedChurchName).trim()) {
            try { await firebase.auth().signOut(); } catch (_) {}
            const cancelled = new Error('Pembuatan profil GKIN HUB dibatalkan.');
            cancelled.code = 'gkinhub/profile-setup-cancelled';
            throw cancelled;
        }
        const secretaryName = window.prompt('Nama lengkap Sekretaris / Administrator:', user.displayName || 'Sekretaris') || user.displayName || 'Sekretaris';
        const gerejaId = 'GKR-' + user.uid.slice(0, 10).toUpperCase();
        const batch = db.batch();
        batch.set(db.collection('churches').doc(gerejaId), {
            gerejaId,
            namaGereja: String(promptedChurchName).trim(),
            ownerUid: user.uid,
            status: 'Aktif',
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        batch.set(userRef, {
            id: user.uid,
            uid: user.uid,
            email: user.email || '',
            nama: String(secretaryName).trim(),
            gerejaId,
            role: 'Administrator',
            jabatan: 'Sekretaris',
            status: 'Aktif',
            provider: providerId || 'firebase',
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        await batch.commit();
        const profileSnapshot = await userRef.get();
        if (!profileSnapshot.exists) throw new Error('Profil GKIN HUB gagal dibuat.');
        return profileSnapshot.data() || {};
    }

    async function registerGkinhubChurchAccount(email, password, churchName, secretaryName) {
        const existingApp = firebase.apps.find(app => app.name === WEBPRESENTER_REGISTRATION_APP_NAME);
        const secondaryApp = existingApp || firebase.initializeApp(firebaseConfig, WEBPRESENTER_REGISTRATION_APP_NAME);
        const secondaryAuth = secondaryApp.auth();
        const secondaryDb = secondaryApp.firestore();
        let createdUser = null;
        try {
            const credential = await secondaryAuth.createUserWithEmailAndPassword(email, password);
            createdUser = credential.user;
            await createdUser.updateProfile({ displayName: secretaryName });
            const gerejaId = 'GKR-' + createdUser.uid.slice(0, 10).toUpperCase();
            const batch = secondaryDb.batch();
            batch.set(secondaryDb.collection('churches').doc(gerejaId), {
                gerejaId,
                namaGereja: churchName,
                ownerUid: createdUser.uid,
                status: 'Aktif',
                createdAt: firebase.firestore.FieldValue.serverTimestamp()
            });
            batch.set(secondaryDb.collection('users').doc(createdUser.uid), {
                id: createdUser.uid,
                uid: createdUser.uid,
                email,
                nama: secretaryName,
                gerejaId,
                role: 'Administrator',
                jabatan: 'Sekretaris',
                status: 'Aktif',
                provider: 'password',
                createdAt: firebase.firestore.FieldValue.serverTimestamp()
            });
            await batch.commit();
            return gerejaId;
        } catch (error) {
            if (createdUser) {
                try { await createdUser.delete(); } catch (cleanupError) { console.warn('Akun Auth sementara tidak dapat dibersihkan:', cleanupError); }
            }
            throw error;
        } finally {
            try { await secondaryAuth.signOut(); } catch (_) {}
        }
    }

    async function signInGkinhubIdentity(identity, password) {
        const auth = firebase.auth();
        if (identity.includes('@')) {
            const credential = await auth.signInWithEmailAndPassword(identity.toLowerCase(), password);
            if (!credential?.user) throw new Error('Firebase tidak mengembalikan data pengguna.');
            await ensureGkinhubChurchProfile(credential.user, 'password');
            return credential.user;
        }

        const loginId = identity.toUpperCase();
        const indexSnapshot = await gkinhubStaffIndexRef(loginId).get();
        if (!indexSnapshot.exists) throw Object.assign(new Error('ID Pengguna tidak ditemukan.'), { code: 'staff/id-not-found' });
        const indexData = indexSnapshot.data() || {};
        if (indexData.status !== 'Aktif' || !indexData.email || !indexData.uid) {
            throw Object.assign(new Error('Akun staf tidak aktif. Hubungi Administrator gereja.'), { code: 'staff/account-disabled' });
        }
        const credential = await auth.signInWithEmailAndPassword(indexData.email, gkinhubStaffPassword(password));
        const profileSnapshot = await getGkinhubFirestore().collection('users').doc(credential.user.uid).get();
        if (!profileSnapshot.exists) {
            await auth.signOut();
            throw new Error('Profil staf tidak ditemukan. Hubungi Administrator gereja.');
        }
        const profile = profileSnapshot.data() || {};
        if (credential.user.uid !== indexData.uid || profile.gerejaId !== indexData.gerejaId || profile.loginId !== loginId || profile.status !== 'Aktif') {
            await auth.signOut();
            throw new Error('Data akun tidak cocok atau akun sudah dinonaktifkan. Hubungi Administrator gereja.');
        }
        return credential.user;
    }

    async function waitForGkinhubLoginFlow() {
        const deadline = Date.now() + 120000;
        while (accountLoginFlowActive && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 200));
    }

    async function initPublicObsFirebase() {
        if (publicObsFirebaseInitPromise) return publicObsFirebaseInitPromise;

        publicObsFirebaseInitPromise = (async () => {
            if (typeof firebase === 'undefined' || !firebase.initializeApp || !firebase.database) {
                throw new Error('Firebase Database SDK gagal dimuat di OBS. Periksa akses ke gstatic.com.');
            }

            if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
            firebaseActive = true;
            updateConnectionStatusIndicator(true);
            return firebase.database();
        })().catch(error => {
            publicObsFirebaseInitPromise = null;
            throw error;
        });

        return publicObsFirebaseInitPromise;
    }

    async function initFirebase() {
        if (firebaseInitPromise) return firebaseInitPromise;

        firebaseInitPromise = (async () => {
            if (typeof firebase === 'undefined' || !firebase.initializeApp || !firebase.auth || !firebase.database || !firebase.firestore) {
                throw new Error('Firebase SDK (Auth, Realtime Database, atau Firestore) gagal dimuat. Periksa koneksi internet atau script CDN gstatic.com.');
            }

            if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
            const auth = firebase.auth();

            // Pastikan sesi tetap tersedia saat membuka jendela Jemaat, Stage, OBS, dan Remote.
            await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);

            firebaseActive = true;
            updateConnectionStatusIndicator(true);

            if (firebaseAuthUnsubscribe) firebaseAuthUnsubscribe();
            firebaseAuthUnsubscribe = auth.onAuthStateChanged(async user => {
                detachCloudListeners();

                if (user) {
                    await waitForGkinhubLoginFlow();
                    if (!auth.currentUser || auth.currentUser.uid !== user.uid) return;
                    currentUser = user;
                    userLoggedIn = true;
                    activeGerejaId = '';
                    currentGkinhubProfile = null;
                    gkinhubChurchName = '';
                    gkinhubTransactions = [];
                    gkinhubJadwal = [];
                    gkinhubWartaImport = null;
                    gkinhubWartaContent = null;
                    gkinhubFinanceMonth = '';
                    generatedWartaSections = [];
                    generatedWartaPages = [];
                    try {
                        let profileSnapshot = await getGkinhubFirestore().collection('users').doc(user.uid).get();
                        if (!profileSnapshot.exists) {
                            // Kompatibilitas akun WebPresenter lama yang hanya memiliki profil RTDB.
                            const providerId = user.providerData?.[0]?.providerId || 'password';
                            await ensureGkinhubChurchProfile(user, providerId);
                            profileSnapshot = await getGkinhubFirestore().collection('users').doc(user.uid).get();
                        }
                        if (!profileSnapshot.exists) throw new Error('Profil akun belum terdaftar di GKIN HUB. Minta Administrator membuatkan akses atau daftar sebagai gereja/organisasi terlebih dahulu.');
                        const profile = profileSnapshot.data() || {};
                        if (profile.status && profile.status !== 'Aktif') throw new Error('Akun GKIN HUB tidak aktif. Hubungi Administrator gereja.');
                        if (!gkinhubUserHasPermission(profile, 'webpresenter.access')) {
                            throw new Error('Akses WebPresenter Pro belum diberikan oleh Administrator GKIN HUB. Minta Administrator mengaktifkan izin WebPresenter Pro pada role Anda.');
                        }
                        if (profile.gerejaId) {
                            activeGerejaId = profile.gerejaId;
                            currentGkinhubProfile = { uid: user.uid, ...profile };
                            const churchSnapshot = await getGkinhubFirestore().collection('churches').doc(activeGerejaId).get();
                            gkinhubChurchName = churchSnapshot.exists ? (churchSnapshot.data().namaGereja || activeGerejaId) : activeGerejaId;
                        } else if (!profile.presenterAccess) {
                            throw new Error('Profil tidak memiliki identitas gereja/organisasi yang aktif.');
                        } else {
                            currentGkinhubProfile = { uid: user.uid, ...profile };
                            gkinhubChurchName = profile.organizationName || profile.nama || user.displayName || 'Organisasi';
                        }
                    } catch (profileError) {
                        console.error('Profil / izin WebPresenter tidak dapat divalidasi:', profileError);
                        activeGerejaId = '';
                        currentGkinhubProfile = null;
                        gkinhubChurchName = '';
                        userLoggedIn = false;
                        showToast('Akses WebPresenter Ditolak', profileError.message || 'Profil GKIN HUB tidak valid.', 'error');
                        const authScreen = document.getElementById('auth-screen');
                        if (authScreen) authScreen.classList.remove('hidden');
                        try { await auth.signOut(); } catch (_) {}
                        return;
                    }
                    const authScreen = document.getElementById('auth-screen');
                    if (authScreen) authScreen.classList.add('hidden');
                    if (new URLSearchParams(window.location.search).get('launch') === 'gkinhub') {
                        const statusBar = document.getElementById('auth-status-bar');
                        if (statusBar && !currentGkinhubProfile) showAuthStatus('Akses dari GKIN HUB terdeteksi. Masuk menggunakan akun GKIN HUB yang sama.', 'sky');
                    }
                    applySharedLibraryPermissionUI();
                    const activeUserName = document.getElementById('active-user-name');
                    if (activeUserName) activeUserName.textContent = currentGkinhubProfile?.nama || user.email || user.displayName || 'Firebase User';
                    const accountStatus = document.getElementById('firebase-account-status');
                    if (accountStatus) {
                        accountStatus.className = 'mt-2 text-[10px] text-emerald-400';
                        accountStatus.textContent = `Cloud aktif · ${gkinhubChurchName || 'Organisasi'} · ${user.email || user.uid}`;
                    }

                    // Sinkronisasi Bank Lagu dimulai segera setelah profil dan izin akun
                    // tervalidasi. Kegagalan pengaturan OBS tidak boleh membuat Bank Lagu kosong.
                    if (!isOutputView()) {
                        try {
                            startCloudDataSync();
                        } catch (syncStartError) {
                            setSharedSongsLoadError(syncStartError);
                        }
                    }

                    try {
                        await ensureUserDefaults(user);
                        await ensureObsOverlayToken(user);
                        if (isOutputView()) {
                            if (!isPublicObsOverlayView()) listenToCloudLiveState();
                        } else if (canManageSharedLibrary()) {
                            await migrateLegacyRtdbDataToFirestore(user);
                            await migrateLegacyBrowserDataToCloud(user);
                            await migrateUserSongsToSharedCloud(user);
                            await migrateLocalBiblesToSharedCloud(user);
                        }
                    } catch (error) {
                        // Login tetap sah meskipun rules database menolak proses sinkronisasi.
                        console.error('Login berhasil, tetapi data cloud gagal disiapkan.', error);
                        showToast('Sinkronisasi Cloud', `Login berhasil, tetapi data gagal dimuat: ${error.message}`, 'error');
                    }
                    const query = new URLSearchParams(window.location.search);

                    // Multi-Device Remote memakai dashboard Operator yang sama;
                    // seluruh handler tombol akan meneruskan perintah ke PC Master.
                    if (query.get('multiRemote') === '1') {
                        if (typeof enterAppMode === 'function') enterAppMode('operator');
                    } else if (query.get('remote') === '1') {
                        // Tautan Remote lama diarahkan ke Multi-Device; jangan aktifkan rooms/{uid}/remote.
                        query.delete('remote');
                        query.set('multiRemote', '1');
                        window.location.replace(window.location.pathname + '?' + query.toString());
                        return;
                    } else if (!isOutputView() && !currentAppAccessMode) {
                        showAppModeSelection();
                    }
                } else {
                    if (typeof stopRemoteCloudControl === 'function') {
                        stopRemoteCloudControl();
                    }
                    if (typeof stopWppMultiDeviceEngine === 'function') stopWppMultiDeviceEngine();
                    currentUser = null;
                    userLoggedIn = false;
                    obsOverlayToken = '';
                    activeGerejaId = '';
                    currentGkinhubProfile = null;
                    gkinhubChurchName = '';
                    applySharedLibraryPermissionUI();
                    currentAppAccessMode = '';
                    hideAppModeLayers();
                    songBank = {};
                    songPlaylist = [];
                    songBankSyncStatus = 'idle';
                    songBankSyncError = '';
                    renderSongList();
                    renderPlaylist();
                    const authScreen = document.getElementById('auth-screen');
                    if (authScreen) authScreen.classList.remove('hidden');
                }
            }, error => {
                console.error('Listener autentikasi gagal.', error);
                showAuthStatus(`Status autentikasi gagal: ${getFriendlyAuthError(error)}`, 'rose');
            });
        })().catch(error => {
            firebaseActive = false;
            firebaseInitPromise = null;
            console.error('Gagal menginisialisasi Firebase.', error);
            showAuthStatus(`Firebase gagal diinisialisasi: ${error.message}`, 'rose');
            updateConnectionStatusIndicator(false);
            throw error;
        });

        return firebaseInitPromise;
    }

function setAuthTab(tab) {
        authTab = tab;
        const btnLogin = document.getElementById('tab-btn-login');
        const btnRegister = document.getElementById('tab-btn-register');
        const submitBtnText = document.getElementById('auth-btn-text');
        const regFields = document.getElementById('register-only-fields');
        const identityLabel = document.getElementById('auth-identity-label');
        const identityInput = document.getElementById('auth-email');
        const passwordInput = document.getElementById('auth-password');
        const googleLoginGroup = document.getElementById('auth-google-login');

        if (tab === 'login') {
            if (googleLoginGroup) googleLoginGroup.classList.remove('hidden');
            if (identityLabel) identityLabel.textContent = 'ID Pengguna / Email';
            if (identityInput) { identityInput.type = 'text'; identityInput.placeholder = 'Contoh: SKRT01 atau email@gereja.com'; identityInput.autocomplete = 'username'; }
            if (passwordInput) { passwordInput.placeholder = 'Masukkan PIN atau password'; passwordInput.autocomplete = 'current-password'; }
            btnLogin.className = 'py-2 rounded-md font-semibold transition text-sky-400 bg-gray-900 border border-gray-800';
            btnRegister.className = 'py-2 rounded-md font-semibold transition text-gray-400 hover:text-white';
            submitBtnText.textContent = 'Masuk Sekarang';
            regFields.classList.add('hidden');
        } else {
            if (googleLoginGroup) googleLoginGroup.classList.add('hidden');
            if (identityLabel) identityLabel.textContent = 'Email Sekretaris / Administrator';
            if (identityInput) { identityInput.type = 'email'; identityInput.placeholder = 'email@gereja.com'; identityInput.autocomplete = 'email'; }
            if (passwordInput) { passwordInput.placeholder = 'Buat password minimal 6 karakter'; passwordInput.autocomplete = 'new-password'; }
            btnLogin.className = 'py-2 rounded-md font-semibold transition text-gray-400 hover:text-white';
            btnRegister.className = 'py-2 rounded-md font-semibold transition text-sky-400 bg-gray-900 border border-gray-800';
            submitBtnText.textContent = 'Daftar Akun Gereja';
            regFields.classList.remove('hidden');
        }
    }

    async function handleAuthSubmit(event) {
        event.preventDefault();
        if (authRequestInProgress) return;

        const identityInput = document.getElementById('auth-email').value.trim();
        const password = document.getElementById('auth-password').value;
        const churchNameInput = document.getElementById('auth-church').value.trim();
        const secretaryName = document.getElementById('auth-secretary').value.trim();

        try {
            setAuthRequestState(true);
            showAuthStatus('Menyiapkan koneksi Firebase...', 'sky');
            await initFirebase();

            if (authTab === 'register') {
                const email = identityInput.toLowerCase();
                if (!churchNameInput || !secretaryName || !email.includes('@')) {
                    throw new Error('Lengkapi nama gereja, nama Sekretaris / Administrator, dan email yang valid.');
                }
                if (String(password).length < 6) throw new Error('Password email minimal 6 karakter.');
                const gerejaId = await registerGkinhubChurchAccount(email, password, churchNameInput, secretaryName);
                showAuthStatus(`Pendaftaran GKIN HUB berhasil (${gerejaId}). Silakan masuk menggunakan email dan password yang didaftarkan.`, 'green');
                document.getElementById('auth-email').value = email;
                document.getElementById('auth-password').value = '';
                setAuthTab('login');
                return;
            }

            accountLoginFlowActive = true;
            await signInGkinhubIdentity(identityInput, password);
            showAuthStatus('Login berhasil. Memuat profil gereja dan hak akses...', 'green');
        } catch (error) {
            console.error('Autentikasi GKIN HUB gagal:', error);
            if (error.code !== 'gkinhub/profile-setup-cancelled') {
                const messages = {
                    'auth/invalid-credential': 'Email/ID atau password/PIN tidak cocok. Gunakan akun GKIN HUB yang sama.',
                    'auth/wrong-password': 'Password atau PIN tidak sesuai.',
                    'auth/user-not-found': 'Akun tidak ditemukan di Firebase Authentication.',
                    'auth/invalid-email': 'Format email tidak valid.',
                    'auth/too-many-requests': 'Terlalu banyak percobaan. Silakan coba kembali nanti.',
                    'staff/id-not-found': 'ID Pengguna tidak ditemukan. Periksa kembali ID yang dimasukkan.',
                    'staff/account-disabled': 'Akun staf tidak aktif. Hubungi Administrator gereja.'
                };
                showAuthStatus(messages[error.code] || error.message || 'Login gagal. Periksa kembali identitas dan PIN/password.', 'rose');
            }
        } finally {
            accountLoginFlowActive = false;
            setAuthRequestState(false);
        }
    }


    async function resetPassword() {
        const emailInput = document.getElementById('auth-email');
        const email = emailInput ? emailInput.value.trim() : '';

        if (!email || !email.includes('@')) {
            showToast(
                'Email Dibutuhkan',
                'Masukkan alamat email akun gereja (bukan ID staf) untuk reset password.',
                'warning'
            );
            return;
        }

        try {
            await initFirebase();

            await firebase.auth().sendPasswordResetEmail(email);

            showAuthStatus(
                'Link reset kata sandi telah dikirim ke email Anda.',
                'green'
            );

            showToast(
                'Email Reset Terkirim',
                'Silakan cek inbox email untuk membuat kata sandi baru.',
                'success'
            );

        } catch (error) {
            console.error('Reset password gagal.', error);

            showAuthStatus(
                `Reset password gagal: ${getFriendlyAuthError(error)}`,
                'rose'
            );

            showToast(
                'Reset Password Gagal',
                getFriendlyAuthError(error),
                'error'
            );
        }
    }

    async function signInWithGoogle() {
        if (authRequestInProgress) return;
        try {
            setAuthRequestState(true);
            accountLoginFlowActive = true;
            showAuthStatus('Menyiapkan login Google...', 'sky');
            await initFirebase();

            if (!['http:', 'https:'].includes(window.location.protocol)) {
                throw Object.assign(new Error('Login Google harus dijalankan melalui HTTP atau HTTPS, bukan file HTML yang dibuka langsung.'), { code: 'auth/unauthorized-domain' });
            }

            const provider = new firebase.auth.GoogleAuthProvider();
            provider.setCustomParameters({ prompt: 'select_account' });
            const credential = await firebase.auth().signInWithPopup(provider);
            if (!credential?.user) throw new Error('Firebase tidak mengembalikan data pengguna.');
            await ensureGkinhubChurchProfile(credential.user, 'google.com');
            showAuthStatus('Login Google berhasil. Profil GKIN HUB terhubung.', 'green');
        } catch (error) {
            console.error('Login Google GKIN HUB gagal.', error);
            if (error.code !== 'gkinhub/profile-setup-cancelled') showAuthStatus(`Login Google gagal: ${getFriendlyAuthError(error)}`, 'rose');
        } finally {
            accountLoginFlowActive = false;
            setAuthRequestState(false);
        }
    }

    function showAuthStatus(msg, color) {
        const bar = document.getElementById('auth-status-bar');
        if (!bar) return;
        bar.classList.remove('hidden', 'bg-sky-950', 'border-sky-850', 'text-sky-400', 'bg-green-950', 'border-green-850', 'text-green-400', 'bg-rose-950', 'border-rose-850', 'text-rose-400', 'bg-amber-950', 'border-amber-850', 'text-amber-400');
        if (color === 'sky') bar.className = 'mt-4 p-3 rounded-lg border text-center font-medium bg-sky-950 border-sky-850 text-sky-400';
        if (color === 'green') bar.className = 'mt-4 p-3 rounded-lg border text-center font-medium bg-green-950 border-green-850 text-green-400';
        if (color === 'rose') bar.className = 'mt-4 p-3 rounded-lg border text-center font-medium bg-rose-950 border-rose-850 text-rose-400';
        if (color === 'amber') bar.className = 'mt-4 p-3 rounded-lg border text-center font-medium bg-amber-950 border-amber-850 text-amber-400';
        bar.textContent = msg;
        bar.classList.remove('hidden');
    }

    function bypassAuth() {
        currentUser = null;
        userLoggedIn = true;
        songBank = {};
        songPlaylist = [];
        songBankSyncStatus = 'idle';
        songBankSyncError = '';
        document.getElementById('auth-screen').classList.add('hidden');
        document.getElementById('active-user-name').textContent = 'Offline Session';
        updateConnectionStatusIndicator(false);
        applySharedLibraryPermissionUI();
        renderSongList();
        renderPlaylist();
        showToast('Mode Offline', 'Data teks hanya tersedia selama halaman ini terbuka dan tidak disimpan.', 'warning');
        showAppModeSelection();
    }

    async function signOutUser() {
        // Tutup lease Master sebelum Authentication dilepas agar status sesi bersih.
        if (typeof wppStopMasterSession === 'function' && wppIsMaster) await wppStopMasterSession();
        if (typeof stopWppMultiDeviceEngine === 'function') stopWppMultiDeviceEngine();
        document.body.classList.remove('wpp-remote-operator-mode');
        currentAppAccessMode = '';
        hideAppModeLayers();
        detachCloudListeners();
        if (firebaseActive && firebase.auth().currentUser) {
            await firebase.auth().signOut();
        }
        location.reload();
    }