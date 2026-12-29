import { auth } from "./firebase.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";

import {
    syncUserPreferences,
    saveThemePreference,
    saveAllUserPreferences
} from "./user-preferences.js";

// HTML ELEMENTS
const themeToggle = document.getElementById("themeToggle");
const themeLabel = document.getElementById("themeLabel");
const notificationToggle = document.getElementById("notificationToggle");
const autoDownloadToggle = document.getElementById("autoDownloadToggle");
const highContrastQrToggle = document.getElementById("highContrastQrToggle");
const saveBtn = document.getElementById("saveBtn");
const backBtn = document.getElementById("backBtn");
const settingsStatus = document.getElementById("settingsStatus");

let currentUser = null;

function updateThemeUI(isDark) {
    if (themeToggle) {
        themeToggle.checked = Boolean(isDark);
    }
    if (themeLabel) {
        themeLabel.textContent = isDark
            ? "Dark Mode Enabled"
            : "Light Mode Enabled";
    }
}

function applyHighContrastQR(enabled) {
    const active = Boolean(enabled);
    localStorage.setItem("alanzHighContrastQR", String(active));
    document.documentElement.classList.toggle("qr-high-contrast-mode", active);
}

function setStatus(message, type = "info") {
    if (!settingsStatus) return;
    settingsStatus.textContent = message;
    settingsStatus.className = `status-text ${type}`;
}

// Keep toggle in sync with global theme immediately
updateThemeUI(window.isGlobalDarkTheme ? window.isGlobalDarkTheme() : true);
applyHighContrastQR(localStorage.getItem("alanzHighContrastQR") === "true");

window.addEventListener("alanzThemeChanged", (event) => {
    updateThemeUI(Boolean(event.detail?.isDark));
});

// LOAD USER SETTINGS
onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.replace("index.html");
        return;
    }

    currentUser = user;

    try {
        const prefs = await syncUserPreferences(user);
        if (prefs) {
            updateThemeUI(prefs.isDark);
            if (notificationToggle) {
                notificationToggle.checked = prefs.notificationToggle !== false;
            }
            if (autoDownloadToggle) {
                autoDownloadToggle.checked = prefs.autoDownloadTicket !== false;
            }
            const qrEnabled = Boolean(prefs.highContrastQR);
            if (highContrastQrToggle) {
                highContrastQrToggle.checked = qrEnabled;
            }
            applyHighContrastQR(qrEnabled);
        }
    } catch (error) {
        console.error("Settings Load Error:", error);
        setStatus("Unable to load saved preferences from cloud.", "error");
    }
});

// INSTANT GLOBAL THEME TOGGLE (SAVED TO LOCALSTORAGE + FIRESTORE)
themeToggle?.addEventListener("change", async () => {
    const isDark = themeToggle.checked;
    updateThemeUI(isDark);

    if (currentUser) {
        await saveThemePreference(currentUser.uid, isDark);
        setStatus(
            `Switched to ${isDark ? "Dark" : "Light"} Mode and synced.`,
            "success"
        );
    } else if (typeof window.setGlobalTheme === "function") {
        window.setGlobalTheme(isDark);
    }
});

// INSTANT HIGH-CONTRAST QR PREVIEW
highContrastQrToggle?.addEventListener("change", () => {
    const enabled = highContrastQrToggle.checked;
    applyHighContrastQR(enabled);
    localStorage.setItem("alanzHighContrastQR", String(enabled));
});

// SAVE ALL SETTINGS TO LOCALSTORAGE + FIRESTORE
saveBtn?.addEventListener("click", async () => {
    if (!currentUser) {
        setStatus("Please login first.", "error");
        return;
    }

    const isDark = themeToggle ? themeToggle.checked : true;
    const notifications = notificationToggle ? notificationToggle.checked : true;
    const autoDownloadTicket = autoDownloadToggle ? autoDownloadToggle.checked : true;
    const highContrastQR = highContrastQrToggle ? highContrastQrToggle.checked : false;

    try {
        saveBtn.disabled = true;
        saveBtn.textContent = "Saving...";

        applyHighContrastQR(highContrastQR);

        await saveAllUserPreferences(currentUser.uid, {
            isDark,
            notificationToggle: notifications,
            autoDownloadTicket,
            highContrastQR
        });

        setStatus("All settings saved and synced across your account!", "success");
    } catch (error) {
        console.error("Settings Save Error:", error);
        setStatus("Unable to save settings. Please try again.", "error");
    } finally {
        saveBtn.disabled = false;
        saveBtn.innerHTML =
            '<i class="fa-solid fa-floppy-disk"></i> Save Settings';
    }
});

// BACK TO DASHBOARD
backBtn?.addEventListener("click", () => {
    window.location.href = "dashboard.html";
});