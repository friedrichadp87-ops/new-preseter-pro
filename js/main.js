/* WebPresenter Pro — shared UI helpers, app navigation, and startup wiring. */



function showToast(title, message, theme = 'info') {
    const toast = document.getElementById('app-toast');
    const iconBg = document.getElementById('toast-icon-bg');
    const icon = document.getElementById('toast-icon');
    const titleEl = document.getElementById('toast-title');
    const messageEl = document.getElementById('toast-message');
    
    if(!toast || !titleEl || !messageEl) return;

    titleEl.textContent = title;
    messageEl.textContent = message;
    
    // Atur Kelas Warna Border
    toast.className = "fixed top-4 right-4 z-[200] max-w-sm bg-gray-900/95 border p-3.5 rounded-xl shadow-2xl transition-all duration-300 transform flex items-center gap-3";
    iconBg.className = "p-2 rounded-lg shrink-0";

    if (theme === 'success') {
        toast.classList.add('border-emerald-800');
        iconBg.classList.add('bg-emerald-950/60', 'text-emerald-400');
        icon.setAttribute('data-lucide', 'check-circle');
    } else if (theme === 'error') {
        toast.classList.add('border-rose-800');
        iconBg.classList.add('bg-rose-950/60', 'text-rose-400');
        icon.setAttribute('data-lucide', 'alert-circle');
    } else if (theme === 'warning') {
        toast.classList.add('border-amber-800');
        iconBg.classList.add('bg-amber-950/60', 'text-amber-400');
        icon.setAttribute('data-lucide', 'alert-triangle');
    } else {
        toast.classList.add('border-sky-800');
        iconBg.classList.add('bg-sky-950/60', 'text-sky-400');
        icon.setAttribute('data-lucide', 'info');
    }
    
    if (window.lucide) {
        lucide.createIcons();
    }
    
    toast.classList.remove('translate-x-12', 'opacity-0');
    setTimeout(() => {
        toast.classList.add('translate-x-12', 'opacity-0');
    }, 4000);
}

function customConfirm(title, message) {
    return new Promise((resolve) => {
        const modal = document.getElementById('confirm-modal');
        const titleEl = document.getElementById('confirm-modal-title');
        const msgEl = document.getElementById('confirm-modal-message');
        
        if(!modal || !titleEl || !msgEl) {
            resolve(false);
            return;
        }

        titleEl.textContent = title;
        msgEl.textContent = message;
        modal.classList.remove('hidden');
        confirmPromiseResolver = resolve;
    });
}

function hideAppModeLayers() {
    document.getElementById('mode-selection-screen')?.classList.add('hidden');
    document.getElementById('operator-app-header')?.classList.add('hidden');
    document.getElementById('operator-app-main')?.classList.add('hidden');
    document.getElementById('assistant-workspace')?.classList.add('hidden');
    document.getElementById('operator-mode-switch')?.classList.add('hidden');
    document.getElementById('operator-mode-switch')?.classList.remove('flex');
}

function showAppModeSelection() {
    const query = new URLSearchParams(window.location.search);
    if (isOutputView() || query.get('remote') === '1') return;
    currentAppAccessMode = '';
    document.body.classList.remove('wpp-remote-operator-mode');
    if (typeof stopRemoteCloudControl === 'function') stopRemoteCloudControl();
    document.getElementById('operator-app-header')?.classList.add('hidden');
    document.getElementById('operator-app-main')?.classList.add('hidden');
    document.getElementById('assistant-workspace')?.classList.add('hidden');
    const screen = document.getElementById('mode-selection-screen');
    if (screen) screen.classList.remove('hidden');
    const account = document.getElementById('mode-selection-account');
    if (account) account.textContent = currentUser?.email || (userLoggedIn ? 'Mode Offline' : '');
    document.getElementById('operator-mode-switch')?.classList.add('hidden');
    document.getElementById('operator-mode-switch')?.classList.remove('flex');
    if (window.lucide) lucide.createIcons();
}

function enterAppMode(mode) {
    const selectedMode = mode === 'assistant' ? 'assistant' : 'operator';
    currentAppAccessMode = selectedMode;
    const multiRemoteMode = typeof wppIsMultiRemoteMode === 'function' && wppIsMultiRemoteMode();
    document.body.classList.toggle('wpp-remote-operator-mode', selectedMode === 'operator' && multiRemoteMode);
    document.getElementById('mode-selection-screen')?.classList.add('hidden');
    const operatorSwitch = document.getElementById('operator-mode-switch');
    const assistantWorkspace = document.getElementById('assistant-workspace');

    if (selectedMode === 'operator') {
        document.getElementById('operator-app-header')?.classList.remove('hidden');
        document.getElementById('operator-app-main')?.classList.remove('hidden');
        assistantWorkspace?.classList.add('hidden');
        if (operatorSwitch) {
            operatorSwitch.classList.remove('hidden');
            operatorSwitch.classList.add('flex');
        }
        // Satu dashboard Operator dipakai oleh Master maupun perangkat Remote.
        // Remote memakai URL multiRemote=1 dan meneruskan klik ke PC Master.
        if (!(typeof wppIsMultiRemoteMode === 'function' && wppIsMultiRemoteMode()) && typeof initPeer === 'function') initPeer();
        if (typeof wppIsMultiRemoteMode === 'function' && wppIsMultiRemoteMode()) {
            if (typeof stopRemoteCloudControl === 'function') stopRemoteCloudControl();
            if (typeof startWppMultiDeviceEngine === 'function') startWppMultiDeviceEngine('remote_operator');
        } else {
            // Multi-Device adalah satu-satunya sistem Remote aktif. Matikan listener
            // legacy rooms/{uid}/remote agar tidak menimbulkan permission_denied.
            if (typeof stopRemoteCloudControl === 'function') stopRemoteCloudControl();
            if (typeof startWppMultiDeviceEngine === 'function') startWppMultiDeviceEngine('operator');
        }
        showToast('Mode Operator', 'Dashboard utama WebPresenter Pro siap digunakan.', 'success');
        return;
    }

    document.getElementById('operator-app-header')?.classList.add('hidden');
    document.getElementById('operator-app-main')?.classList.add('hidden');
    if (typeof wppStopMasterSession === 'function' && wppIsMaster) {
        wppStopMasterSession().finally(() => stopWppMultiDeviceEngine());
    } else if (typeof stopWppMultiDeviceEngine === 'function') {
        stopWppMultiDeviceEngine();
    }
    if (typeof stopRemoteCloudControl === 'function') stopRemoteCloudControl();
    if (operatorSwitch) {
        operatorSwitch.classList.add('hidden');
        operatorSwitch.classList.remove('flex');
    }
    assistantWorkspace?.classList.remove('hidden');
    switchAssistantTab('lyrics');
    renderAssistantPlaylist();
    refreshAssistantBibleTranslations();
    if (window.lucide) lucide.createIcons();
}

function toggleAssistantMenu(forceOpen) {
    const nav = document.getElementById('assistant-workspace-nav');
    const backdrop = document.getElementById('assistant-menu-backdrop');
    const button = document.getElementById('assistant-menu-toggle');
    const icon = document.getElementById('assistant-menu-icon');
    if (!nav || !backdrop) return;

    const shouldOpen = typeof forceOpen === 'boolean'
        ? forceOpen
        : !nav.classList.contains('is-open');
    nav.classList.toggle('is-open', shouldOpen);
    backdrop.classList.toggle('hidden', !shouldOpen);
    if (button) {
        button.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
        button.setAttribute('aria-label', shouldOpen ? 'Tutup menu ruang kerja' : 'Buka menu ruang kerja');
    }
    if (icon) icon.setAttribute('data-lucide', shouldOpen ? 'x' : 'menu');
    if (window.lucide) window.lucide.createIcons();
}

function closeAssistantMenuOnEscape(event) {
    if (event.key !== 'Escape') return;
    const nav = document.getElementById('assistant-workspace-nav');
    if (nav && nav.classList.contains('is-open')) toggleAssistantMenu(false);
}

window.addEventListener('keydown', closeAssistantMenuOnEscape);

function switchAssistantTab(tab, options = {}) {
    const selected = tab === 'pdf' ? 'pdf' : (tab === 'bible' ? 'bible' : 'lyrics');
    // The guided tutorial preserves the drawer state until its own transition
    // synchronizer has opened/closed it and measured the final geometry.
    if (!options.keepDrawerState) toggleAssistantMenu(false);
    const lyricsPanel = document.getElementById('assistant-panel-lyrics');
    const bibleHome = document.getElementById('assistant-bible-home');
    const biblePanel = document.getElementById('assistant-panel-bible');
    const pdfPanel = document.getElementById('assistant-panel-pdf');
    const pdfBibleHost = document.getElementById('assistant-pdf-bible-host');
    const lyricsButton = document.getElementById('assistant-tab-lyrics');
    const bibleButton = document.getElementById('assistant-tab-bible');
    const pdfButton = document.getElementById('assistant-tab-pdf');

    if (selected === 'pdf') {
        if (biblePanel && pdfBibleHost && biblePanel.parentElement !== pdfBibleHost) pdfBibleHost.appendChild(biblePanel);
        bibleHome?.classList.add('hidden');
        biblePanel?.classList.remove('hidden');
        pdfPanel?.classList.remove('hidden');
        pdfPanel?.classList.add('flex');
    } else {
        if (biblePanel && bibleHome && biblePanel.parentElement !== bibleHome) bibleHome.appendChild(biblePanel);
        bibleHome?.classList.toggle('hidden', selected !== 'bible');
        biblePanel?.classList.toggle('hidden', selected !== 'bible');
        pdfPanel?.classList.add('hidden');
        pdfPanel?.classList.remove('flex');
    }

    lyricsPanel?.classList.toggle('hidden', selected !== 'lyrics');
    if (lyricsButton) lyricsButton.className = selected === 'lyrics'
        ? 'px-3 py-3 rounded-xl border border-emerald-800 bg-emerald-950/40 text-emerald-300 text-left flex items-center gap-3'
        : 'px-3 py-3 rounded-xl border border-gray-800 bg-gray-900 text-gray-400 hover:text-white hover:bg-gray-800 text-left flex items-center gap-3';
    if (bibleButton) bibleButton.className = selected === 'bible'
        ? 'px-3 py-3 rounded-xl border border-sky-800 bg-sky-950/40 text-sky-300 text-left flex items-center gap-3'
        : 'px-3 py-3 rounded-xl border border-gray-800 bg-gray-900 text-gray-400 hover:text-white hover:bg-gray-800 text-left flex items-center gap-3';
    if (pdfButton) pdfButton.className = selected === 'pdf'
        ? 'px-3 py-3 rounded-xl border border-rose-800 bg-rose-950/40 text-rose-300 text-left flex items-center gap-3'
        : 'px-3 py-3 rounded-xl border border-gray-800 bg-gray-900 text-gray-400 hover:text-white hover:bg-gray-800 text-left flex items-center gap-3';

    if (selected === 'bible' || selected === 'pdf') refreshAssistantBibleTranslations();
    if (selected === 'pdf' && typeof loadAssistantPdfDocuments === 'function') loadAssistantPdfDocuments();
}

function updateConnectionStatusIndicator(isConnectedCloud) {
    const indicator = document.getElementById('connection-indicator');
    const statusText = document.getElementById('connection-status');
    if (!indicator || !statusText) return;

    if (isConnectedCloud) {
        indicator.className = 'w-2 h-2 rounded-full bg-green-500 animate-pulse';
        statusText.textContent = 'Firebase Cloud Ready';
    } else {
        indicator.className = 'w-2 h-2 rounded-full bg-rose-500 animate-pulse';
        statusText.textContent = 'Firebase Tidak Terhubung';
    }
}

function toggleDropdown() {
    document.getElementById('dropdown-menu').classList.toggle('hidden');
}

const WORSHIP_MOTION_PRESETS = Object.freeze({
    cinematic: { name: 'Cinematic Fade', description: 'Lirik muncul dengan fade, gerakan naik, dan zoom yang sangat halus.' },
    rise: { name: 'Gentle Rise', description: 'Lirik bergerak naik perlahan dari bawah ke posisi tengah.' },
    blur: { name: 'Soft Focus', description: 'Lirik berubah dari lembut dan blur menjadi tajam.' },
    zoom: { name: 'Focus Zoom', description: 'Lirik muncul dengan zoom kecil yang terasa sinematik.' },
    slide: { name: 'Elegant Slide', description: 'Lirik masuk dari samping dengan perpindahan lembut.' },
    glow: { name: 'Warm Glow', description: 'Lirik muncul dengan pendar cahaya yang tenang.' }
});

function initSliders() {
    if(document.getElementById('font-size-jemaat')) {
        document.getElementById('font-size-jemaat').value = fontSizeJemaat;
        document.getElementById('lbl-size-jemaat').textContent = fontSizeJemaat + 'vh';
        document.getElementById('font-size-stage').value = fontSizeStage;
        document.getElementById('lbl-size-stage').textContent = fontSizeStage + 'vh';
        document.getElementById('config-church-name').value = currentChurchName;
    }

    renderWorshipMotionPanel();
}

function renderWorshipMotionPanel() {
    const preset = WORSHIP_MOTION_PRESETS[worshipMotionPreset] ? worshipMotionPreset : 'cinematic';
    const selected = WORSHIP_MOTION_PRESETS[preset];
    const configPanel = document.getElementById('motion-config-panel');
    const hint = document.getElementById('motion-first-step-hint');
    const selectedBadge = document.getElementById('motion-selected-badge');
    const configTitle = document.getElementById('motion-config-title');
    const configDescription = document.getElementById('motion-config-description');
    const enabledToggle = document.getElementById('worship-motion-enabled');
    const durationSlider = document.getElementById('worship-motion-duration');
    const durationLabel = document.getElementById('worship-motion-duration-label');
    const triggerSelect = document.getElementById('worship-motion-trigger');

    if (selectedBadge) selectedBadge.textContent = selected.name + ' dipilih';
    if (configTitle) configTitle.textContent = selected.name;
    if (configDescription) configDescription.textContent = selected.description;
    if (enabledToggle) enabledToggle.checked = worshipMotionEnabled !== false;
    if (durationSlider) durationSlider.value = String(worshipMotionDuration || 750);
    if (durationLabel) durationLabel.textContent = (worshipMotionDuration || 750) + ' ms';
    if (triggerSelect) triggerSelect.value = worshipMotionTrigger === 'song-start' ? 'song-start' : 'every-slide';

    if (configPanel) configPanel.classList.toggle('hidden', !worshipMotionConfigOpen);
    if (hint) hint.classList.toggle('hidden', worshipMotionConfigOpen);

    Object.keys(WORSHIP_MOTION_PRESETS).forEach(key => {
        const card = document.getElementById('motion-preset-' + key);
        if (!card) return;
        const isSelected = key === preset;
        card.classList.toggle('is-selected', isSelected);
        card.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    });
}

function saveWorshipMotionSettings() {
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        wppQueueRemoteSetting('SET_MOTION_SETTING', { key: 'bundle', value: {
            enabled: worshipMotionEnabled !== false, preset: worshipMotionPreset,
            duration: worshipMotionDuration, trigger: worshipMotionTrigger
        }});
        return;
    }
    queueSettingsCloudUpdate({
        worshipMotionEnabled: worshipMotionEnabled !== false,
        worshipMotionPreset: worshipMotionPreset,
        worshipMotionTarget: 'jemaat',
        worshipMotionDuration: worshipMotionDuration,
        worshipMotionTrigger: worshipMotionTrigger
    });
    broadcastState();
}

function selectWorshipMotionPreset(preset) {
    if (!Object.prototype.hasOwnProperty.call(WORSHIP_MOTION_PRESETS, preset)) return;
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        sendWppRemoteCommand('SET_MOTION_SETTING', { key: 'preset', value: preset });
        return;
    }
    worshipMotionPreset = preset;
    worshipMotionTarget = 'jemaat';
    worshipMotionConfigOpen = true;
    renderWorshipMotionPanel();
    previewWorshipMotion();
    saveWorshipMotionSettings();
}

function changeWorshipMotionEnabled(enabled) {
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        sendWppRemoteCommand('SET_MOTION_SETTING', { key: 'enabled', value: Boolean(enabled) });
        return;
    }
    worshipMotionEnabled = Boolean(enabled);
    renderWorshipMotionPanel();
    saveWorshipMotionSettings();
}

function changeWorshipMotionDuration(value) {
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        wppQueueRemoteSetting('SET_MOTION_SETTING', { key: 'duration', value: Number(value) });
        return;
    }
    const parsed = Number(value);
    worshipMotionDuration = Number.isFinite(parsed)
        ? Math.max(200, Math.min(1500, Math.round(parsed / 50) * 50))
        : 750;
    renderWorshipMotionPanel();
    saveWorshipMotionSettings();
}

function changeWorshipMotionTrigger(trigger) {
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        sendWppRemoteCommand('SET_MOTION_SETTING', { key: 'trigger', value: trigger });
        return;
    }
    worshipMotionTrigger = trigger === 'song-start' ? 'song-start' : 'every-slide';
    renderWorshipMotionPanel();
    saveWorshipMotionSettings();
}

function previewWorshipMotion() {
    const sample = document.getElementById('motion-preview-text');
    if (!sample || !WORSHIP_MOTION_PRESETS[worshipMotionPreset]) return;
    const classes = Object.keys(WORSHIP_MOTION_PRESETS).map(key => 'wp-worship-' + key);
    sample.classList.remove(...classes);
    sample.style.setProperty('--wp-motion-duration', Math.max(200, Math.min(1500, Number(worshipMotionDuration) || 750)) + 'ms');
    void sample.offsetWidth;
    sample.classList.add('wp-worship-' + worshipMotionPreset);
}

function applyWorshipMotionSettings() {
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        sendWppRemoteCommand('SET_MOTION_SETTING', { key: 'bundle', value: {
            enabled: worshipMotionEnabled !== false, preset: worshipMotionPreset,
            duration: worshipMotionDuration, trigger: worshipMotionTrigger
        }});
        return;
    }
    if (!WORSHIP_MOTION_PRESETS[worshipMotionPreset]) {
        showToast('Pilih efek dahulu', 'Pilih salah satu preset Motion Grafis sebelum mengatur pemakaiannya.', 'info');
        return;
    }
    saveWorshipMotionSettings();
    showToast('Motion Grafis', 'Pengaturan efek lirik berhasil disimpan dan diterapkan ke Layar Jemaat.', 'success');
}

function changeFontSize(target, value) {
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        wppQueueRemoteSetting('SET_FONT_SIZE', { target, value: String(value) });
        return;
    }
    if (target === 'jemaat') {
        fontSizeJemaat = value;
        document.getElementById('lbl-size-jemaat').textContent = value + 'vh';
        queueSettingsCloudUpdate({ fontSizeJemaat: value });
    } else {
        fontSizeStage = value;
        document.getElementById('lbl-size-stage').textContent = value + 'vh';
        queueSettingsCloudUpdate({ fontSizeStage: value });
    }
    broadcastState();
}

function updateChurchName(val) {
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        wppQueueRemoteSetting('SET_CHURCH_NAME', { value: String(val || '') });
        return;
    }
    currentChurchName = val.trim() || 'WEBPRESENTER';
    queueSettingsCloudUpdate({ churchName: currentChurchName });
    broadcastState();
}

function switchTab(tabName) {
    if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
        const remoteActions = {
            alkitab: 'OPEN_BIBLE',
            lagu: 'OPEN_SONGS',
            media: 'OPEN_BACKGROUND',
            pengaturan: 'OPEN_SYSTEM_SETTINGS'
        };
        if (remoteActions[tabName]) sendWppRemoteCommand(remoteActions[tabName], {});
    }
    const tabs = ['alkitab', 'lagu', 'khotbah', 'warta', 'playlist', 'media', 'motion', 'remote', 'pengaturan'];
    tabs.forEach(t => {
        const btn = document.getElementById(`btn-tab-${t}`);
        const panel = document.getElementById(`panel-${t}`);
        if(!btn || !panel) return;
        if(t === tabName) {
            if(t === 'pengaturan') btn.className = "w-12 h-12 rounded-xl flex flex-col items-center justify-center gap-1 transition text-sky-400 bg-sky-950/50 border border-sky-800/50 mt-auto";
            else btn.className = "w-12 h-12 rounded-xl flex flex-col items-center justify-center gap-1 transition text-sky-400 bg-sky-950/50 border border-sky-800/50";
            panel.classList.remove('hidden');
        } else {
            if(t === 'pengaturan') btn.className = "w-12 h-12 rounded-xl flex flex-col items-center justify-center gap-1 transition text-gray-400 hover:bg-gray-800 mt-auto";
            else btn.className = "w-12 h-12 rounded-xl flex flex-col items-center justify-center gap-1 transition text-gray-400 hover:bg-gray-800";
            panel.classList.add('hidden');
        }
    });
}



// Application startup after all classic scripts have loaded.

window.addEventListener('load', () => {
    if (window.lucide) {
        lucide.createIcons();
    }
    if (!new URLSearchParams(window.location.search).has('view')) loadBibleFromIndexedDB();
    initSermonDB(); 
    initMediaDB(); 
    renderSongList();
    renderPlaylist();
    initSliders();
    if (isPublicObsOverlayView()) initPublicObsFirebase().catch(() => {});
    else initFirebase().catch(() => {});

    const urlParams = new URLSearchParams(window.location.search);
    const viewMode = urlParams.get('view');
    const remoteMode = urlParams.get('remote') === '1';
    if (viewMode) {
        renderPresentationView(viewMode);
    } else if (remoteMode) {
        // URL Remote lama diarahkan ke engine Multi-Device yang baru.
        // Pengguna tetap login dengan akun gereja, tanpa membuka listener rooms/{uid}/remote.
        const nextParams = new URLSearchParams(window.location.search);
        nextParams.delete('remote');
        nextParams.set('multiRemote', '1');
        window.location.replace(window.location.pathname + '?' + nextParams.toString());
        return;
    } else {
        // Halaman utama menunggu login dan pemilihan role sebelum membuka workspace.
        // initPeer() dipanggil oleh enterAppMode('operator'), bukan saat startup.
    }
});

window.addEventListener('click', (e) => {
    const btn = document.getElementById('dropdown-btn');
    const menu = document.getElementById('dropdown-menu');
    if(btn && !btn.contains(e.target) && !menu.contains(e.target)) {
        menu.classList.add('hidden');
    }
});

