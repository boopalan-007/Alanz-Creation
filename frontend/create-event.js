import { auth, db } from "./firebase.js";

import {
    addDoc,
    collection,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";

import {
    CATEGORY_IMAGES,
    FALLBACK_EVENT_IMAGE,
    parseEventDateTime
} from "./event-utils.js";

import { syncUserPreferences } from "./user-preferences.js";

// =====================================
// HTML ELEMENTS
// =====================================

const eventForm = document.getElementById("eventForm");
const publishBtn = document.getElementById("publishBtn");
const formMessage = document.getElementById("formMessage");

const eventName = document.getElementById("eventName");
const category = document.getElementById("category");
const categoryImage = document.getElementById("categoryImage");
const imageLabel = document.getElementById("imageLabel");

const eventDate = document.getElementById("eventDate");
const eventTime = document.getElementById("eventTime");
const locationInput = document.getElementById("location");
const mapLink = document.getElementById("mapLink");
const price = document.getElementById("price");
const seats = document.getElementById("seats");
const parking = document.getElementById("parking");
const organizerPhone = document.getElementById("organizerPhone");
const creatorVendorId = document.getElementById("creatorVendorId");
const organizer = document.getElementById("organizer");
const description = document.getElementById("description");

// =====================================
// UPDATE CATEGORY IMAGE
// =====================================

function updateCategoryImage() {
    const selectedCategory = category.value;
    const imageUrl = CATEGORY_IMAGES[selectedCategory] || FALLBACK_EVENT_IMAGE;

    categoryImage.src = imageUrl;
    categoryImage.alt = selectedCategory + " event image";

    categoryImage.onerror = () => {
        categoryImage.onerror = null;
        categoryImage.src = FALLBACK_EVENT_IMAGE;
    };

    imageLabel.textContent = selectedCategory + " Event Image";
}

category.addEventListener("change", updateCategoryImage);
updateCategoryImage();

// =====================================
// AUTHENTICATION
// =====================================

let currentUser = null;
let authChecked = false;

onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    authChecked = true;

    if (!user) {
        window.location.replace("index.html");
        return;
    }

    try {
        const prefs = await syncUserPreferences(user);

        if (prefs) {
            if (!organizer.value && prefs.name) {
                organizer.value = prefs.name;
            }

            if (!organizerPhone.value && prefs.phone) {
                organizerPhone.value = prefs.phone;
            }
        }
    } catch (error) {
        console.error("Preference Sync Error:", error);
    }
});

// =====================================
// SET MINIMUM EVENT DATE
// =====================================

const today = new Date();

const localToday = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0")
].join("-");

eventDate.min = localToday;

// =====================================
// GOOGLE MAPS VALIDATION - MANDATORY
// =====================================

function validateMapLink(value) {
    const trimmedValue = value.trim();

    if (!trimmedValue) {
        throw new Error("Google Maps link is mandatory. Please provide the event location link.");
    }

    try {
        const url = new URL(trimmedValue);

        if (url.protocol !== "https:") {
            throw new Error();
        }

        const hostname = url.hostname.toLowerCase();

        const validDomains = [
            "google.com",
            "www.google.com",
            "maps.google.com",
            "maps.app.goo.gl",
            "goo.gl"
        ];

        const isValidDomain = validDomains.some(domain =>
            hostname === domain || hostname.endsWith("." + domain)
        );

        if (!isValidDomain) {
            throw new Error();
        }

        return url.href;
    } catch {
        throw new Error("Please enter a valid HTTPS Google Maps link.");
    }
}

// =====================================
// CREATE EVENT
// =====================================

eventForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    if (!authChecked) {
        formMessage.textContent = "Please wait. Checking login...";
        return;
    }

    if (!currentUser) {
        window.location.replace("index.html");
        return;
    }

    try {
        publishBtn.disabled = true;
        publishBtn.textContent = "Publishing...";

        formMessage.textContent = "";
        formMessage.className = "";

        // BASIC DETAILS
        const venue = locationInput.value.trim();

        // GOOGLE MAPS LINK IS REQUIRED
        const mapsUrl = validateMapLink(mapLink.value);

        const selectedDate = eventDate.value;
        const selectedTime = eventTime.value;

        // DATE VALIDATION
        if (!selectedDate || selectedDate < localToday) {
            throw new Error("Please select today or a future date.");
        }

        // TIME VALIDATION
        const eventStart = parseEventDateTime({
            date: selectedDate,
            time: selectedTime
        });

        if (!eventStart || eventStart.getTime() <= Date.now()) {
            throw new Error("Please choose a future date and time.");
        }

        // PHONE VALIDATION
        const phoneVal = organizerPhone.value.trim();

        if (phoneVal && !/^\d{10}$/.test(phoneVal)) {
            throw new Error("Organizer contact must be a valid 10-digit phone number.");
        }

        // CATEGORY VALIDATION
        const selectedCategory = category.value;
        const selectedImage = CATEGORY_IMAGES[selectedCategory];

        if (!selectedImage) {
            throw new Error("Please select a valid event category.");
        }

        // PRICE VALIDATION
        const totalSeatsCount = Number(seats.value);
        const ticketPrice = Number(price.value);

        if (
            price.value.trim() === "" ||
            ticketPrice < 0 ||
            !Number.isFinite(ticketPrice)
        ) {
            throw new Error("Enter a valid ticket price (0 or more).");
        }

        // CASHFREE VENDOR ID (Optional for Sandbox, links 90/10 Easy Split)
        const vendorIdVal = creatorVendorId ? creatorVendorId.value.trim() : "";

        // SEATS VALIDATION
        if (
            seats.value.trim() === "" ||
            totalSeatsCount < 1 ||
            !Number.isInteger(totalSeatsCount)
        ) {
            throw new Error("Enter a valid integer for total seats.");
        }

        // EVENT DATA
        const eventData = {
            title: eventName.value.trim(),
            category: selectedCategory,
            image: selectedImage,
            date: selectedDate,
            time: selectedTime,
            venue: venue,
            location: venue,
            mapLink: mapsUrl,
            price: ticketPrice,
            seats: totalSeatsCount,
            totalSeats: totalSeatsCount,
            parking: parking.value,
            organizer: organizer.value.trim(),
            organizerPhone: phoneVal,
            creatorVendorId: vendorIdVal,
            commissionRate: 0.10,
            description: description.value.trim(),
            createdBy: currentUser.email || "",
            createdByUid: currentUser.uid,
            createdAt: serverTimestamp(),
            status: "active"
        };

        // SAVE TO FIRESTORE
        const docRef = await addDoc(
            collection(db, "events"),
            eventData
        );

        console.log("Event Created:", docRef.id);

        formMessage.textContent =
            "Event published successfully! Redirecting...";
        formMessage.className = "success";

        setTimeout(() => {
            window.location.href = "events.html";
        }, 700);
    } catch (error) {
        console.error("Create Event Error:", error);

        formMessage.textContent = error.message;
        formMessage.className = "error";

        publishBtn.disabled = false;
        publishBtn.innerHTML =
            '<i class="fa-solid fa-rocket"></i> Publish Event';
    }
});