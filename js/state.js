/* WebPresenter Pro — variabel global dan state bersama. Skrip klasik berurutan. */

    // --- VARIABEL & STATE UTAMA ---
    const dbName = "BiblePresenterDB";
    const BIBLE_DB_VERSION = 2;
    const BIBLE_TRANSLATIONS_STORE = "bible_translations";
    // Data permanen dipindahkan ke Firestore. Nama RTDB lama dipertahankan
    // hanya sebagai sumber migrasi; tidak digunakan untuk penyimpanan baru.
    const LEGACY_SHARED_SONGS_PATH = "shared_songs";
    const LEGACY_SHARED_BIBLES_META_PATH = "shared_bibles_meta";
    const LEGACY_SHARED_BIBLES_DATA_PATH = "shared_bibles_data";
    const PRESENTER_SONGS_COLLECTION = "presenterSongs";
    const PRESENTER_BIBLES_COLLECTION = "presenterBibleTranslations";
    const PRESENTER_BIBLE_CHUNK_SIZE = 200;
    const PRESENTER_SETTINGS_SUBCOLLECTION = "presenterSettings";
    const PRESENTER_PLAYLIST_SUBCOLLECTION = "presenterPlaylists";
    let bibleDb = null;
    let bibleTranslations = [];
    let bibleTranslationLoadToken = 0;
    let activeBibleTranslationId = localStorage.getItem('activeBibleTranslationId') || '';
    let activeBibleMeta = null;

    // Source of truth data permanen sekarang Firestore.
    // State berikut hanya cache memori untuk proses presentasi selama halaman berjalan.
    let songBank = {};
    let songPlaylist = [];
    // Status pemuatan Bank Lagu bersama dari Firestore.
    let songBankSyncStatus = 'idle'; // idle | loading | ready | empty | error
    let songBankSyncError = '';
    
    let activeSlides = [];
    let activeSlideIndex = -1;
    let currentMode = '';
    let activeSongTitle = ''; // Melacak lagu yang sedang tampil agar hasil edit langsung memperbarui slide aktif.
    
    let fontSizeJemaat = '7';
    let fontSizeStage = '12';
    let currentChurchName = 'WEBPRESENTER';

    // Worship Motion Effects: safe, light animation limited to the congregation lyrics display.
    let worshipMotionEnabled = true;
    let worshipMotionPreset = 'cinematic';
    let worshipMotionTarget = 'jemaat';
    let worshipMotionDuration = 750;
    let worshipMotionTrigger = 'every-slide';
    let worshipMotionConfigOpen = false;
    
    // Background/media masih lokal pada fase 1; akan dipindahkan ke Cloud Storage pada fase berikutnya.
    let configBg = JSON.parse(localStorage.getItem('configBg')) || { type: 'color', value: '#030712' };
    let actionStates = { clear: false, black: false, logo: false };
    // Status Clear khusus gambar PPT khotbah. Sengaja dipisahkan dari actionStates.clear.
    let sermonDisplayCleared = false;
    let lastBroadcastAt = 0; // Menjaga urutan state agar pesan lama tidak menimpa perintah Clear terbaru.

    let isCameraLive = false;
    let savedBg = { type: 'color', value: '#030712' };
    let savedCameraActionStates = null;

    // Kamera ditangkap hanya oleh komputer Operator/master.
    // Output Jemaat/Stage/OBS menerima stream ini melalui PeerJS/WebRTC.
    let cameraStream = null;
    let cameraMediaConnections = {};
    let registeredOutputPeers = {};
    let outputMediaPeer = null;
    let outputMediaDataConnection = null;
    let outputMediaCall = null;
    let outputViewMode = '';
    let outputMasterPeerId = '';
    let outputCurrentBackground = null;

    let myPeerId = '';
    let peer = null;
    let conn = null;
    let remoteConn = null;

    // Identitas perangkat tetap digunakan untuk membedakan komputer operator dan remote.
    const REMOTE_DEVICE_ID_KEY = 'webpresenterRemoteDeviceId';
    const remoteDeviceId = localStorage.getItem(REMOTE_DEVICE_ID_KEY) ||
        (window.crypto && crypto.randomUUID ? crypto.randomUUID() : `device-${Date.now()}-${Math.random().toString(16).slice(2)}`);
    localStorage.setItem(REMOTE_DEVICE_ID_KEY, remoteDeviceId);

    let remoteSessionRef = null;
    let remoteCommandRef = null;
    let remoteLivePreviewRef = null;
    let remoteSessionCallback = null;
    let remoteCommandCallback = null;
    let remoteLivePreviewCallback = null;
    let remoteSessionData = null;
    let remoteMasterActive = false;
    let remoteMasterCameraLive = false;
    let remoteHeartbeatTimer = null;
    let remoteStatusTimer = null;
    let lastHandledRemoteCommandId = '';

    // Cache Window Management API untuk penempatan output pada monitor tertentu.
    let managedScreenDetails = null;
    let screenChangeListenerBound = false;
    const assignedOutputScreens = {};
    const outputWindowRefs = {};
    const OUTPUT_SCREEN_ASSIGNMENTS_KEY = 'webpresenterOutputScreenAssignmentsV1';
    let persistedOutputScreenIds = {};
    let screenPickerState = { mode: '', details: null, screens: [] };
    let outputPickerBatchQueue = [];
    try {
        persistedOutputScreenIds = JSON.parse(localStorage.getItem(OUTPUT_SCREEN_ASSIGNMENTS_KEY) || '{}') || {};
    } catch (error) {
        persistedOutputScreenIds = {};
    }
    
    const localBroadcastChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('webpresenter_pro_local_sync') : null;

    // --- INTEGRASI FIREBASE & AUTHENTICATION STATE ---
    let firebaseActive = false;
    let userLoggedIn = false;
    let currentUser = null;
    let authTab = 'login';
    let firebaseInitPromise = null;
    let firebaseAuthUnsubscribe = null;
    let authRequestInProgress = false;
    let accountLoginFlowActive = false;
    let activeGerejaId = '';
    let currentGkinhubProfile = null;
    let gkinhubChurchName = '';
    const WEBPRESENTER_REGISTRATION_APP_NAME = 'WebPresenterRegistration';
    let currentAppAccessMode = ''; // 'operator' atau 'assistant'; bukan state output live.
    let assistantSongTitle = '';
    let assistantLyricsResizeObserver = null;
    let assistantBibleTranslationId = '';
    let assistantBibleData = [];
    let assistantBibleLoadToken = 0;
    let assistantBibleBooks = [];
    let assistantBibleCurrentTestament = '';
    let assistantBibleCurrentBook = '';
    let assistantBibleCurrentChapter = 0;
    let assistantBibleViewMode = 'testaments';

    // Konfigurasi aplikasi Web Firebase final. API key Firebase Web bukan private key;
    // akses data tetap diamankan oleh Authentication dan Realtime Database Rules.
    const firebaseConfig = {
        apiKey: "AIzaSyCGONFq9cQ52jwh8mk7CMjN4DiIAJngd1s",
        authDomain: "webpresenter-pro.firebaseapp.com",
        databaseURL: "https://webpresenter-pro-default-rtdb.asia-southeast1.firebasedatabase.app",
        projectId: "webpresenter-pro",
        storageBucket: "webpresenter-pro.firebasestorage.app",
        messagingSenderId: "1007932693025",
        appId: "1:1007932693025:web:c81eee4803e05fa8fc6160",
        measurementId: "G-Q6MFEPD8B3"
    };

    let cloudListeners = []; // Listener Realtime Database (khusus live/output/remote).
    let firestoreListeners = []; // Listener dokumen permanen Firestore.
    let liveStateRef = null;
    let settingsSaveTimer = null;
    let pendingSettingsPatch = {};
    let liveStateWriteTimer = null;
    let pendingCloudLiveState = null;

    // Token publik berentropi tinggi dipakai oleh OBS Browser Source.
    // Token hanya memberi akses baca ke state overlay, bukan ke data pengguna lainnya.
    let obsOverlayToken = '';
    let publicObsOverlayReadRef = null;
    let publicObsConnectionRef = null;
    let publicObsFirebaseInitPromise = null;
    const OBS_OVERLAY_TOKEN_REGEX = /^[A-Za-z0-9_-]{24,128}$/;
    const OBS_OVERLAY_BUILD = '20260726-dedicated-2';

    let confirmPromiseResolver = null;
    let sermonDb = null;
    let sermonSlidesArray = [];
    let currentSermonIndex = -1;
    let mediaDb = null;
    let mediaGalleryArray = [];
    let gkinhubTransactions = [];
    let gkinhubJadwal = [];
    let gkinhubWartaImport = null;
    let gkinhubWartaContent = null;
    let gkinhubFinanceMonth = '';
    let generatedWartaSections = [];
    let generatedWartaPages = [];
    let bibleBookChapterIndex = new Map();
    let assistantBibleBookChapterIndex = new Map();
    let builtinBibleTranslationsLoadPromise = null;
    function timestampToMillis(value) {
        if (value && typeof value.toMillis === 'function') return value.toMillis();
        if (value instanceof Date) return value.getTime();
        if (value && typeof value.seconds === 'number') {
            const nanos = Number(value.nanoseconds || value._nanoseconds || 0);
            return (value.seconds * 1000) + Math.floor(nanos / 1000000);
        }
        const parsed = Number(value || 0);
        return Number.isFinite(parsed) ? parsed : 0;
    }
    window.BIBLE_DATA = Array.isArray(window.BIBLE_DATA) ? window.BIBLE_DATA : [];