// Default settings for the extension
const DEFAULT_SETTINGS = {
    timeoutMinutes: 1, // Default 1 minute for testing
    soundType: 'default', // 'default' or 'custom'
    customSoundUrl: '',
    language: 'en', // Default language
    melodyId: 'village' // Default melody
};

// Function to ensure all default settings exist
async function ensureDefaults() {
    try {
        const current = await chrome.storage.sync.get(Object.keys(DEFAULT_SETTINGS));
        const updates = {};

        // Check each default and add if missing
        for (const [key, defaultValue] of Object.entries(DEFAULT_SETTINGS)) {
            if (current[key] === undefined) {
                updates[key] = defaultValue;
            }
        }

        // Only write if we have updates
        if (Object.keys(updates).length > 0) {
            console.log("Cozy Monitor: Setting missing defaults:", updates);
            await chrome.storage.sync.set(updates);
        }
    } catch (error) {
        console.error("Cozy Monitor: Failed to ensure defaults:", error);
    }
}

// Run on install or update
chrome.runtime.onInstalled.addListener(async () => {
    console.log("Cozy Night Shift Monitor installed/updated.");
    await ensureDefaults();
});

// Run on startup to handle edge cases where storage was cleared
chrome.runtime.onStartup.addListener(async () => {
    console.log("Cozy Night Shift Monitor starting up.");
    await ensureDefaults();
});

// Also expose ensureDefaults for content scripts to call if needed
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'ensureDefaults') {
        ensureDefaults().then(() => {
            sendResponse({ success: true });
        }).catch((error) => {
            sendResponse({ success: false, error: error.message });
        });
        return true; // Will respond asynchronously
    }
});
