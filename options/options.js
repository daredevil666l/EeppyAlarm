const MELODIES = {
    village: {
        bpm: 100,
        type: 'triangle',
        notes: [
            { freq: 523.25, dur: 1 }, { freq: 587.33, dur: 1 }, { freq: 659.25, dur: 1 },
            { freq: 783.99, dur: 1 }, { freq: 880.00, dur: 2 }, { freq: 783.99, dur: 1 },
            { freq: 659.25, dur: 2 }
        ]
    },
    lullaby: {
        bpm: 70,
        type: 'sine',
        notes: [
            { freq: 392.00, dur: 2 }, { freq: 329.63, dur: 2 }, { freq: 392.00, dur: 2 },
            { freq: 329.63, dur: 2 }, { freq: 392.00, dur: 1 }, { freq: 440.00, dur: 1 },
            { freq: 392.00, dur: 4 }
        ]
    },
    bubblegum: {
        bpm: 140,
        type: 'square',
        notes: [
            { freq: 523.25, dur: 0.5 }, { freq: 0, dur: 0.5 }, { freq: 659.25, dur: 0.5 },
            { freq: 0, dur: 0.5 }, { freq: 783.99, dur: 0.5 }, { freq: 0, dur: 0.5 },
            { freq: 880.00, dur: 1 }, { freq: 783.99, dur: 1 }
        ]
    }
};

const TRANSLATIONS = {
    en: {
        chooseLanguage: "Language",
        settingsTitle: "Island Settings",
        napTimeLabel: "Nap Time (minutes)",
        islandTuneLabel: "Island Tune",
        tuneVillage: "Village Morning",
        tuneLullaby: "K.K. Lullaby",
        tuneBubblegum: "Bubblegum Pop",
        saveButton: "Save changes",
        saveStatus: "Settings saved."
    },
    ru: {
        chooseLanguage: "Выберите язык",
        settingsTitle: "Настройки Острова",
        napTimeLabel: "Время отдыха (минуты)",
        islandTuneLabel: "Мелодия острова",
        tuneVillage: "Утро в деревне",
        tuneLullaby: "К.К. Колыбельная",
        tuneBubblegum: "Бабблгам Поп",
        saveButton: "Сохранить",
        saveStatus: "Настройки сохранены."
    }
};

let currentLanguage = 'en';

let audioContext = null;
let currentPreviewNode = null;
let currentPreviewTimeouts = [];

document.addEventListener('DOMContentLoaded', () => {
    restoreOptions(); // This acts as the entry point
    setupMelodyList();
    setupHoverSounds();
    setupLanguageSelection();
});

document.getElementById('save').addEventListener('click', () => {
    playClickSound();
    saveOptions();
});

function setupLanguageSelection() {
    document.querySelectorAll('.language-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const lang = e.target.dataset.lang;
            setLanguage(lang);
            // Save immediately so next time we skip selection
            chrome.storage.sync.set({ language: lang });
        });
    });
}

function setLanguage(lang) {
    currentLanguage = lang;
    applyTranslations(lang);

    // Switch views
    document.getElementById('language-view').classList.add('hidden');
    document.getElementById('settings-view').classList.remove('hidden');
    playClickSound();
}

function applyTranslations(lang) {
    const t = TRANSLATIONS[lang] || TRANSLATIONS['en'];
    document.querySelectorAll('[data-key]').forEach(el => {
        const key = el.dataset.key;
        if (t[key]) {
            el.textContent = t[key];
        }
    });
}

function getAudioContext() {
    if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    return audioContext;
}

function playClickSound() {
    const ctx = getAudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(800, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(400, ctx.currentTime + 0.1);
    gain.gain.setValueAtTime(0.1, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1);
    osc.start();
    osc.stop(ctx.currentTime + 0.1);
}

function playHoverSound() {
    const ctx = getAudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1200, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1200, ctx.currentTime + 0.03);
    gain.gain.setValueAtTime(0.02, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.03);
    osc.start();
    osc.stop(ctx.currentTime + 0.05);
}

function stopPreview() {
    if (currentPreviewNode) {
        try { currentPreviewNode.stop(); } catch (e) { }
        currentPreviewNode = null;
    }
    currentPreviewTimeouts.forEach(t => clearTimeout(t));
    currentPreviewTimeouts = [];
}

function playPreview(melodyKey) {
    // Legacy placeholder if needed, replaced by playPreviewFinal
}

function playPreviewSimple(melodyKey) {
    stopPreview();
    const ctx = getAudioContext();
    if (ctx.state === 'suspended') ctx.resume();

    const melody = MELODIES[melodyKey];
    if (!melody) return;

    const masterGain = ctx.createGain();
    masterGain.connect(ctx.destination);
    masterGain.gain.value = 1;
    // We use this master gain to mute if stopped

    // We store the masterGain to disconnect it on stop
    const trackedNodes = [];

    let nextNoteTime = ctx.currentTime + 0.1;
    const beatTime = 60 / melody.bpm;

    melody.notes.forEach(note => {
        const duration = note.dur * beatTime;
        if (note.freq > 0) {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(masterGain); // Connect to master

            osc.type = melody.type;
            osc.frequency.value = note.freq;

            gain.gain.setValueAtTime(0, nextNoteTime);
            gain.gain.linearRampToValueAtTime(0.1, nextNoteTime + 0.05);
            gain.gain.linearRampToValueAtTime(0, nextNoteTime + duration);

            osc.start(nextNoteTime);
            osc.stop(nextNoteTime + duration + 0.1);
            trackedNodes.push(osc);
        }
        nextNoteTime += duration;
    });

    // Override stopPreview to disconnect this master gain
    const oldStop = stopPreview;
    stopPreview = () => {
        masterGain.disconnect();
        trackedNodes.forEach(n => { try { n.stop(); } catch (e) { } });
        // Restore original empty function or keep this closure alive? 
        // Simpler: Just define stopPreview globally properly.
    };
}

// Redefine proper stopPreview global
let globalMasterGain = null;
function stopPreviewClean() {
    if (globalMasterGain) {
        globalMasterGain.disconnect();
        globalMasterGain = null;
    }
}

function playPreviewFinal(melodyKey) {
    stopPreviewClean();
    const ctx = getAudioContext();
    if (ctx.state === 'suspended') ctx.resume();

    const melody = MELODIES[melodyKey];
    globalMasterGain = ctx.createGain();
    globalMasterGain.connect(ctx.destination);

    let nextNoteTime = ctx.currentTime + 0.05;
    const beatTime = 60 / melody.bpm;

    melody.notes.forEach(note => {
        const duration = note.dur * beatTime;
        if (note.freq > 0) {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(globalMasterGain);

            osc.type = melody.type;
            osc.frequency.setValueAtTime(note.freq, nextNoteTime);

            gain.gain.setValueAtTime(0, nextNoteTime);
            gain.gain.linearRampToValueAtTime(0.1, nextNoteTime + 0.05);
            gain.gain.linearRampToValueAtTime(0.05, nextNoteTime + (duration * 0.8));
            gain.gain.linearRampToValueAtTime(0, nextNoteTime + duration);

            osc.start(nextNoteTime);
            osc.stop(nextNoteTime + duration + 0.1);
        }
        nextNoteTime += duration;
    });
}


function setupMelodyList() {
    const list = document.getElementById('melodyList');
    const input = document.getElementById('melodyId');

    list.addEventListener('click', (e) => {
        // Handle Option Selection
        const option = e.target.closest('.melody-option');
        if (option && !e.target.closest('.preview-btn')) {
            document.querySelectorAll('.melody-option').forEach(el => el.classList.remove('selected'));
            option.classList.add('selected');
            input.value = option.dataset.value;
            playClickSound();
        }

        // Handle Preview Button
        const btn = e.target.closest('.preview-btn');
        if (btn) {
            e.stopPropagation(); // Don't select row when clicking play
            const melodyKey = btn.dataset.melody;
            playPreviewFinal(melodyKey);
        }
    });
}

function setupHoverSounds() {
    const selector = 'button, .language-btn, .melody-option, input';
    document.body.addEventListener('mouseenter', (e) => {
        if (e.target.matches && e.target.matches(selector) || e.target.closest(selector)) {
            playHoverSound();
        }
    }, true);
}

function saveOptions() {
    const timeout = document.getElementById('timeout').value;
    const melodyId = document.getElementById('melodyId').value;

    chrome.storage.sync.set({
        timeoutMinutes: timeout,
        soundType: 'melody',
        melodyId: melodyId
    }, () => {
        const status = document.getElementById('status');
        const t = TRANSLATIONS[currentLanguage] || TRANSLATIONS['en'];
        status.textContent = t.saveStatus;
        setTimeout(() => {
            status.textContent = '';
        }, 2000);
    });
}

function restoreOptions() {
    chrome.storage.sync.get({
        timeoutMinutes: 1,
        melodyId: 'village',
        language: null // Load language
    }, (items) => {
        // Apply Language
        if (items.language) {
            setLanguage(items.language);
        } else {
            // First run: Language view is already visible by default structure of styles? 
            // Actually in HTML we have:
            // language-view visible (default block)
            // settings-view hidden
            // So if no language, we just do nothing and let user choose.
        }

        document.getElementById('timeout').value = items.timeoutMinutes;
        const savedId = items.melodyId || 'village';
        document.getElementById('melodyId').value = savedId;

        // Update UI selection
        document.querySelectorAll('.melody-option').forEach(el => {
            if (el.dataset.value === savedId) {
                el.classList.add('selected');
            } else {
                el.classList.remove('selected');
            }
        });
    });
}
