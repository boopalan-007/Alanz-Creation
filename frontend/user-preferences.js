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
const LANGUAGE_KEY = "alanzLanguage";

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

    localStorage.setItem(NOTIFICATION_KEY, String(notificationToggle));

    const language =
        data.language || localStorage.getItem(LANGUAGE_KEY) || "English";

    localStorage.setItem(LANGUAGE_KEY, language);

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
        language,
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

export async function saveAllUserPreferences(uid, { isDark, notificationToggle, language }) {
    const dark = Boolean(isDark);

    if (typeof window.setGlobalTheme === "function") {
        window.setGlobalTheme(dark);
    }

    localStorage.setItem(NOTIFICATION_KEY, String(Boolean(notificationToggle)));
    localStorage.setItem(LANGUAGE_KEY, language || "English");

    if (!uid) return;

    await setDoc(
        doc(db, "users", uid),
        {
            theme: dark ? "dark" : "light",
            themeToggle: dark,
            notificationToggle: Boolean(notificationToggle),
            language: language || "English",
            updatedAt: serverTimestamp()
        },
        { merge: true }
    );
}

export function getCachedNotificationEnabled() {
    return localStorage.getItem(NOTIFICATION_KEY) !== "false";
}
