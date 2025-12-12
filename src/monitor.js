let lastActivityTime = Date.now();
const CHECK_INTERVAL = 5000; // Check every 5 seconds
let checkTimer = null;
let overlayVisible = false;
let audioUnlocked = false; // Track if audio has been successfully unlocked
let initializationComplete = false; // Track if initialization is done

// Safe Context Check
function isContextValid() {
    try {
        return !!chrome.runtime?.id;
    } catch (e) {
        return false;
    }
}

// Cleanup function to stop everything if context is invalid
function stopEverything() {
    if (checkTimer) clearInterval(checkTimer);
    checkTimer = null;
    events.forEach(event => {
        window.removeEventListener(event, activityListener, { passive: true });
    });
    // Try to remove overlay from DOM if it exists to be clean, 
    // though usually we want to leave it if it's already there? 
    // No, better to leave it alone or remove it. Let's strictly stop logic.
    console.log("Cozy Monitor: Extension context invalidated. Stopping script.");
}

// Function to update activity
function updateActivity() {
    if (!isContextValid()) {
        stopEverything();
        return;
    }

    lastActivityTime = Date.now();
    try {
        chrome.storage.local.set({ lastActivity: lastActivityTime });
    } catch (e) {
        // Double check invalidation catch
        stopEverything();
    }

    if (overlayVisible) {
        removeOverlay();
    }
}

// Activity listener wrapper
const activityListener = () => {
    // Debounce slightly
    if (Date.now() - lastActivityTime > 1000) {
        updateActivity();
    }
};

// Activity listeners
const events = ['mousemove', 'keydown', 'scroll', 'click', 'touchstart'];
events.forEach(event => {
    window.addEventListener(event, activityListener, { passive: true });
});

// Sync with other tabs
chrome.storage.onChanged.addListener((changes, area) => {
    if (!isContextValid()) return;

    if (area === 'local' && changes.lastActivity) {
        lastActivityTime = changes.lastActivity.newValue;
        // If activity happened in another tab, ensure we hide overlay here if shown
        if (overlayVisible) {
            removeOverlay();
        }
    }
});

// Initialize extension - ensure defaults exist before starting
async function initialize() {
    console.log("Cozy Monitor: Initializing...");

    // Request background script to ensure defaults exist
    try {
        await chrome.runtime.sendMessage({ action: 'ensureDefaults' });
        console.log("Cozy Monitor: Defaults ensured");
    } catch (error) {
        console.warn("Cozy Monitor: Could not ensure defaults via background:", error);
    }

    initializationComplete = true;
    startMonitoring();
}

// Timer loop
function startMonitoring() {
    if (checkTimer) clearInterval(checkTimer);

    checkTimer = setInterval(async () => {
        if (!isContextValid()) {
            stopEverything();
            return;
        }

        try {
            const { timeoutMinutes } = await chrome.storage.sync.get(['timeoutMinutes']);
            const timeoutMs = (timeoutMinutes || 1) * 60 * 1000;

            // We get the authoritative last activity from storage to respect other tabs
            const { lastActivity } = await chrome.storage.local.get(['lastActivity']);
            const effectiveLastActivity = lastActivity || lastActivityTime;

            if (Date.now() - effectiveLastActivity > timeoutMs) {
                if (!overlayVisible) {
                    console.log("Cozy Monitor: Timeout reached, showing overlay");
                    showOverlay();
                }
            }
        } catch (error) {
            console.error("Cozy Monitor: Error in monitoring loop:", error);
            stopEverything();
        }
    }, CHECK_INTERVAL);
}

// Start initialization
initialize();

// --- Translations ---
const TRANSLATIONS = {
    en: {
        title: "Hey there!",
        message: "It's been a while since you moved.<br>Maybe stretch your legs a bit?",
        button: "I'm Back!"
    },
    ru: {
        title: "Эй, привет!",
        message: "Давненько не было движения.<br>Может, немного разомнешься?",
        button: "Я тут!"
    }
};

// --- Overlay Logic ---

async function showOverlay() {
    if (document.getElementById('cozy-overlay')) return;
    overlayVisible = true;

    // Fetch language preference (default 'en')
    const { language } = await chrome.storage.sync.get(['language']);
    const lang = language || 'en';
    const t = TRANSLATIONS[lang] || TRANSLATIONS['en'];

    const overlay = document.createElement('div');
    overlay.id = 'cozy-overlay';
    overlay.innerHTML = `
    <div class="cozy-container">
      <div class="sky">
        <div class="sun"></div>
        <div class="clouds_one"></div>
        <div class="clouds_two"></div>
        <div class="clouds_three"></div>
      </div>
      <div class="message-container">
        <h1>${t.title}</h1>
        <p>${t.message}</p>
        <button id="cozy-wake-btn">${t.button}</button>
      </div>
    </div>
  `;

    document.body.appendChild(overlay);

    // Play sound
    playSound();

    // Add event listener to button
    document.getElementById('cozy-wake-btn').addEventListener('click', () => {
        playClickSound();
        updateActivity(); // This will trigger removeOverlay via the update logic
        removeOverlay();
    });
}

function removeOverlay() {
    const overlay = document.getElementById('cozy-overlay');
    if (overlay) {
        overlay.style.opacity = '0';
        setTimeout(() => {
            if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        }, 1000); // Wait for transition
    }
    overlayVisible = false;
    stopSound();
}

// --- Audio Logic ---
let audioContext = null;
let noteInterval = null;

// Create AudioContext early to maximize chance of unlock
try {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    console.log("Cozy Monitor: AudioContext created, initial state:", audioContext.state);
} catch (error) {
    console.error("Cozy Monitor: Failed to create AudioContext:", error);
}

// Unlock AudioContext on first user interaction
// Critical events for audio unlock - NOT passive for click/mousedown/touchstart
const criticalUnlockEvents = ['click', 'mousedown', 'touchstart'];
const passiveUnlockEvents = ['keydown', 'touchend', 'mouseup', 'scroll', 'wheel'];

function unlockAudio() {
    if (!audioContext) {
        try {
            audioContext = new (window.AudioContext || window.webkitAudioContext)();
            console.log("Cozy Monitor: AudioContext created on interaction, state:", audioContext.state);
        } catch (error) {
            console.error("Cozy Monitor: Failed to create AudioContext:", error);
            return;
        }
    }

    if (audioContext.state === 'suspended') {
        audioContext.resume()
            .then(() => {
                console.log("Cozy Monitor: AudioContext resumed successfully, state:", audioContext.state);
                audioUnlocked = true;
            })
            .catch(e => {
                console.warn("Cozy Monitor: Audio unlock failed, will retry", e);
            });
    } else if (audioContext.state === 'running') {
        console.log("Cozy Monitor: AudioContext already running");
        audioUnlocked = true;
    }

    // Only remove listeners if audio is definitively unlocked
    if (audioContext.state === 'running' && audioUnlocked) {
        criticalUnlockEvents.forEach(e => document.removeEventListener(e, unlockAudio));
        passiveUnlockEvents.forEach(e => document.removeEventListener(e, unlockAudio, { passive: true }));
        console.log("Cozy Monitor: Audio unlock complete, listeners removed");
    }
}

// Add listeners - critical events are NOT passive to ensure audio unlock
criticalUnlockEvents.forEach(e => document.addEventListener(e, unlockAudio, { passive: false }));
passiveUnlockEvents.forEach(e => document.addEventListener(e, unlockAudio, { passive: true }));

function playClickSound() {
    // For UI sounds we create a temporary context or use the main one if available
    const ctx = audioContext || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.1);

    gain.gain.setValueAtTime(0.1, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1);

    osc.start();
    osc.stop(ctx.currentTime + 0.1);
}

// Melody Definitions
const MELODIES = {
    village: {
        bpm: 100,
        type: 'triangle', // Flute-like
        notes: [
            { freq: 523.25, dur: 1 }, // C5
            { freq: 587.33, dur: 1 }, // D5
            { freq: 659.25, dur: 1 }, // E5
            { freq: 783.99, dur: 1 }, // G5
            { freq: 880.00, dur: 2 }, // A5
            { freq: 783.99, dur: 1 }, // G5
            { freq: 659.25, dur: 2 }, // E5
        ]
    },
    lullaby: {
        bpm: 70,
        type: 'sine', // Soft, bell-like
        notes: [
            { freq: 392.00, dur: 2 }, // G4
            { freq: 329.63, dur: 2 }, // E4
            { freq: 392.00, dur: 2 }, // G4
            { freq: 329.63, dur: 2 }, // E4
            { freq: 392.00, dur: 1 }, // G4
            { freq: 440.00, dur: 1 }, // A4
            { freq: 392.00, dur: 4 }, // G4
        ]
    },
    bubblegum: {
        bpm: 140,
        type: 'square', // 8-bit, bouncy
        notes: [
            { freq: 523.25, dur: 0.5 }, // C5
            { freq: 0, dur: 0.5 }, // Rest
            { freq: 659.25, dur: 0.5 }, // E5
            { freq: 0, dur: 0.5 }, // Rest
            { freq: 783.99, dur: 0.5 }, // G5
            { freq: 0, dur: 0.5 }, // Rest
            { freq: 880.00, dur: 1 },   // A5
            { freq: 783.99, dur: 1 },   // G5
        ]
    }
};

async function playSound() {
    console.log("Cozy Monitor: playSound() called");

    // Get setting, strictly defaulting to 'village' if missing
    const { melodyId } = await chrome.storage.sync.get(['melodyId']);
    const safeMelodyId = melodyId || 'village';
    const melody = MELODIES[safeMelodyId] || MELODIES['village'];
    console.log("Cozy Monitor: Selected melody:", safeMelodyId);

    if (!audioContext) {
        try {
            audioContext = new (window.AudioContext || window.webkitAudioContext)();
            console.log("Cozy Monitor: AudioContext created in playSound, state:", audioContext.state);
        } catch (error) {
            console.error("Cozy Monitor: Failed to create AudioContext:", error);
            showAudioErrorIndicator();
            return;
        }
    }

    console.log("Cozy Monitor: AudioContext state before resume:", audioContext.state);

    // Attempt to resume with retry mechanism
    let resumeAttempts = 0;
    const maxResumeAttempts = 3;

    while (audioContext.state === 'suspended' && resumeAttempts < maxResumeAttempts) {
        resumeAttempts++; // Increment at start to fix counting
        try {
            console.log("Cozy Monitor: Attempting to resume AudioContext (attempt", resumeAttempts, ")");
            await audioContext.resume();

            // Wait a bit to see if it actually resumed
            await new Promise(resolve => setTimeout(resolve, 100));

            if (audioContext.state === 'running') {
                console.log("Cozy Monitor: AudioContext successfully resumed!");
                break;
            }
        } catch (e) {
            console.warn("Cozy Monitor: Audio resume attempt", resumeAttempts, "failed:", e.message || e);
            // Continue to next attempt
        }
    }

    if (audioContext.state !== 'running') {
        console.error("Cozy Monitor: AudioContext is still not running after", resumeAttempts, "attempts. State:", audioContext.state);
        console.error("Cozy Monitor: Audio will not play. User interaction required before alarm triggers.");
        showAudioErrorIndicator();
        // Don't return - still try to setup playback
    } else {
        console.log("Cozy Monitor: AudioContext is running, starting playback");
    }

    let noteIndex = 0;
    const beatTime = 60 / melody.bpm;

    const playNextNote = () => {
        if (!overlayVisible || !audioContext) {
            console.log("Cozy Monitor: Stopping playback - overlay not visible or no context");
            return;
        }

        const note = melody.notes[noteIndex % melody.notes.length];
        const duration = note.dur * beatTime;

        if (note.freq > 0) {
            try {
                const osc = audioContext.createOscillator();
                const gain = audioContext.createGain();

                osc.connect(gain);
                gain.connect(audioContext.destination);

                osc.type = melody.type;
                osc.frequency.setValueAtTime(note.freq, audioContext.currentTime);

                // Envelope - Increased volume from 0.1 to 0.4
                const now = audioContext.currentTime;
                gain.gain.setValueAtTime(0, now);
                gain.gain.linearRampToValueAtTime(0.4, now + 0.05);
                gain.gain.linearRampToValueAtTime(0.3, now + (duration * 0.8));
                gain.gain.linearRampToValueAtTime(0, now + duration);

                osc.start(now);
                osc.stop(now + duration + 0.1);
            } catch (error) {
                console.error("Cozy Monitor: Error playing note:", error);
            }
        }

        noteIndex++;
        // Schedule next note
        noteInterval = setTimeout(playNextNote, duration * 1000);
    };

    playNextNote();
}

// Show visual indicator when audio fails
async function showAudioErrorIndicator() {
    console.log("Cozy Monitor: Showing audio error indicator");

    // Get language for error message
    const { language } = await chrome.storage.sync.get(['language']);
    const lang = language || 'en';

    const messages = {
        en: {
            title: "🔇 Sound Disabled",
            text: "Click anywhere on the page before the alarm to enable sound.",
            hint: "Browser policy requires user interaction for audio."
        },
        ru: {
            title: "🔇 Звук отключён",
            text: "Кликните в любом месте страницы до срабатывания будильника, чтобы включить звук.",
            hint: "Политика браузера требует взаимодействия пользователя для воспроизведения аудио."
        }
    };

    const msg = messages[lang] || messages['en'];

    // Find the message container in the overlay
    const container = document.querySelector('.message-container');
    if (container && !document.getElementById('audio-error-indicator')) {
        const indicator = document.createElement('div');
        indicator.id = 'audio-error-indicator';
        indicator.style.cssText = `
            margin-top: 20px;
            padding: 15px 20px;
            background: linear-gradient(135deg, #fff3cd 0%, #ffeaa7 100%);
            border: 2px solid #ffc107;
            border-radius: 15px;
            color: #856404;
            font-size: 0.95rem;
            font-weight: 600;
            text-align: left;
            box-shadow: 0 4px 6px rgba(0,0,0,0.1);
        `;
        indicator.innerHTML = `
            <div style="font-weight: 700; margin-bottom: 8px; font-size: 1.05rem;">${msg.title}</div>
            <div style="margin-bottom: 5px;">${msg.text}</div>
            <div style="font-size: 0.85rem; opacity: 0.8; font-style: italic;">${msg.hint}</div>
        `;
        container.appendChild(indicator);
    }
}

function stopSound() {
    if (noteInterval) {
        clearTimeout(noteInterval);
        noteInterval = null;
    }
    // We don't close AudioContext anymore to keep it "warmed up" for next time.
    // Just stopping simple scheduling is enough.
}
