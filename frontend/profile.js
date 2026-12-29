import { auth, db, storage } from "./firebase.js";

import {
    doc,
    getDoc,
    setDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

import {
    onAuthStateChanged,
    updateProfile
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";

import {
    ref,
    uploadBytes,
    getDownloadURL
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-storage.js";

import { syncUserPreferences } from "./user-preferences.js";

// Cloudinary configuration (existing project upload preset)
const CLOUD_NAME = "liinyt4y";
const UPLOAD_PRESET = "alanz_profiles";
const FALLBACK_PROFILE = "assets/images/profile.png";

// HTML elements
const profileImage = document.getElementById("profileImage");
const photoInput = document.getElementById("photoInput");
const changePhotoBtn = document.getElementById("changePhotoBtn");

const userName = document.getElementById("userName");
const userEmail = document.getElementById("userEmail");

const nameInput = document.getElementById("nameInput");
const emailInput = document.getElementById("emailInput");
const phoneInput = document.getElementById("phoneInput");
const cityInput = document.getElementById("cityInput");

const saveBtn = document.getElementById("saveBtn");
const backBtn =
    document.getElementById("dashboardBtn") ||
    document.getElementById("backBtn") ||
    document.querySelector('a[href*="dashboard.html"], button[data-nav="dashboard"]');
const onboardingBanner = document.getElementById("onboardingBanner");
const profileStatus = document.getElementById("profileStatus");

let currentUser = null;
let selectedPhoto = null;
let previewObjectURL = null;
let currentPhotoURL = "";
let isProfileCompleted = false;

function showStatus(message, type = "info") {
    if (!profileStatus) return;
    if (!message) {
        profileStatus.hidden = true;
        profileStatus.textContent = "";
        profileStatus.className = "status-banner";
        return;
    }
    profileStatus.textContent = message;
    profileStatus.className = `status-banner ${type}`;
    profileStatus.hidden = false;
}

function syncSaveButtonLabel() {
    if (!saveBtn) return;
    if (!isProfileCompleted) {
        saveBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save and Go Dashboard';
    } else {
        saveBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save Profile';
    }
}

function syncBackButton() {
    if (!backBtn) return;

    if (!isProfileCompleted) {
        backBtn.hidden = true;
        backBtn.style.display = "none";
        return;
    }

    backBtn.hidden = false;
    backBtn.style.display = "";
    backBtn.innerHTML = '<i class="fa-solid fa-arrow-left"></i> Back';

    if (backBtn.tagName === "A") {
        backBtn.removeAttribute("href");
    }

    backBtn.onclick = (e) => {
        e.preventDefault();
        if (window.history.length > 1) {
            window.history.back();
        } else {
            window.location.href = "dashboard.html";
        }
    };
}

profileImage.addEventListener("error", () => {
    if (profileImage.src !== FALLBACK_PROFILE && !profileImage.src.endsWith(FALLBACK_PROFILE)) {
        profileImage.src = FALLBACK_PROFILE;
    }
});

// Authentication
onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.replace("index.html");
        return;
    }

    currentUser = user;

    try {
        await syncUserPreferences(user);

        const userRef = doc(db, "users", user.uid);
        const userSnap = await getDoc(userRef);

        const data = userSnap.exists() ? userSnap.data() : {};

        const savedName = data.name || data.fullName || user.displayName || "";
        const savedPhoto = data.photoURL || user.photoURL || "";

        currentPhotoURL = savedPhoto;
        isProfileCompleted = data.profileCompleted === true;

        userName.textContent = savedName || user.email?.split("@")[0] || "User";
        userEmail.textContent = user.email || "";

        nameInput.value = savedName;
        emailInput.value = user.email || "";
        phoneInput.value = data.phone || "";
        cityInput.value = data.city || "";

        profileImage.src = savedPhoto || FALLBACK_PROFILE;

        if (onboardingBanner) {
            onboardingBanner.hidden = isProfileCompleted;
        }
        syncSaveButtonLabel();
        syncBackButton();
    } catch (error) {
        console.error("Profile loading error:", error);
        showStatus("Unable to load profile details. Please refresh.", "error");
        syncBackButton();
    }
});

// Open file picker
changePhotoBtn.addEventListener("click", () => {
    photoInput.click();
});

// Preview selected photo
photoInput.addEventListener("change", (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
        showStatus("Please select a JPG, PNG, or WEBP image.", "error");
        photoInput.value = "";
        return;
    }

    if (file.size > 5 * 1024 * 1024) {
        showStatus("Image size must be below 5 MB.", "error");
        photoInput.value = "";
        return;
    }

    selectedPhoto = file;

    if (previewObjectURL) {
        URL.revokeObjectURL(previewObjectURL);
    }

    previewObjectURL = URL.createObjectURL(file);
    profileImage.src = previewObjectURL;
    showStatus("Photo selected. Click Save to upload and save.", "info");
});

// Upload image (Cloudinary primary, Firebase Storage fallback)
async function uploadProfilePhoto(file, uid) {
    try {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("upload_preset", UPLOAD_PRESET);
        formData.append("folder", "alanz_profiles");

        const response = await fetch(
            `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`,
            {
                method: "POST",
                body: formData
            }
        );

        const result = await response.json();

        if (!response.ok || !result.secure_url) {
            throw new Error(
                result.error?.message || "Cloudinary upload failed."
            );
        }

        return result.secure_url;
    } catch (cloudinaryError) {
        console.warn("Cloudinary upload unavailable, trying Firebase Storage fallback:", cloudinaryError);

        try {
            const safeName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
            const storageRef = ref(storage, `profile_photos/${uid}/${safeName}`);
            await uploadBytes(storageRef, file);
            return await getDownloadURL(storageRef);
        } catch (firebaseStorageError) {
            console.error("Firebase Storage upload failed:", firebaseStorageError);
            throw new Error(
                cloudinaryError.message || "Photo upload failed. Check Cloudinary or Firebase Storage configuration."
            );
        }
    }
}

// Save profile
saveBtn.addEventListener("click", async () => {
    if (!currentUser) {
        showStatus("Please login again.", "error");
        return;
    }

    const name = nameInput.value.trim();
    const phone = phoneInput.value.trim();
    const city = cityInput.value.trim();
    const shouldRedirect = !isProfileCompleted;

    showStatus("");

    if (!name) {
        showStatus("Please enter your full name.", "error");
        return;
    }

    if (!/^\d{10}$/.test(phone)) {
        showStatus("Enter a valid 10-digit phone number.", "error");
        return;
    }

    if (!city) {
        showStatus("Please enter your city.", "error");
        return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = shouldRedirect ? "Saving & opening dashboard..." : "Saving...";

    try {
        let photoURL = currentPhotoURL;

        if (selectedPhoto) {
            saveBtn.textContent = "Uploading photo...";
            photoURL = await uploadProfilePhoto(selectedPhoto, currentUser.uid);
        }

        await updateProfile(currentUser, {
            displayName: name,
            photoURL: photoURL || null
        });

        await setDoc(
            doc(db, "users", currentUser.uid),
            {
                uid: currentUser.uid,
                name: name,
                fullName: name,
                displayName: name,
                email: currentUser.email || "",
                phone: phone,
                city: city,
                photoURL: photoURL || "",
                profileCompleted: true,
                updatedAt: serverTimestamp()
            },
            { merge: true }
        );

        currentPhotoURL = photoURL;
        selectedPhoto = null;
        photoInput.value = "";
        isProfileCompleted = true;

        if (previewObjectURL) {
            URL.revokeObjectURL(previewObjectURL);
            previewObjectURL = null;
        }

        userName.textContent = name;
        profileImage.src = photoURL || FALLBACK_PROFILE;

        if (onboardingBanner) {
            onboardingBanner.hidden = true;
        }
        syncSaveButtonLabel();
        syncBackButton();

        if (shouldRedirect) {
            showStatus("Profile saved! Opening dashboard...", "success");
            window.location.replace("dashboard.html");
            return;
        }

        showStatus("Profile updated successfully!", "success");
    } catch (error) {
        console.error("Profile update error:", error);
        showStatus("Profile update failed: " + error.message, "error");
    } finally {
        saveBtn.disabled = false;
        syncSaveButtonLabel();
        syncBackButton();
    }
});