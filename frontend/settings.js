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
const language = document.getElementById("language");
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

function setStatus(message, type = "info") {
    if (!settingsStatus) return;
    settingsStatus.textContent = message;
    settingsStatus.className = `status-text ${type}`;
}

// Keep toggle in sync with global theme immediately
updateThemeUI(window.isGlobalDarkTheme ? window.isGlobalDarkTheme() : true);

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
            notificationToggle.checked = prefs.notificationToggle;
            language.value = prefs.language || "English";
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

// SAVE ALL SETTINGS TO LOCALSTORAGE + FIRESTORE
saveBtn?.addEventListener("click", async () => {
    if (!currentUser) {
        setStatus("Please login first.", "error");
        return;
    }

    try {
        saveBtn.disabled = true;
        saveBtn.textContent = "Saving...";

        await saveAllUserPreferences(currentUser.uid, {
            isDark: themeToggle.checked,
            notificationToggle: notificationToggle.checked,
            language: language.value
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
