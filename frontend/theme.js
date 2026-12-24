// =====================================
// ALANZ CREATION - GLOBAL THEME SYSTEM
// =====================================

(function () {
    const STORAGE_KEY = "alanzTheme";
    const LEGACY_KEY = "darkMode";

    function resolveInitialDarkMode() {
        const savedTheme = localStorage.getItem(STORAGE_KEY);
        if (savedTheme === "light") return false;
        if (savedTheme === "dark") return true;

        // Migrate legacy dashboard key if present
        const legacyDark = localStorage.getItem(LEGACY_KEY);
        if (legacyDark === "false") {
            localStorage.setItem(STORAGE_KEY, "light");
            localStorage.removeItem(LEGACY_KEY);
            return false;
        }
        if (legacyDark === "true") {
            localStorage.setItem(STORAGE_KEY, "dark");
            localStorage.removeItem(LEGACY_KEY);
            return true;
        }

        // Default to system theme preference (dark or light)
        if (window.matchMedia) {
            return window.matchMedia("(prefers-color-scheme: dark)").matches;
        }

        return true;
    }

    function applyClasses(isDark) {
        const root = document.documentElement;
        root.classList.toggle("dark-mode", isDark);
        root.classList.toggle("light-mode", !isDark);
        root.style.colorScheme = isDark ? "dark" : "light";

        if (document.body) {
            document.body.classList.toggle("dark-mode", isDark);
            document.body.classList.toggle("light-mode", !isDark);
        }
    }

    function isGlobalDarkTheme() {
        return resolveInitialDarkMode();
    }

    function applyGlobalTheme() {
        const isDark = resolveInitialDarkMode();
        applyClasses(isDark);
        return isDark;
    }

    function setGlobalTheme(isDark) {
        const dark = Boolean(isDark);
        localStorage.setItem(STORAGE_KEY, dark ? "dark" : "light");
        localStorage.removeItem(LEGACY_KEY);
        applyClasses(dark);

        window.dispatchEvent(
            new CustomEvent("alanzThemeChanged", {
                detail: { isDark: dark, theme: dark ? "dark" : "light" }
            })
        );

        return dark;
    }

    window.AlanzTheme = {
        STORAGE_KEY,
        applyGlobalTheme,
        setGlobalTheme,
        isGlobalDarkTheme
    };

    window.applyGlobalTheme = applyGlobalTheme;
    window.setGlobalTheme = setGlobalTheme;
    window.isGlobalDarkTheme = isGlobalDarkTheme;

    // Apply immediately on <html> to avoid flash of wrong theme
    applyGlobalTheme();

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", applyGlobalTheme);
    }

    if (window.matchMedia) {
        const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
        const handleSystemChange = () => {
            if (!localStorage.getItem(STORAGE_KEY)) {
                applyGlobalTheme();
            }
        };
        if (typeof mediaQuery.addEventListener === "function") {
            mediaQuery.addEventListener("change", handleSystemChange);
        } else if (typeof mediaQuery.addListener === "function") {
            mediaQuery.addListener(handleSystemChange);
        }
    }
})();
