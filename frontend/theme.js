// =====================================
// ALANZ CREATION - GLOBAL THEME & LANGUAGE SYSTEM
// =====================================

(function () {
    const STORAGE_KEY = "alanzTheme"; // "light" | "dark" | "system"
    const LEGACY_KEY = "darkMode";
    const LANG_KEY = "alanzLanguage";
    const mediaQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

    const TRANSLATIONS = {
        en: {
            "ALANZ CREATION": "ALANZ CREATION",
            "Dashboard": "Dashboard",
            "Settings": "Settings",
            "Booking History": "Booking History",
            "Back to Booking": "Back to Booking",
            "Complete Your Booking": "Complete Your Booking",
            "Pay Securely": "Pay Securely",
            "Cancel Booking": "Cancel Booking",
            "Booking Summary": "Booking Summary",
            "Booking ID": "Booking ID",
            "Customer": "Customer",
            "Event": "Event",
            "Event Date": "Event Date",
            "Tickets": "Tickets",
            "Total Amount": "Total Amount",
            "Payment Status": "Payment Status",
            "READY TO PAY": "READY TO PAY",
            "FREE EVENT": "FREE EVENT",
            "Automated Checkout": "Automated Checkout",
            "All Payment Modes Supported": "All Payment Modes Supported",
            "Download Ticket with QR": "Download Ticket with QR",
            "Print Ticket": "Print Ticket",
            "View Ticket": "View Ticket",
            "Close": "Close",
            "Continue": "Continue"
        },
        ta: {
            "ALANZ CREATION": "அலன்ஸ் கிரியேஷன்",
            "Dashboard": "முகப்பு",
            "Settings": "அமைப்புகள்",
            "Booking History": "முன்பதிவு வரலாறு",
            "Back to Booking": "முன்பதிவுக்குத் திரும்பு",
            "Complete Your Booking": "உங்கள் முன்பதிவை முடிக்கவும்",
            "Pay Securely": "பாதுகாப்பாகச் செலுத்தவும்",
            "Cancel Booking": "முன்பதிவை ரத்து செய்",
            "Booking Summary": "முன்பதிவு சுருக்கம்",
            "Booking ID": "முன்பதிவு எண்",
            "Customer": "வாடிக்கையாளர்",
            "Event": "நிகழ்வு",
            "Event Date": "நிகழ்வு தேதி",
            "Tickets": "டிக்கெட்டுகள்",
            "Total Amount": "மொத்த தொகை",
            "Payment Status": "கட்டண நிலை",
            "READY TO PAY": "செலுத்த தயார்",
            "FREE EVENT": "இலவச நிகழ்வு",
            "Automated Checkout": "தானியங்கி கட்டணம்",
            "All Payment Modes Supported": "அனைத்து கட்டண முறைகளும் ஆதரிக்கப்படுகின்றன",
            "Download Ticket with QR": "QR உடன் டிக்கெட்டை பதிவிறக்கு",
            "Print Ticket": "டிக்கெட்டை அச்சிடு",
            "View Ticket": "டிக்கெட்டைப் பார்",
            "Close": "மூடு",
            "Continue": "தொடரவும்"
        }
    };

    const REVERSE_LOOKUP = new Map();
    Object.keys(TRANSLATIONS.en).forEach((key) => {
        const enVal = TRANSLATIONS.en[key];
        const taVal = TRANSLATIONS.ta[key];
        REVERSE_LOOKUP.set(key.toLowerCase(), key);
        REVERSE_LOOKUP.set(enVal.toLowerCase(), key);
        REVERSE_LOOKUP.set(taVal.toLowerCase(), key);
    });

    function normalizeLanguage(value) {
        const raw = String(value || "").trim().toLowerCase();
        if (raw === "ta" || raw.startsWith("ta-") || raw === "tamil") {
            return "Tamil";
        }
        return "English";
    }

    function getLanguageCode(value) {
        return normalizeLanguage(value) === "Tamil" ? "ta" : "en";
    }

    function getSavedLanguage() {
        return normalizeLanguage(localStorage.getItem(LANG_KEY) || "English");
    }

    function translateText(text, lang = getSavedLanguage()) {
        const raw = String(text || "");
        const trimmed = raw.trim();
        if (!trimmed) return raw;

        const code = getLanguageCode(lang);
        const dict = TRANSLATIONS[code] || TRANSLATIONS.en;
        const key = REVERSE_LOOKUP.get(trimmed.toLowerCase());
        const mapped = key ? dict[key] : null;

        if (!mapped) return raw;
        return raw.replace(trimmed, mapped);
    }

    let isApplyingTranslations = false;

    function applyLanguageToDOM(lang = getSavedLanguage()) {
        if (!document.body || isApplyingTranslations) return;

        isApplyingTranslations = true;
        try {
            const normalized = normalizeLanguage(lang);
            const code = getLanguageCode(normalized);
            document.documentElement.lang = code;

            document.querySelectorAll("[data-i18n]").forEach((el) => {
                const key = el.getAttribute("data-i18n");
                if (!key) return;
                const translated = translateText(key, normalized);
                if (el.textContent !== translated) {
                    el.textContent = translated;
                }
            });

            document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
                const key = el.getAttribute("data-i18n-placeholder");
                if (!key) return;
                const translated = translateText(key, normalized);
                if (el.getAttribute("placeholder") !== translated) {
                    el.setAttribute("placeholder", translated);
                }
            });

            document.querySelectorAll("[data-i18n-title]").forEach((el) => {
                const key = el.getAttribute("data-i18n-title");
                if (!key) return;
                const translated = translateText(key, normalized);
                if (el.getAttribute("title") !== translated) {
                    el.setAttribute("title", translated);
                }
            });

            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            let node;
            while ((node = walker.nextNode())) {
                const parentTag = node.parentElement?.tagName;
                if (parentTag === "SCRIPT" || parentTag === "STYLE" || parentTag === "NOSCRIPT") {
                    continue;
                }
                const nextValue = translateText(node.nodeValue, normalized);
                if (nextValue !== node.nodeValue) {
                    node.nodeValue = nextValue;
                }
            }
        } finally {
            isApplyingTranslations = false;
        }
    }

    function setGlobalLanguage(value) {
        const normalized = normalizeLanguage(value);
        const code = getLanguageCode(normalized);

        localStorage.setItem(LANG_KEY, normalized);
        applyLanguageToDOM(normalized);

        window.dispatchEvent(
            new CustomEvent("alanz:language-change", {
                detail: { language: normalized, code }
            })
        );

        return normalized;
    }

    // =====================================
    // THEME LOGIC
    // =====================================

    function getSystemDarkMode() {
        return mediaQuery ? mediaQuery.matches : true;
    }

    function getSavedPreference() {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === "light" || saved === "dark" || saved === "system") {
            return saved;
        }

        const legacyDark = localStorage.getItem(LEGACY_KEY);
        if (legacyDark === "false") {
            localStorage.setItem(STORAGE_KEY, "light");
            localStorage.removeItem(LEGACY_KEY);
            return "light";
        }
        if (legacyDark === "true") {
            localStorage.setItem(STORAGE_KEY, "dark");
            localStorage.removeItem(LEGACY_KEY);
            return "dark";
        }

        return "system";
    }

    function resolveInitialDarkMode() {
        const pref = getSavedPreference();
        if (pref === "light") return false;
        if (pref === "dark") return true;
        return getSystemDarkMode();
    }

    function syncToggleButton(isDark) {
        const toggleBtn = document.getElementById("themeToggle");
        if (!toggleBtn) return;

        toggleBtn.setAttribute("aria-pressed", String(!isDark));
        const icon = toggleBtn.querySelector("i");
        if (icon) {
            icon.className = isDark ? "fa-solid fa-sun" : "fa-solid fa-moon";
        }
    }

    function applyClasses(isDark) {
        const root = document.documentElement;
        const pref = getSavedPreference();

        root.classList.toggle("dark-mode", isDark);
        root.classList.toggle("light-mode", !isDark);
        root.dataset.theme = isDark ? "dark" : "light";
        root.dataset.themePreference = pref;
        root.style.colorScheme = isDark ? "dark" : "light";

        if (document.body) {
            document.body.classList.toggle("dark-mode", isDark);
            document.body.classList.toggle("light-mode", !isDark);
        }

        syncToggleButton(isDark);
    }

    function isGlobalDarkTheme() {
        return resolveInitialDarkMode();
    }

    function applyGlobalTheme() {
        const isDark = resolveInitialDarkMode();
        applyClasses(isDark);
        return isDark;
    }

    function setGlobalTheme(value) {
        let pref;
        if (value === "system") {
            pref = "system";
        } else if (value === "light" || value === "dark") {
            pref = value;
        } else {
            pref = Boolean(value) ? "dark" : "light";
        }

        localStorage.setItem(STORAGE_KEY, pref);
        localStorage.removeItem(LEGACY_KEY);

        const isDark = resolveInitialDarkMode();
        applyClasses(isDark);

        window.dispatchEvent(
            new CustomEvent("alanzThemeChanged", {
                detail: {
                    isDark,
                    theme: isDark ? "dark" : "light",
                    preference: pref
                }
            })
        );

        return isDark;
    }

    window.AlanzTheme = {
        STORAGE_KEY,
        getPreference: getSavedPreference,
        applyGlobalTheme,
        setGlobalTheme,
        isGlobalDarkTheme
    };

    window.AlanzLanguage = {
        STORAGE_KEY: LANG_KEY,
        getLanguage: getSavedLanguage,
        setLanguage: setGlobalLanguage,
        applyTranslations: applyLanguageToDOM,
        translateText
    };

    window.applyGlobalTheme = applyGlobalTheme;
    window.setGlobalTheme = setGlobalTheme;
    window.isGlobalDarkTheme = isGlobalDarkTheme;
    window.setGlobalLanguage = setGlobalLanguage;
    window.getGlobalLanguage = getSavedLanguage;

    // Apply immediately on <html> to avoid flash of wrong theme / lang
    applyGlobalTheme();
    document.documentElement.lang = getLanguageCode(getSavedLanguage());

    function onDOMReady() {
        applyGlobalTheme();
        applyLanguageToDOM(getSavedLanguage());

        if (typeof MutationObserver === "function" && document.body) {
            const observer = new MutationObserver(() => {
                if (!isApplyingTranslations && getSavedLanguage() === "Tamil") {
                    applyLanguageToDOM("Tamil");
                }
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", onDOMReady);
    } else {
        onDOMReady();
    }

    if (mediaQuery) {
        const handleSystemChange = () => {
            if (getSavedPreference() === "system") {
                const isDark = applyGlobalTheme();
                window.dispatchEvent(
                    new CustomEvent("alanzThemeChanged", {
                        detail: {
                            isDark,
                            theme: isDark ? "dark" : "light",
                            preference: "system"
                        }
                    })
                );
            }
        };

        if (typeof mediaQuery.addEventListener === "function") {
            mediaQuery.addEventListener("change", handleSystemChange);
        } else if (typeof mediaQuery.addListener === "function") {
            mediaQuery.addListener(handleSystemChange);
        }
    }
})();