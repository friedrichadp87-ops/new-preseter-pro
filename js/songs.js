/* WebPresenter Pro — Bank Lagu, Playlist, assistant lyrics, import tools, and cloud sync. */

function encodeFirebaseKey(value) {
        const bytes = new TextEncoder().encode(String(value));
        let binary = '';
        bytes.forEach(byte => { binary += String.fromCharCode(byte); });
        return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    }

    function normalizePlaylist(value) {
        if (Array.isArray(value)) return value.filter(item => typeof item === 'string');
        if (value && typeof value === 'object') {
            return Object.keys(value).sort((a, b) => Number(a) - Number(b))
                .map(key => value[key]).filter(item => typeof item === 'string');
        }
        return [];
    }

    function detachCloudListeners() {
        cloudListeners.forEach(({ ref, event, callback }) => ref.off(event, callback));
        cloudListeners = [];
        firestoreListeners.forEach(unsubscribe => { try { unsubscribe(); } catch (_) {} });
        firestoreListeners = [];
        if (liveStateRef) {
            liveStateRef.off();
            liveStateRef = null;
        }
        stopRemoteCloudControl();
    }

    async function writeFirestoreItemsInBatches(items, writer, batchSize = 400) {
        const db = getFirestoreDB();
        for (let start = 0; start < items.length; start += batchSize) {
            const batch = db.batch();
            items.slice(start, start + batchSize).forEach(item => writer(batch, item));
            await batch.commit();
        }
    }

    // Migrasi satu kali dari node lama RTDB ke koleksi Firestore.
    // Data RTDB lama sengaja TIDAK dihapus agar bisa dipakai sebagai cadangan sampai verifikasi selesai.
    async function migrateLegacyRtdbDataToFirestore(user) {
        if (!firebaseActive || !user) return;
        const db = getFirestoreDB();
        let songsMigrated = 0;
        let bibleMigrated = 0;
        let migrationComplete = true;
        const migrationRef = db.collection('presenterSystem').doc('legacyRtdbMigrationV1');
        const migrationSnapshot = await migrationRef.get();
        if (migrationSnapshot.exists && migrationSnapshot.data()?.completed === true) return true;

        try {
            const legacySongsSnapshot = await firebase.database().ref(LEGACY_SHARED_SONGS_PATH).once('value');
            const legacySongs = legacySongsSnapshot.val() || {};
            const existingSongsSnapshot = await db.collection(PRESENTER_SONGS_COLLECTION).get();
            const existingSongIds = new Set(existingSongsSnapshot.docs.map(doc => doc.id));
            const songItems = Object.entries(legacySongs).filter(([, song]) => song && typeof song.title === 'string' && !existingSongIds.has(encodeFirebaseKey(song.title)));
            await writeFirestoreItemsInBatches(songItems, (batch, entry) => {
                const [legacyKey, song] = entry;
                const id = encodeFirebaseKey(song.title || legacyKey);
                batch.set(db.collection(PRESENTER_SONGS_COLLECTION).doc(id), {
                    title: String(song.title), lyrics: String(song.lyrics || ''),
                    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                    updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    migratedFrom: 'realtime_database'
                }, { merge: true });
            });
            songsMigrated = songItems.length;
        } catch (error) {
            migrationComplete = false;
            console.warn('Migrasi Bank Lagu dari RTDB belum dapat diselesaikan:', error);
        }

        try {
            const metaSnapshot = await firebase.database().ref(LEGACY_SHARED_BIBLES_META_PATH).once('value');
            const legacyMeta = metaSnapshot.val() || {};
            for (const [id, meta] of Object.entries(legacyMeta)) {
                try {
                    const bibleRef = db.collection(PRESENTER_BIBLES_COLLECTION).doc(id);
                    const currentMeta = await bibleRef.get();
                    let currentChunks = { empty: true };
                    if (currentMeta.exists && currentMeta.data()?.activeVersion) {
                        currentChunks = await bibleRef.collection('versions').doc(currentMeta.data().activeVersion).collection('chunks').limit(1).get();
                    } else {
                        currentChunks = await bibleRef.collection('chunks').limit(1).get();
                    }
                    if (currentMeta.exists && !currentChunks.empty) continue;
                    const dataSnapshot = await firebase.database().ref(`${LEGACY_SHARED_BIBLES_DATA_PATH}/${id}`).once('value');
                    const verses = normalizeBibleVerses(normalizeFirebaseBibleCollection(dataSnapshot.val()));
                    if (!verses.length) continue;
                    await saveBibleTranslationToSharedCloud({ id, ...(meta || {}), data: verses });
                    bibleMigrated++;
                } catch (error) {
                    migrationComplete = false;
                    console.warn(`Migrasi Alkitab ${id} belum selesai:`, error);
                }
            }
        } catch (error) {
            migrationComplete = false;
            console.warn('Metadata Alkitab lama di RTDB tidak dapat dibaca:', error);
        }

        if (migrationComplete) {
            await migrationRef.set({
                completed: true,
                version: 1,
                songsMigrated,
                bibleMigrated,
                completedAt: firebase.firestore.FieldValue.serverTimestamp(),
                completedBy: user.uid
            }, { merge: true });
        }
        if (songsMigrated || bibleMigrated) {
            showToast('Migrasi Data Lama', `${songsMigrated} lagu dan ${bibleMigrated} terjemahan berhasil disalin ke Firestore. Data RTDB lama tetap dipertahankan.`, 'success');
        }
        if (!migrationComplete) {
            showToast('Migrasi Belum Lengkap', 'Sebagian data lama belum berhasil disalin. Periksa Firestore Rules dan Realtime Database Rules, lalu login kembali untuk melanjutkan. Data lama belum dihapus.', 'warning');
        }
        return migrationComplete;
    }

    async function migrateLegacyBrowserDataToCloud(user) {
        if (!firebaseActive || !user) return;
        const rawSongs = localStorage.getItem('songBank');
        const rawPlaylist = localStorage.getItem('songPlaylist');
        const settingsPatch = {};
        const legacyFontJemaat = localStorage.getItem('fontSizeJemaat');
        const legacyFontStage = localStorage.getItem('fontSizeStage');
        const legacyChurchName = localStorage.getItem('currentChurchName');
        if (legacyFontJemaat) settingsPatch.fontSizeJemaat = legacyFontJemaat;
        if (legacyFontStage) settingsPatch.fontSizeStage = legacyFontStage;
        if (legacyChurchName) settingsPatch.churchName = legacyChurchName;

        if (rawSongs) {
            try {
                const localSongs = JSON.parse(rawSongs) || {};
                for (const [title, lyrics] of Object.entries(localSongs)) {
                    const existing = await getFirestoreDB().collection(PRESENTER_SONGS_COLLECTION).doc(encodeFirebaseKey(title)).get();
                    if (!existing.exists) await saveSongToCloud(title, String(lyrics || ''));
                }
                localStorage.removeItem('songBank');
            } catch (error) { console.warn('Migrasi bank lagu dari localStorage belum selesai:', error); }
        }

        if (rawPlaylist) {
            try {
                const localPlaylist = normalizePlaylist(JSON.parse(rawPlaylist));
                const ref = getPresenterPlaylistRef(user.uid);
                const snap = await ref.get();
                if (!snap.exists && localPlaylist.length) {
                    await ref.set({ items: localPlaylist, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
                }
                localStorage.removeItem('songPlaylist');
            } catch (error) { console.warn('Migrasi playlist dari localStorage belum selesai:', error); }
        }

        if (Object.keys(settingsPatch).length) {
            try {
                await getPresenterSettingsRef(user.uid).set({ ...settingsPatch, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
                ['fontSizeJemaat', 'fontSizeStage', 'currentChurchName'].forEach(key => localStorage.removeItem(key));
            } catch (error) { console.warn('Migrasi pengaturan lokal belum selesai:', error); }
        }
    }

    async function migrateUserSongsToSharedCloud(user) {
        // Migrasi node lama users/{uid}/songs ke koleksi lagu Firestore.
        // Node sumber tidak dihapus agar rollback tetap mungkin.
        try {
            const settingsRef = getPresenterSettingsRef(user.uid);
            const settingsSnapshot = await settingsRef.get();
            if (settingsSnapshot.exists && settingsSnapshot.data()?.legacyUserSongsMigratedAt) return;
            const snapshot = await firebase.database().ref(`users/${user.uid}/songs`).once('value');
            const legacySongs = snapshot.val() || {};
            for (const song of Object.values(legacySongs)) {
                if (!song || typeof song.title !== 'string') continue;
                const ref = getFirestoreDB().collection(PRESENTER_SONGS_COLLECTION).doc(encodeFirebaseKey(song.title));
                const existing = await ref.get();
                if (!existing.exists) await saveSongToCloud(song.title, String(song.lyrics || ''));
            }
            await settingsRef.set({
                legacyUserSongsMigratedAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
        } catch (error) { console.warn('Migrasi lagu pribadi lama belum selesai:', error); }
    }

    async function ensureUserDefaults(user) {
        if (!firebaseActive || !user) return;
        const settingsRef = getPresenterSettingsRef(user.uid);
        const playlistRef = getPresenterPlaylistRef(user.uid);
        const [settingsSnapshot, playlistSnapshot] = await Promise.all([settingsRef.get(), playlistRef.get()]);
        let legacy = {};
        if (!settingsSnapshot.exists || !playlistSnapshot.exists) {
            const legacySnapshot = await firebase.database().ref(`users/${user.uid}`).once('value').catch(() => null);
            legacy = legacySnapshot?.val?.() || {};
        }
        const legacySettings = legacy.settings || {};
        const fallbackChurchName = gkinhubChurchName || currentGkinhubProfile?.namaGereja || user.displayName || 'WEBPRESENTER';
        if (!settingsSnapshot.exists) {
            const legacyToken = String(legacySettings.obsOverlayToken || '');
            await settingsRef.set({
                fontSizeJemaat: String(legacySettings.fontSizeJemaat || '7'),
                fontSizeStage: String(legacySettings.fontSizeStage || '12'),
                churchName: String(legacySettings.churchName || legacy.profile?.churchName || fallbackChurchName),
                ...(OBS_OVERLAY_TOKEN_REGEX.test(legacyToken) ? { obsOverlayToken: legacyToken } : {}),
                createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });
        }
        if (!playlistSnapshot.exists) {
            const items = normalizePlaylist(legacy.playlist);
            await playlistRef.set({ items, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
        }
    }

    function applySharedSongsSnapshot(snapshot, sourceLabel = 'Firestore') {
        const nextSongBank = {};
        snapshot.docs.forEach(doc => {
            const song = doc.data() || {};
            if (typeof song.title === 'string' && song.title.trim()) {
                nextSongBank[song.title.trim()] = String(song.lyrics || '');
            }
        });
        songBank = nextSongBank;
        songBankSyncStatus = Object.keys(nextSongBank).length ? 'ready' : 'empty';
        songBankSyncError = '';
        console.info(`[WebPresenter] ${sourceLabel}: ${snapshot.size} dokumen dibaca, ${Object.keys(nextSongBank).length} lagu valid.`);
        renderSongList();
        renderAssistantPlaylist();
    }

    function setSharedSongsLoadError(error) {
        songBankSyncStatus = 'error';
        songBankSyncError = String(error?.message || error || 'Kesalahan tidak diketahui');
        console.error('Bank Lagu bersama gagal dimuat dari Firestore.', error);
        renderSongList();
        showToast('Bank Lagu Gagal Dimuat', songBankSyncError, 'error');
    }

    function startCloudDataSync() {
        detachCloudListeners();
        if (!firebaseActive || !currentUser) return;
        const db = getFirestoreDB();
        const syncUid = currentUser.uid;
        const songsRef = db.collection(PRESENTER_SONGS_COLLECTION);

        // Tampilkan status pemuatan, lalu ambil data langsung dari SERVER.
        // Tidak bergantung pada cache browser Firestore yang mungkin masih kosong.
        songBankSyncStatus = 'loading';
        songBankSyncError = '';
        renderSongList();

        // Listener real-time dipasang tanpa orderBy agar dokumen lama dengan variasi
        // field tetap terbaca. Pengurutan dilakukan di renderSongList pada sisi aplikasi.
        const songsUnsubscribe = songsRef.onSnapshot({ includeMetadataChanges: true }, snapshot => {
            // Snapshot cache kosong bukan bukti bahwa koleksi server juga kosong.
            if (snapshot.metadata?.fromCache && snapshot.empty) {
                console.warn('Cache lokal Bank Lagu kosong; menunggu hasil pembacaan server.');
                return;
            }
            if (currentUser?.uid !== syncUid) return;
            applySharedSongsSnapshot(snapshot, snapshot.metadata?.fromCache ? 'Cache Firestore' : 'Listener Firestore');
        }, error => {
            if (currentUser?.uid === syncUid) setSharedSongsLoadError(error);
        });
        firestoreListeners.push(songsUnsubscribe);

        // Pembacaan eksplisit dari server memastikan daftar lagu tetap terisi meskipun
        // listener awal hanya mengirim snapshot cache yang kosong.
        songsRef.get({ source: 'server' }).then(snapshot => {
            if (currentUser?.uid !== syncUid) return;
            applySharedSongsSnapshot(snapshot, 'Pembacaan server Firestore');
        }).catch(error => {
            if (currentUser?.uid === syncUid) setSharedSongsLoadError(error);
        });

        const playlistUnsubscribe = getPresenterPlaylistRef().onSnapshot(snapshot => {
            const data = snapshot.exists ? snapshot.data() || {} : {};
            songPlaylist = normalizePlaylist(data.items || []);
            renderPlaylist();
            renderAssistantPlaylist();
        }, error => showToast('Firestore Error', `Playlist gagal dimuat: ${error.message}`, 'error'));
        firestoreListeners.push(playlistUnsubscribe);

        const settingsUnsubscribe = getPresenterSettingsRef().onSnapshot(snapshot => {
            const settings = snapshot.exists ? snapshot.data() || {} : {};
            fontSizeJemaat = String(settings.fontSizeJemaat || '7');
            fontSizeStage = String(settings.fontSizeStage || '12');
            currentChurchName = gkinhubChurchName || settings.churchName || currentUser.displayName || 'WEBPRESENTER';
            worshipMotionEnabled = settings.worshipMotionEnabled !== false;
            const storedMotionPreset = String(settings.worshipMotionPreset || 'cinematic');
            worshipMotionPreset = ['cinematic', 'rise', 'blur', 'zoom', 'slide', 'glow'].includes(storedMotionPreset)
                ? storedMotionPreset
                : 'cinematic';
            worshipMotionTarget = 'jemaat';
            worshipMotionTrigger = settings.worshipMotionTrigger === 'song-start' ? 'song-start' : 'every-slide';
            const storedMotionDuration = Number(settings.worshipMotionDuration);
            worshipMotionDuration = Number.isFinite(storedMotionDuration)
                ? Math.max(200, Math.min(1500, Math.round(storedMotionDuration / 50) * 50))
                : 750;
            if (OBS_OVERLAY_TOKEN_REGEX.test(String(settings.obsOverlayToken || ''))) obsOverlayToken = String(settings.obsOverlayToken);
            initSliders();
            updateOperatorPreviews();
            refreshObsLinkUi();
            broadcastState();
        }, error => showToast('Firestore Error', `Pengaturan presenter gagal dimuat: ${error.message}`, 'error'));
        firestoreListeners.push(settingsUnsubscribe);

        startSharedBibleMetadataSync();
        startRemoteCloudControl();

        if (new URLSearchParams(window.location.search).get('remote') === '1') {
            setTimeout(() => switchTab('remote'), 0);
        }
    }

function renderAssistantPlaylist() {
        const list = document.getElementById('assistant-playlist-list');
        const count = document.getElementById('assistant-playlist-count');
        if (!list || !count) return;
        count.textContent = `${songPlaylist.length} lagu`;
        list.innerHTML = '';
        if (!songPlaylist.length) {
            const empty = document.createElement('div');
            empty.className = 'text-xs text-gray-500 text-center p-6 border border-dashed border-gray-800 rounded-xl';
            empty.textContent = currentUser ? 'Playlist belum dibuat operator atau belum tersinkronisasi.' : 'Mode offline tidak memiliki playlist cloud.';
            list.appendChild(empty);
            renderAssistantSongLyrics('');
            return;
        }
        songPlaylist.forEach((title, index) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `w-full text-left p-3 rounded-xl border transition flex items-start gap-3 ${assistantSongTitle === title ? 'bg-emerald-950/40 border-emerald-700' : 'bg-gray-900 border-gray-800 hover:border-gray-700 hover:bg-gray-800/70'}`;
            const number = document.createElement('span');
            number.className = 'w-6 h-6 shrink-0 rounded-md bg-gray-950 border border-gray-800 flex items-center justify-center text-[10px] font-mono text-emerald-400';
            number.textContent = String(index + 1);
            const content = document.createElement('span');
            content.className = 'min-w-0 flex-1';
            const titleEl = document.createElement('span');
            titleEl.className = 'block text-xs font-semibold text-gray-200 break-words';
            titleEl.textContent = title;
            const sub = document.createElement('span');
            sub.className = 'block text-[10px] text-gray-500 mt-1';
            sub.textContent = String(songBank[title] || '').trim() ? 'Lirik tersedia' : 'Lirik belum tersedia di Bank Lagu';
            content.append(titleEl, sub);
            button.append(number, content);
            button.addEventListener('click', () => {
                assistantSongTitle = title;
                renderAssistantPlaylist();
                renderAssistantSongLyrics(title);
            });
            list.appendChild(button);
        });
        if (!assistantSongTitle || !songPlaylist.includes(assistantSongTitle)) {
            assistantSongTitle = songPlaylist[0];
        }
        renderAssistantSongLyrics(assistantSongTitle);
    }

    function renderAssistantSongLyrics(title) {
        const titleEl = document.getElementById('assistant-song-title');
        const subtitle = document.getElementById('assistant-song-subtitle');
        const container = document.getElementById('assistant-song-lyrics');
        if (!titleEl || !subtitle || !container) return;
        if (!title) {
            titleEl.textContent = 'Pilih lagu dari playlist';
            subtitle.textContent = 'Lirik lagu yang dipilih akan tampil di sini.';
            container.innerHTML = '<div class="h-full min-h-40 flex items-center justify-center text-center text-gray-600 text-sm">Belum ada lagu yang dapat dibaca.</div>';
            return;
        }
        titleEl.textContent = title;
        const raw = String(songBank[title] || '').trim();
        subtitle.textContent = 'Mode baca pribadi · Tidak mengubah output operator';
        container.innerHTML = '';
        if (!raw) {
            const empty = document.createElement('div');
            empty.className = 'text-sm text-amber-400 bg-amber-950/20 border border-amber-900/50 rounded-xl p-4';
            empty.textContent = 'Lirik lagu ini belum tersedia di Bank Lagu bersama.';
            container.appendChild(empty);
            return;
        }

        // Satu judul dan satu area lirik utuh. Ukuran teks/kolom otomatis menyesuaikan
        // tinggi dan lebar layar agar seluruh lirik terlihat tanpa scroll pada layar tablet.
        const section = document.createElement('article');
        section.className = 'w-full rounded-xl border border-gray-800 bg-gray-900/70';
        const lyrics = document.createElement('p');
        lyrics.className = 'assistant-lyrics-text';
        lyrics.textContent = raw;
        section.appendChild(lyrics);
        container.appendChild(section);

        if (window.ResizeObserver && !assistantLyricsResizeObserver) {
            assistantLyricsResizeObserver = new ResizeObserver(() => {
                requestAnimationFrame(fitAssistantLyricsToViewport);
            });
            assistantLyricsResizeObserver.observe(container);
        }
        requestAnimationFrame(fitAssistantLyricsToViewport);
        if (!window.__assistantLyricsResizeFallbackBound) {
            window.__assistantLyricsResizeFallbackBound = true;
            window.addEventListener('resize', () => requestAnimationFrame(fitAssistantLyricsToViewport), { passive: true });
        }
    }

    function fitAssistantLyricsToViewport() {
        const container = document.getElementById('assistant-song-lyrics');
        const section = container?.querySelector('article');
        const lyrics = section?.querySelector('.assistant-lyrics-text');
        if (!container || !section || !lyrics || !container.clientWidth || !container.clientHeight) return;

        const sectionStyle = window.getComputedStyle(section);
        const availableHeight = Math.max(40,
            section.clientHeight - parseFloat(sectionStyle.paddingTop || 0) - parseFloat(sectionStyle.paddingBottom || 0) - 2
        );
        const availableWidth = Math.max(80,
            section.clientWidth - parseFloat(sectionStyle.paddingLeft || 0) - parseFloat(sectionStyle.paddingRight || 0) - 2
        );

        const lineHeightFor = size => size >= 23 ? 1.20 : size >= 17 ? 1.18 : 1.15;
        const layouts = [
            { columns: 1, min: 15, max: 34 },
            { columns: 2, min: 14, max: 31 },
            { columns: 3, min: 13, max: 27 },
            { columns: 4, min: 12, max: 23 }
        ];
        let best = null;

        // Cari ukuran font terbesar yang muat. Bila satu kolom terlalu panjang,
        // sistem otomatis mencoba dua hingga empat kolom tanpa memecah lagu menjadi kartu.
        layouts.forEach(layout => {
            let low = layout.min;
            let high = layout.max;
            let fitSize = 0;
            lyrics.style.columnCount = String(layout.columns);
            lyrics.style.columnFill = 'balance';

            const fits = size => {
                lyrics.style.fontSize = `${size}px`;
                lyrics.style.lineHeight = String(lineHeightFor(size));
                const rect = lyrics.getBoundingClientRect();
                return rect.height <= availableHeight + 2;
            };

            if (!fits(low)) return;
            fitSize = low;
            for (let i = 0; i < 12; i++) {
                const mid = (low + high) / 2;
                if (fits(mid)) {
                    fitSize = mid;
                    low = mid;
                } else {
                    high = mid;
                }
            }
            const readabilityScore = fitSize - ((layout.columns - 1) * 2.2);
            if (!best || readabilityScore > best.readabilityScore) {
                best = { columns: layout.columns, fontSize: fitSize, readabilityScore };
            }
        });

        if (best) {
            const roundedSize = Math.floor(best.fontSize * 10) / 10;
            lyrics.style.setProperty('--assistant-lyrics-columns', String(best.columns));
            lyrics.style.setProperty('--assistant-lyrics-font-size', `${roundedSize}px`);
            lyrics.style.setProperty('--assistant-lyrics-line-height', String(lineHeightFor(roundedSize)));
            lyrics.style.columnCount = String(best.columns);
            lyrics.style.fontSize = `${roundedSize}px`;
            lyrics.style.lineHeight = String(lineHeightFor(roundedSize));
        } else {
            // Fallback untuk lagu yang sangat panjang: gunakan area sebanyak mungkin.
            lyrics.style.columnCount = '4';
            lyrics.style.fontSize = '11px';
            lyrics.style.lineHeight = '1.08';
        }
    }

async function saveSongToCloud(title, lyrics) {
        if (!firebaseActive || !currentUser) throw new Error('Pengguna belum login ke cloud.');
        if (!requireSharedLibraryManager()) throw new Error('Akun tidak memiliki izin mengelola Bank Lagu bersama.');
        const normalizedTitle = String(title || '').trim();
        if (!normalizedTitle) throw new Error('Judul lagu tidak boleh kosong.');
        await getFirestoreDB().collection(PRESENTER_SONGS_COLLECTION).doc(encodeFirebaseKey(normalizedTitle)).set({
            title: normalizedTitle,
            lyrics: String(lyrics || ''),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
            updatedBy: currentUser.uid
        }, { merge: true });
    }

    async function deleteSongFromCloud(title) {
        if (!firebaseActive || !currentUser) throw new Error('Pengguna belum login ke cloud.');
        if (!requireSharedLibraryManager()) throw new Error('Akun tidak memiliki izin mengelola Bank Lagu bersama.');
        await getFirestoreDB().collection(PRESENTER_SONGS_COLLECTION).doc(encodeFirebaseKey(title)).delete();
    }

    async function savePlaylistToCloud() {
        if (!firebaseActive || !currentUser) return;
        await getPresenterPlaylistRef().set({
            items: normalizePlaylist(songPlaylist),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
            updatedBy: currentUser.uid
        }, { merge: true });
    }

function fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = error => reject(error);
            reader.readAsDataURL(file);
        });
    }

    async function handleLyricsUpload(event) {
        const files = Array.from(event.target.files || []);
        if (files.length === 0) return;
        const statusEl = document.getElementById('lyrics-upload-status');
        if (!requireSharedSongUploader()) { event.target.value = ''; return; }
        if (statusEl) statusEl.textContent = `Membaca ${files.length} file TXT/JSON...`;

        try {
            const importedByTitle = new Map();
            let invalidCount = 0;
            let duplicateInFile = 0;
            for (const file of files) {
                const extension = String(file.name || '').split('.').pop().toLowerCase();
                const content = await file.text();
                let entries = [];
                if (extension === 'json' || file.type === 'application/json') {
                    let parsed;
                    try { parsed = JSON.parse(content.replace(/^\uFEFF/, '')); }
                    catch (parseError) { throw new Error(`JSON "${file.name}" tidak valid: ${parseError.message}`); }
                    entries = extractSongImportEntries(parsed);
                    if (!entries.length) throw new Error(`Tidak menemukan daftar lagu di JSON "${file.name}".`);
                } else if (extension === 'txt' || file.type === 'text/plain' || !extension) {
                    entries = parseTxtSongFile(file, content);
                } else {
                    invalidCount++;
                    continue;
                }

                entries.forEach(entry => {
                    const song = normalizeSongImportEntry(entry, file.name);
                    if (!song || !song.title || !song.lyrics.trim()) { invalidCount++; return; }
                    const key = normalizeSongImportKey(song.title);
                    if (!importedByTitle.has(key)) importedByTitle.set(key, song);
                    else duplicateInFile++;
                });
            }

            const songs = Array.from(importedByTitle.values());
            if (!songs.length) throw new Error('Tidak ada lagu valid. Periksa judul dan isi lirik pada file TXT/JSON.');

            let skippedExisting = 0;
            let addedCount = 0;
            if (firebaseActive && currentUser) {
                const existingSnapshot = await getFirestoreDB().collection(PRESENTER_SONGS_COLLECTION).get();
                const existingTitles = new Set();
                existingSnapshot.docs.forEach(doc => {
                    const existing = doc.data() || {};
                    if (existing.title) existingTitles.add(normalizeSongImportKey(existing.title));
                });
                const newSongs = songs.filter(song => {
                    const key = normalizeSongImportKey(song.title);
                    if (existingTitles.has(key)) { skippedExisting++; return false; }
                    existingTitles.add(key);
                    return true;
                });
                if (newSongs.length) {
                    await writeFirestoreItemsInBatches(newSongs, (batch, song) => {
                        const ref = getFirestoreDB().collection(PRESENTER_SONGS_COLLECTION).doc(encodeFirebaseKey(song.title));
                        batch.set(ref, {
                            title: song.title,
                            lyrics: song.lyrics,
                            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                            updatedBy: currentUser.uid
                        });
                    }, 100);
                }
                // Ambil ulang seluruh koleksi dari SERVER setelah batch selesai.
                // Ini memastikan lagu lama yang dilewati saat impor juga masuk ke tampilan Bank Lagu,
                // bukan hanya dua/ beberapa lagu baru yang ada pada file tersebut.
                const verifiedSnapshot = await getFirestoreDB()
                    .collection(PRESENTER_SONGS_COLLECTION)
                    .orderBy('title')
                    .get({ source: 'server' });
                const verifiedSongBank = {};
                verifiedSnapshot.docs.forEach(doc => {
                    const song = doc.data() || {};
                    if (typeof song.title === 'string' && song.title.trim()) {
                        verifiedSongBank[song.title] = String(song.lyrics || '');
                    }
                });
                songBank = verifiedSongBank;
                addedCount = newSongs.length;
            } else {
                songs.forEach(song => {
                    const existingKey = Object.keys(songBank).find(title => normalizeSongImportKey(title) === normalizeSongImportKey(song.title));
                    if (existingKey) { skippedExisting++; return; }
                    songBank[song.title] = song.lyrics;
                    addedCount++;
                });
            }

            const searchBox = document.getElementById('song-search');
            if (searchBox) searchBox.value = '';
            renderSongList();
            const loadedCount = Object.keys(songBank).length;
            const summary = `${addedCount} lagu baru ditambahkan${skippedExisting ? `, ${skippedExisting} judul sudah ada dilewati` : ''}${duplicateInFile ? `, ${duplicateInFile} judul ganda di dalam file dilewati` : ''}${invalidCount ? `, ${invalidCount} entri kosong/tidak valid dilewati` : ''}. Bank Lagu sekarang memuat ${loadedCount} lagu dari Firestore.`;
            if (statusEl) statusEl.textContent = summary;
            showToast('Impor Lagu Selesai', summary, addedCount ? 'success' : 'info');
            if (window.lucide) lucide.createIcons();
        } catch (error) {
            console.error('Impor lagu TXT/JSON gagal.', error);
            if (statusEl) statusEl.textContent = `Gagal: ${error.message}`;
            showToast('Impor Lagu Gagal', error.message, 'error');
        } finally {
            event.target.value = '';
        }
    }

    function normalizeSongImportKey(title) {
        return String(title || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('id-ID');
    }

    function normalizeSongImportEntry(item, fallbackTitle = '') {
        if (typeof item === 'string') return null;
        if (!item || typeof item !== 'object') return null;
        let title = String(item.title ?? item.judul ?? item.name ?? item.songTitle ?? fallbackTitle ?? '').trim();
        let lyrics = String(item.lyrics ?? item.lirik ?? item.text ?? item.content ?? item.body ?? item.words ?? '').replace(/^\uFEFF/, '');
        const heading = lyrics.match(/^\s*(?:Title|Judul(?: Lagu)?)\s*[:：]\s*([^\r\n]+)\s*(?:\r?\n)?/i);
        if (heading) {
            if (!title || normalizeSongImportKey(title) === normalizeSongImportKey(fallbackTitle)) title = heading[1].trim();
            lyrics = lyrics.slice(heading[0].length);
        }
        return { title: title.slice(0, 180), lyrics: lyrics.trim() };
    }

    function extractSongImportEntries(parsed) {
        if (Array.isArray(parsed)) return parsed;
        if (!parsed || typeof parsed !== 'object') return [];
        if (parsed.title || parsed.judul || parsed.name || parsed.songTitle) return [parsed];
        const source = parsed.songs ?? parsed.data ?? parsed.items ?? parsed.lagu ?? parsed.bankLagu ?? parsed.bank_lagu ?? parsed;
        if (Array.isArray(source)) return source;
        if (source && typeof source === 'object') {
            return Object.entries(source).map(([key, value]) => {
                if (typeof value === 'string') return { title: key, lyrics: value };
                if (value && typeof value === 'object') return { ...value, title: value.title || value.judul || value.name || key };
                return null;
            }).filter(Boolean);
        }
        return [];
    }

    function parseTxtSongFile(file, content) {
        const raw = String(content || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
        if (!raw.trim()) return [];
        const lines = raw.split('\n');
        const titleHeaders = [];
        lines.forEach((line, index) => {
            const match = line.match(/^\s*(?:Title|Judul(?: Lagu)?)\s*[:：]\s*(.+?)\s*$/i);
            if (match && match[1]) titleHeaders.push({ index, title: match[1].trim() });
        });
        if (titleHeaders.length > 1) {
            return titleHeaders.map((header, i) => {
                const nextIndex = titleHeaders[i + 1]?.index ?? lines.length;
                return {
                    title: header.title,
                    lyrics: lines.slice(header.index + 1, nextIndex).join('\n').trim()
                };
            }).filter(song => song.lyrics);
        }
        let title = String(file.name || 'Lagu').replace(/\.[^/.]+$/, '').trim();
        let lyricLines = lines;
        if (titleHeaders.length === 1) {
            title = titleHeaders[0].title || title;
            lyricLines = lines.slice(titleHeaders[0].index + 1);
        }
        return [{ title, lyrics: lyricLines.join('\n').trim() }];
    }

function normalizeSongSearchText(value) {
        return String(value ?? '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLocaleLowerCase('id-ID')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function renderSongList() {
        const container = document.getElementById('song-list-container');
        if (!container) return;

        container.innerHTML = '';
        const titles = Object.keys(songBank).sort((a, b) => a.localeCompare(b, 'id', { sensitivity: 'base' }));

        if (titles.length === 0) {
            const emptyMessage = document.createElement('p');
            emptyMessage.className = 'text-gray-500 italic text-center p-2';
            if (songBankSyncStatus === 'loading') {
                emptyMessage.textContent = 'Memuat bank lagu dari Firestore...';
            } else if (songBankSyncStatus === 'error') {
                emptyMessage.textContent = `Gagal memuat bank lagu: ${songBankSyncError}`;
                emptyMessage.classList.add('text-rose-400');
            } else if (songBankSyncStatus === 'empty') {
                emptyMessage.textContent = 'Koleksi presenterSongs terbaca, tetapi belum ada dokumen lagu yang memiliki judul valid.';
            } else {
                emptyMessage.textContent = 'Bank lagu kosong.';
            }
            container.appendChild(emptyMessage);
            return;
        }

        titles.forEach(title => {
            const item = document.createElement('div');
            item.className = 'p-2 bg-gray-800/30 hover:bg-emerald-950/20 border border-gray-800 hover:border-emerald-800/60 rounded-lg flex items-center gap-2 transition';
            item.dataset.songSearch = normalizeSongSearchText(`${title} ${songBank[title] || ''}`);

            const openButton = document.createElement('button');
            openButton.type = 'button';
            openButton.className = 'flex-1 min-w-0 text-left rounded-md focus:outline-none focus:ring-1 focus:ring-emerald-500/70';
            openButton.title = `Tampilkan lagu ${title}`;
            openButton.addEventListener('click', () => loadSongToQueue(title));

            const titleEl = document.createElement('div');
            titleEl.className = 'song-title font-semibold text-gray-200 truncate';
            titleEl.textContent = title;

            const previewEl = document.createElement('div');
            previewEl.className = 'text-[10px] text-gray-500 truncate mt-0.5';
            previewEl.textContent = String(songBank[title] || '').split('\n')[0] || 'Lirik belum diisi';

            openButton.append(titleEl, previewEl);

            const actions = document.createElement('div');
            actions.className = 'flex items-center gap-1 shrink-0';

            const playlistButton = document.createElement('button');
            playlistButton.type = 'button';
            playlistButton.className = 'p-1.5 rounded-md border border-gray-700 bg-gray-900/70 text-gray-400 hover:text-amber-400 hover:border-amber-700 transition';
            playlistButton.title = 'Masukkan ke Playlist';
            playlistButton.setAttribute('aria-label', `Masukkan ${title} ke playlist`);
            playlistButton.innerHTML = '<i data-lucide="list-plus" class="w-3.5 h-3.5"></i>';
            playlistButton.addEventListener('click', () => addToPlaylist(title));

            const editButton = document.createElement('button');
            editButton.type = 'button';
            editButton.className = 'px-2 py-1.5 rounded-md border border-sky-800/80 bg-sky-950/40 text-sky-400 hover:bg-sky-900/60 hover:text-sky-300 transition flex items-center gap-1 text-[10px] font-semibold';
            editButton.title = 'Edit judul dan lirik lagu';
            editButton.setAttribute('aria-label', `Edit lagu ${title}`);
            editButton.innerHTML = '<i data-lucide="pencil" class="w-3.5 h-3.5"></i><span>Edit</span>';
            editButton.addEventListener('click', () => openEditSongModal(title));

            const deleteButton = document.createElement('button');
            deleteButton.type = 'button';
            deleteButton.className = 'p-1.5 rounded-md border border-gray-700 bg-gray-900/70 text-gray-500 hover:text-rose-400 hover:border-rose-800 transition';
            deleteButton.title = 'Hapus lagu';
            deleteButton.setAttribute('aria-label', `Hapus lagu ${title}`);
            deleteButton.innerHTML = '<i data-lucide="trash-2" class="w-3.5 h-3.5"></i>';
            deleteButton.addEventListener('click', () => deleteSong(title));

            actions.append(playlistButton);
            if (canEditSharedLibrary()) actions.append(editButton, deleteButton);
            item.append(openButton, actions);
            container.appendChild(item);
        });

        if (window.lucide) lucide.createIcons();
        filterSongs();
    }

    function filterSongs() {
        const searchInput = document.getElementById('song-search');
        const container = document.getElementById('song-list-container');
        if (!searchInput || !container) return;

        const terms = normalizeSongSearchText(searchInput.value).split(' ').filter(Boolean);
        const items = container.querySelectorAll('[data-song-search]');
        let visibleCount = 0;

        items.forEach(item => {
            const searchableText = item.dataset.songSearch || '';
            const isMatch = terms.length === 0 || terms.every(term => searchableText.includes(term));
            item.classList.toggle('hidden', !isMatch);
            if (isMatch) visibleCount += 1;
        });

        let emptyState = document.getElementById('song-search-empty-state');
        if (visibleCount === 0 && items.length > 0) {
            if (!emptyState) {
                emptyState = document.createElement('p');
                emptyState.id = 'song-search-empty-state';
                emptyState.className = 'text-gray-500 italic text-center p-3 border border-dashed border-gray-800 rounded-lg';
                container.appendChild(emptyState);
            }
            emptyState.textContent = `Tidak ada judul atau lirik yang cocok dengan “${searchInput.value.trim()}”.`;
            emptyState.classList.remove('hidden');
        } else if (emptyState) {
            emptyState.classList.add('hidden');
        }
    }

    async function addToPlaylist(title) {
        if (songPlaylist.includes(title)) return;
        songPlaylist.push(title);
        renderPlaylist();
        try {
            await savePlaylistToCloud();
            showToast('Playlist Ditambahkan', `Lagu "${title}" dimasukkan ke daftar ibadah.`, 'success');
        } catch (error) {
            showToast('Cloud Error', `Playlist gagal disimpan: ${error.message}`, 'error');
        }
    }

    async function removeFromPlaylist(idx) {
        const title = songPlaylist[idx];
        songPlaylist.splice(idx, 1);
        renderPlaylist();
        try {
            await savePlaylistToCloud();
            showToast('Playlist Dikurangi', `Lagu "${title}" dikeluarkan dari daftar ibadah.`, 'warning');
        } catch (error) {
            showToast('Cloud Error', `Playlist gagal disimpan: ${error.message}`, 'error');
        }
    }

    async function clearPlaylist() {
        if (await customConfirm('Kosongkan Playlist', 'Kosongkan semua daftar antrean lagu ibadah?')) {
            songPlaylist = [];
            renderPlaylist();
            try {
                await savePlaylistToCloud();
                showToast('Playlist Kosong', 'Daftar playlist ibadah dikosongkan.', 'info');
            } catch (error) {
                showToast('Cloud Error', `Playlist gagal dikosongkan: ${error.message}`, 'error');
            }
        }
    }

    function renderPlaylist() {
        const container = document.getElementById('playlist-container');
        if(!container) return;
        container.innerHTML = '';
        if(songPlaylist.length === 0) {
            container.innerHTML = `<p class="text-gray-500 italic text-center p-3 border border-dashed border-gray-800 rounded-xl bg-gray-900/10">Playlist kosong. Tambahkan lagu dari tab Bank Lagu di atas.</p>`;
            return;
        }
        songPlaylist.forEach((title, idx) => {
            const item = document.createElement('div');
            item.className = "p-2 bg-gray-800/40 border border-gray-800 rounded-lg flex items-center justify-between group";
            item.innerHTML = `
                <div class="flex-1 min-w-0 flex items-center gap-2 cursor-pointer text-left" onclick="loadSongToQueue('${title.replace(/'/g, "\\'")}', 'playlist')">
                    <span class="font-mono text-[10px] text-amber-500 font-bold bg-gray-900 w-5 h-5 rounded flex items-center justify-center shrink-0 border border-gray-800">${idx+1}</span>
                    <div class="font-medium text-gray-300 truncate">${title}</div>
                </div>
                <button onclick="removeFromPlaylist(${idx})" class="text-gray-600 hover:text-rose-400 opacity-0 group-hover:opacity-100 p-1 transition"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>
            `;
            container.appendChild(item);
        });
        if (window.lucide) {
            lucide.createIcons();
        }
    }

    function loadSongToQueue(title, sourceType = 'song') {
        const rawLyrics = songBank[title] || '';
        const blocks = rawLyrics.split(/\n\s*\n/).map(b => b.trim()).filter(b => b.length > 0);
        const slides = blocks.length === 0
            ? [{ header: `${title} (Kosong)`, text: '(Lirik lagu kosong atau belum diisi)' }]
            : blocks.map((block, idx) => ({ header: `${title} (Bait ${idx + 1})`, text: block }));
        if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
            wppLoadRemoteQueue(sourceType === 'playlist' ? 'playlist' : 'song', title,
                'Berhasil menyusun lirik ke dalam rangkaian slide presentasi.',
                slides.map(slide => ({ label: slide.header, text: slide.text })), 0);
            return;
        }
        actionStates.clear = false;
        updateActionButtonsUI();
        currentMode = 'song';
        if (typeof wppActiveQueueSourceType !== 'undefined') {
            wppActiveQueueSourceType = sourceType === 'playlist' ? 'playlist' : '';
        }
        activeSongTitle = title;
        activeSlides = slides;
        activeSlideIndex = 0;
        document.getElementById('active-content-title').innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500"></span> Musik: ${title}`;
        document.getElementById('active-content-subtitle').textContent = `Berhasil menyusun lirik ke dalam rangkaian slide presentasi.`;
        renderQueue();
        selectSlide(0);
    }

    function setSongModalMode(mode) {
        const isEdit = mode === 'edit';
        const modalTitle = document.getElementById('song-modal-title');
        const saveButton = document.getElementById('song-modal-save-btn');

        if (modalTitle) modalTitle.textContent = isEdit ? 'Edit Lagu' : 'Tambah Lagu Baru';
        if (saveButton) {
            const label = saveButton.querySelector('span');
            if (label) label.textContent = isEdit ? 'Simpan Perubahan' : 'Simpan Lagu';
        }

        if (window.lucide) lucide.createIcons();
    }

    function openAddSongModal() {
        if (!requireSharedLibraryEditor()) return;
        document.getElementById('edit-old-title').value = '';
        document.getElementById('modal-song-title').value = '';
        document.getElementById('modal-song-lyrics').value = '';
        setSongModalMode('add');
        document.getElementById('song-modal').classList.remove('hidden');
        setTimeout(() => document.getElementById('modal-song-title')?.focus(), 0);
    }

    function openEditSongModal(title) {
        if (!requireSharedLibraryEditor()) return;
        if (!Object.prototype.hasOwnProperty.call(songBank, title)) {
            showToast('Lagu Tidak Ditemukan', 'Data lagu mungkin baru saja berubah dari perangkat lain.', 'warning');
            return;
        }

        document.getElementById('edit-old-title').value = title;
        document.getElementById('modal-song-title').value = title;
        document.getElementById('modal-song-lyrics').value = songBank[title] || '';
        setSongModalMode('edit');
        document.getElementById('song-modal').classList.remove('hidden');
        setTimeout(() => document.getElementById('modal-song-title')?.focus(), 0);
    }

    function closeSongModal() {
        document.getElementById('song-modal').classList.add('hidden');
    }

    async function saveSong() {
        if (!requireSharedLibraryEditor()) return;
        const oldTitle = document.getElementById('edit-old-title').value.trim();
        const newTitle = document.getElementById('modal-song-title').value.trim();
        const lyrics = document.getElementById('modal-song-lyrics').value.replace(/\r\n/g, '\n');
        const isEditing = Boolean(oldTitle);
        const titleChanged = isEditing && oldTitle !== newTitle;

        if (!newTitle) {
            showToast('Kesalahan', 'Judul lagu wajib diisi.', 'error');
            document.getElementById('modal-song-title')?.focus();
            return;
        }

        if ((!isEditing || titleChanged) && Object.prototype.hasOwnProperty.call(songBank, newTitle)) {
            showToast('Judul Sudah Digunakan', `Lagu dengan judul "${newTitle}" sudah ada. Gunakan judul lain atau edit lagu tersebut.`, 'warning');
            document.getElementById('modal-song-title')?.focus();
            return;
        }

        const playlistBefore = [...songPlaylist];
        const wasActiveSong = currentMode === 'song' && activeSongTitle === oldTitle;

        try {
            // Simpan judul baru terlebih dahulu agar perubahan nama tidak berisiko menghilangkan data lama.
            if (firebaseActive && currentUser) {
                await saveSongToCloud(newTitle, lyrics);
                if (titleChanged) await deleteSongFromCloud(oldTitle);
            }

            if (titleChanged) {
                delete songBank[oldTitle];
                songPlaylist = songPlaylist.map(title => title === oldTitle ? newTitle : title);
            }
            songBank[newTitle] = lyrics;

            if (titleChanged && JSON.stringify(playlistBefore) !== JSON.stringify(songPlaylist)) {
                await savePlaylistToCloud();
            }

            closeSongModal();
            renderSongList();
            renderPlaylist();

            if (!isEditing || wasActiveSong || (currentMode === 'song' && activeSongTitle === newTitle)) {
                loadSongToQueue(newTitle);
            }

            showToast(
                isEditing ? 'Perubahan Tersimpan' : 'Lagu Ditambahkan',
                `Lagu "${newTitle}" berhasil ${isEditing ? 'diperbarui' : 'ditambahkan'} ${currentUser ? 'di Bank Lagu bersama' : 'untuk sesi ini'}.`,
                'success'
            );
        } catch (error) {
            console.error('Gagal menyimpan lagu.', error);
            showToast('Cloud Error', `Lagu gagal disimpan: ${error.message}`, 'error');
        }
    }

    async function deleteSong(title) {
        if (!requireSharedLibraryEditor()) return;
        if (!(await customConfirm('Hapus Lagu', `Apakah Anda yakin ingin menghapus lagu "${title}" dari Bank Lagu bersama untuk seluruh akun?`))) return;
        try {
            if (firebaseActive && currentUser) await deleteSongFromCloud(title);
            delete songBank[title];
            const playlistLengthBefore = songPlaylist.length;
            songPlaylist = songPlaylist.filter(item => item !== title);
            if (songPlaylist.length !== playlistLengthBefore) await savePlaylistToCloud();

            if (currentMode === 'song' && activeSongTitle === title) {
                activeSongTitle = '';
                activeSlides = [];
                activeSlideIndex = -1;
                currentMode = '';
                document.getElementById('active-content-title').innerHTML = '<span class="w-2 h-2 rounded-full bg-gray-500"></span> Kontrol Aliran Slide';
                document.getElementById('active-content-subtitle').textContent = 'Lagu aktif telah dihapus. Pilih lagu atau ayat lain untuk melanjutkan.';
                renderQueue();
                broadcastState();
            }

            renderSongList();
            renderPlaylist();
            showToast('Lagu Dihapus', `Lagu "${title}" telah dihapus dari Bank Lagu bersama.`, 'warning');
        } catch (error) {
            console.error('Gagal menghapus lagu.', error);
            showToast('Cloud Error', `Lagu gagal dihapus: ${error.message}`, 'error');
        }
    }