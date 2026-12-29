// =======================================
// ALANZ CREATION - USER PREFERENCES & PROFILE HELPER
// =======================================

import { db } from "./firebase.js";
import {
    doc,
    getDoc,
    setDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

const NOTIFICATION_KEY = "alanzNotifications";
const AUTO_DOWNLOAD_KEY = "alanzAutoDownloadTicket";
const HIGH_CONTRAST_QR_KEY = "alanzHighContrastQR";

function applyHighContrastSideEffect(enabled) {
    const active = Boolean(enabled);
    localStorage.setItem(HIGH_CONTRAST_QR_KEY, String(active));

    if (typeof document !== "undefined") {
        document.documentElement?.classList.toggle("qr-high-contrast-mode", active);
    }

    if (typeof window !== "undefined") {
        window.dispatchEvent(
            new CustomEvent("alanz:high-contrast-qr-change", {
                detail: { highContrastQR: active }
            })
        );
    }

    return active;
}

export async function syncUserPreferences(user) {
    if (!user) return null;

    let data = {};

    try {
        const userRef = doc(db, "users", user.uid);
        const userSnap = await getDoc(userRef);

        if (userSnap.exists()) {
            data = userSnap.data() || {};
        }
    } catch (error) {
        console.error("Failed to sync user preferences:", error);
    }

    // Resolve theme preference cleanly (Firestore overrides local if explicitly stored, otherwise preserves local / defaults to dark)
    let isDark = window.isGlobalDarkTheme ? window.isGlobalDarkTheme() : true;

    if (data.theme === "light") {
        isDark = false;
    } else if (data.theme === "dark") {
        isDark = true;
    } else if (typeof data.themeToggle === "boolean") {
        isDark = data.themeToggle;
    }

    if (typeof window.setGlobalTheme === "function") {
        window.setGlobalTheme(isDark);
    }

    const notificationToggle =
        typeof data.notificationToggle === "boolean"
            ? data.notificationToggle
            : localStorage.getItem(NOTIFICATION_KEY) !== "false";

    const autoDownloadTicket =
        typeof data.autoDownloadTicket === "boolean"
            ? data.autoDownloadTicket
            : localStorage.getItem(AUTO_DOWNLOAD_KEY) !== "false";

    const highContrastQR =
        typeof data.highContrastQR === "boolean"
            ? data.highContrastQR
            : localStorage.getItem(HIGH_CONTRAST_QR_KEY) === "true";

    localStorage.setItem(NOTIFICATION_KEY, String(notificationToggle));
    localStorage.setItem(AUTO_DOWNLOAD_KEY, String(autoDownloadTicket));
    applyHighContrastSideEffect(highContrastQR);

    const name =
        data.name ||
        data.fullName ||
        data.displayName ||
        user.displayName ||
        user.email?.split("@")[0] ||
        "Member";

    const photoURL =
        data.photoURL ||
        data.profileImage ||
        data.profilePicture ||
        user.photoURL ||
        "";

    return {
        name,
        photoURL,
        phone: data.phone || "",
        city: data.city || "",
        profileCompleted: data.profileCompleted === true,
        isDark,
        theme: isDark ? "dark" : "light",
        notificationToggle,
        autoDownloadTicket,
        highContrastQR,
        raw: data
    };
}

export async function saveThemePreference(uid, isDark) {
    const dark = Boolean(isDark);

    if (typeof window.setGlobalTheme === "function") {
        window.setGlobalTheme(dark);
    }

    if (!uid) return;

    try {
        await setDoc(
            doc(db, "users", uid),
            {
                theme: dark ? "dark" : "light",
                themeToggle: dark,
                updatedAt: serverTimestamp()
            },
            { merge: true }
        );
    } catch (error) {
        console.error("Failed to save theme preference to Firestore:", error);
    }
}

export async function saveAllUserPreferences(
    uid,
    {
        isDark,
        notificationToggle,
        autoDownloadTicket = true,
        highContrastQR = false
    }
) {
    const dark = Boolean(isDark);
    const notifEnabled = Boolean(notificationToggle);
    const autoDownloadEnabled = Boolean(autoDownloadTicket);
    const qrHighContrastEnabled = Boolean(highContrastQR);

    if (typeof window.setGlobalTheme === "function") {
        window.setGlobalTheme(dark);
    }

    localStorage.setItem(NOTIFICATION_KEY, String(notifEnabled));
    localStorage.setItem(AUTO_DOWNLOAD_KEY, String(autoDownloadEnabled));
    applyHighContrastSideEffect(qrHighContrastEnabled);

    if (!uid) return;

    await setDoc(
        doc(db, "users", uid),
        {
            theme: dark ? "dark" : "light",
            themeToggle: dark,
            notificationToggle: notifEnabled,
            autoDownloadTicket: autoDownloadEnabled,
            highContrastQR: qrHighContrastEnabled,
            updatedAt: serverTimestamp()
        },
        { merge: true }
    );
}

export function getCachedNotificationEnabled() {
    return localStorage.getItem(NOTIFICATION_KEY) !== "false";
}

export function getCachedAutoDownloadTicket() {
    return localStorage.getItem(AUTO_DOWNLOAD_KEY) !== "false";
}

export function getCachedHighContrastQR() {
    return localStorage.getItem(HIGH_CONTRAST_QR_KEY) === "true";
}