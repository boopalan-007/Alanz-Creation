// =======================================
// ALANZ CREATION - AUTHENTICATION SCRIPT
// =======================================

import { auth, db, provider } from "./firebase.js";

import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signInWithPopup,
    updateProfile,
    sendPasswordResetEmail,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";

import {
    doc,
    getDoc,
    setDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

import { syncUserPreferences } from "./user-preferences.js";

// =======================================
// DOM ELEMENTS
// =======================================

const loginFormCard = document.getElementById("loginForm");
const signupFormCard = document.getElementById("signupForm");

const loginFormElement = document.getElementById("loginFormElement");
const signupFormElement = document.getElementById("signupFormElement");

const showSignup = document.getElementById("showSignup");
const showLogin = document.getElementById("showLogin");

const loginStatus = document.getElementById("loginStatus");
const signupStatus = document.getElementById("signupStatus");

const loader = document.getElementById("loader");

// Signup Inputs
const signupBtn = document.getElementById("signupBtn");
const fullName = document.getElementById("fullName");
const phone = document.getElementById("phone");
const signupEmail = document.getElementById("signupEmail");
const signupPassword = document.getElementById("signupPassword");

// Login Inputs
const loginBtn = document.getElementById("loginBtn");
const loginEmail = document.getElementById("loginEmail");
const loginPassword = document.getElementById("loginPassword");

// Google & Forgot Password
const googleLogin = document.getElementById("googleLogin");
const googleSignup = document.getElementById("googleSignup");
const forgotPassword = document.getElementById("forgotPassword");

let isAuthenticating = false;

// =======================================
// HELPERS
// =======================================

function showLoader() {
    if (loader) loader.style.display = "flex";
}

function hideLoader() {
    if (loader) loader.style.display = "none";
}

function setStatus(element, message, type = "info") {
    if (!element) return;
    if (!message) {
        element.hidden = true;
        element.textContent = "";
        element.className = "auth-status";
        return;
    }
    element.textContent = message;
    element.className = `auth-status ${type}`;
    element.hidden = false;
}

function validateEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validatePhone(number) {
    return /^[0-9]{10}$/.test(number);
}

function validatePassword(password) {
    return password.length >= 6;
}

function getAuthErrorMessage(error) {
    switch (error?.code) {
        case "auth/email-already-in-use":
            return "An account with this email already exists.";
        case "auth/invalid-email":
            return "Please enter a valid email address.";
        case "auth/weak-password":
            return "Password must be at least 6 characters.";
        case "auth/user-not-found":
            return "No account found with this email.";
        case "auth/wrong-password":
            return "Incorrect password. Please try again.";
        case "auth/invalid-credential":
            return "Invalid email or password.";
        case "auth/too-many-requests":
            return "Too many attempts. Please wait a moment and try again.";
        case "auth/popup-closed-by-user":
            return "Google sign-in popup was closed.";
        case "auth/popup-blocked":
            return "Popup was blocked. Please allow popups for this site.";
        case "auth/network-request-failed":
            return "Network error. Please check your internet connection.";
        default:
            return error?.message || "Authentication failed. Please try again.";
    }
}

async function routeAuthenticatedUser(user) {
    try {
        const prefs = await syncUserPreferences(user);
        if (prefs && prefs.profileCompleted) {
            window.location.replace("dashboard.html");
        } else {
            window.location.replace("profile.html");
        }
    } catch (error) {
        console.error("Routing check failed:", error);
        window.location.replace("profile.html");
    }
}

// =======================================
// LOGIN / SIGNUP SWITCH
// =======================================

showSignup?.addEventListener("click", (e) => {
    e.preventDefault();
    setStatus(loginStatus, "");
    setStatus(signupStatus, "");
    loginFormCard?.classList.add("hidden");
    signupFormCard?.classList.remove("hidden");
});

showLogin?.addEventListener("click", (e) => {
    e.preventDefault();
    setStatus(loginStatus, "");
    setStatus(signupStatus, "");
    signupFormCard?.classList.add("hidden");
    loginFormCard?.classList.remove("hidden");
});

// =======================================
// PASSWORD VISIBILITY TOGGLE
// =======================================

document.querySelectorAll(".toggle-password").forEach((button) => {
    button.addEventListener("click", () => {
        const input = document.getElementById(button.dataset.target);
        if (!input) return;

        const isPassword = input.type === "password";
        input.type = isPassword ? "text" : "password";

        const icon = button.querySelector("i");
        if (icon) {
            icon.classList.toggle("fa-eye", !isPassword);
            icon.classList.toggle("fa-eye-slash", isPassword);
        }
        button.setAttribute(
            "aria-label",
            isPassword ? "Hide password" : "Show password"
        );
    });
});

// =======================================
// EMAIL SIGNUP
// =======================================

signupFormElement?.addEventListener("submit", async (e) => {
    e.preventDefault();

    const name = fullName.value.trim();
    const mobile = phone.value.trim();
    const email = signupEmail.value.trim();
    const password = signupPassword.value;

    setStatus(signupStatus, "");

    if (!name || !mobile || !email || !password) {
        setStatus(signupStatus, "Please fill all required fields.", "error");
        return;
    }

    if (!validatePhone(mobile)) {
        setStatus(signupStatus, "Enter a valid 10-digit mobile number.", "error");
        return;
    }

    if (!validateEmail(email)) {
        setStatus(signupStatus, "Enter a valid email address.", "error");
        return;
    }

    if (!validatePassword(password)) {
        setStatus(
            signupStatus,
            "Password must contain at least 6 characters.",
            "error"
        );
        return;
    }

    isAuthenticating = true;
    showLoader();
    if (signupBtn) signupBtn.disabled = true;

    try {
        const userCredential = await createUserWithEmailAndPassword(
            auth,
            email,
            password
        );

        const user = userCredential.user;

        await updateProfile(user, {
            displayName: name
        });

        const isDark = window.isGlobalDarkTheme ? window.isGlobalDarkTheme() : true;

        await setDoc(
            doc(db, "users", user.uid),
            {
                uid: user.uid,
                name: name,
                fullName: name,
                email: email,
                phone: mobile,
                city: "",
                photoURL: "",
                profileCompleted: false,
                theme: isDark ? "dark" : "light",
                themeToggle: isDark,
                notificationToggle: true,
                language: "English",
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            },
            { merge: true }
        );

        setStatus(
            signupStatus,
            "Account created! Redirecting to complete your profile...",
            "success"
        );

        window.location.replace("profile.html");
    } catch (error) {
        console.error("Signup Error:", error);
        setStatus(signupStatus, getAuthErrorMessage(error), "error");
        isAuthenticating = false;
    } finally {
        hideLoader();
        if (signupBtn) signupBtn.disabled = false;
    }
});

// =======================================
// EMAIL LOGIN
// =======================================

loginFormElement?.addEventListener("submit", async (e) => {
    e.preventDefault();

    const email = loginEmail.value.trim();
    const password = loginPassword.value;

    setStatus(loginStatus, "");

    if (!email || !password) {
        setStatus(loginStatus, "Please enter your email and password.", "error");
        return;
    }

    if (!validateEmail(email)) {
        setStatus(loginStatus, "Enter a valid email address.", "error");
        return;
    }

    isAuthenticating = true;
    showLoader();
    if (loginBtn) loginBtn.disabled = true;

    try {
        const credential = await signInWithEmailAndPassword(
            auth,
            email,
            password
        );

        setStatus(loginStatus, "Login successful! Redirecting...", "success");
        await routeAuthenticatedUser(credential.user);
    } catch (error) {
        console.error("Login Error:", error);
        setStatus(loginStatus, getAuthErrorMessage(error), "error");
        isAuthenticating = false;
    } finally {
        hideLoader();
        if (loginBtn) loginBtn.disabled = false;
    }
});

// =======================================
// GOOGLE LOGIN / SIGNUP
// =======================================

async function googleAuthentication() {
    const activeStatus =
        signupFormCard && !signupFormCard.classList.contains("hidden")
            ? signupStatus
            : loginStatus;

    setStatus(activeStatus, "");
    isAuthenticating = true;
    showLoader();

    try {
        const result = await signInWithPopup(auth, provider);
        const user = result.user;

        const userRef = doc(db, "users", user.uid);
        const userSnap = await getDoc(userRef);

        if (!userSnap.exists()) {
            const isDark = window.isGlobalDarkTheme
                ? window.isGlobalDarkTheme()
                : true;
            const displayName =
                user.displayName || user.email?.split("@")[0] || "Member";

            await setDoc(userRef, {
                uid: user.uid,
                name: displayName,
                fullName: displayName,
                email: user.email || "",
                phone: user.phoneNumber || "",
                city: "",
                photoURL: user.photoURL || "",
                profileCompleted: false,
                theme: isDark ? "dark" : "light",
                themeToggle: isDark,
                notificationToggle: true,
                language: "English",
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });
        }

        setStatus(activeStatus, "Google login successful! Redirecting...", "success");
        await routeAuthenticatedUser(user);
    } catch (error) {
        console.error("Google Auth Error:", error);
        setStatus(activeStatus, getAuthErrorMessage(error), "error");
        isAuthenticating = false;
    } finally {
        hideLoader();
    }
}

googleLogin?.addEventListener("click", googleAuthentication);
googleSignup?.addEventListener("click", googleAuthentication);

// =======================================
// FORGOT PASSWORD
// =======================================

forgotPassword?.addEventListener("click", async (e) => {
    e.preventDefault();

    let email = loginEmail.value.trim();
    if (!email) {
        email = window.prompt("Enter your registered email address:")?.trim() || "";
    }

    if (!email) {
        setStatus(loginStatus, "Please enter your registered email.", "error");
        return;
    }

    if (!validateEmail(email)) {
        setStatus(loginStatus, "Enter a valid email address.", "error");
        return;
    }

    showLoader();

    try {
        await sendPasswordResetEmail(auth, email);
        setStatus(
            loginStatus,
            `Password reset link sent to ${email}. Please check your inbox.`,
            "success"
        );
    } catch (error) {
        console.error("Forgot Password Error:", error);
        setStatus(loginStatus, getAuthErrorMessage(error), "error");
    } finally {
        hideLoader();
    }
});

// =======================================
// AUTH STATE CHECK
// =======================================

onAuthStateChanged(auth, async (user) => {
    hideLoader();
    if (user && !isAuthenticating) {
        await routeAuthenticatedUser(user);
    }
});

window.addEventListener("load", () => {
    hideLoader();
});
