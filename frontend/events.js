import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";

import {
    collection,
    getDocs
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

import {
    FALLBACK_EVENT_IMAGE,
    FALLBACK_PROFILE_IMAGE,
    formatCurrency,
    formatEventDate,
    getEventSeatStats,
    getSafeMapLink,
    isConfirmedBooking,
    isEventExpired,
    resolveEventImage
} from "./event-utils.js";

import { syncUserPreferences } from "./user-preferences.js";

// =======================================
// HTML ELEMENTS
// =======================================

const eventContainer = document.getElementById("eventContainer");
const attendedEventsContainer = document.getElementById("attendedEventsContainer");
const searchInput = document.getElementById("searchEvent");
const priceFilter = document.getElementById("priceFilter");
const availabilityFilter = document.getElementById("availabilityFilter");
const sortEventsSelect = document.getElementById("sortEvents");
const categoryButtons = document.querySelectorAll(".categories button");
const headerProfileImg = document.getElementById("headerProfileImg");

const eventDetailModal = document.getElementById("eventDetailModal");
const closeEventModalBtn = document.getElementById("closeEventModalBtn");

// =======================================
// GLOBAL VARIABLES
// =======================================

let allEvents = [];
let allBookings = [];
let currentUser = null;
let selectedCategory = "all";
let activeModalEvent = null;

// =======================================
// PROFILE IMAGE CLICK
// =======================================

headerProfileImg?.addEventListener("click", () => {
    window.location.href = "profile.html";
});

// =======================================
// EVENT DETAILS MODAL
// =======================================

function openEventModal(event) {
    if (!eventDetailModal || !event) return;
    activeModalEvent = event;

    const stats = getEventSeatStats(event, allBookings);

    const modalImg = document.getElementById("modalEventImage");
    modalImg.src = resolveEventImage(event);
    modalImg.onerror = () => {
        modalImg.onerror = null;
        modalImg.src = FALLBACK_EVENT_IMAGE;
    };

    document.getElementById("modalEventCategory").textContent =
        event.category || "Event";
    document.getElementById("modalEventTitle").textContent =
        event.title || "Untitled Event";
    document.getElementById("modalEventDate").textContent =
        formatEventDate(event.date);
    document.getElementById("modalEventTime").textContent =
        event.time || "Time TBA";
    document.getElementById("modalEventVenue").textContent =
        event.venue || event.location || "Venue TBA";
    document.getElementById("modalEventPrice").textContent =
        Number(event.price) === 0 ? "FREE" : formatCurrency(event.price);
    document.getElementById("modalEventSeats").textContent =
        `${stats.availableSeats} available / ${stats.totalSeats} total`;
    document.getElementById("modalEventParking").textContent =
        event.parking || "Not specified";
    document.getElementById("modalEventOrganizer").textContent =
        event.organizer || "Alanz Creation";
    document.getElementById("modalEventDescription").textContent =
        event.description || "No description provided.";

    const mapLink = document.getElementById("modalEventMapLink");
    const safeUrl = getSafeMapLink(event.mapLink || event.googleMapsLink || "");
    if (safeUrl) {
        mapLink.href = safeUrl;
        mapLink.hidden = false;
    } else {
        mapLink.removeAttribute("href");
        mapLink.hidden = true;
    }

    const modalBookBtn = document.getElementById("modalBookBtn");
    if (isEventExpired(event)) {
        modalBookBtn.disabled = true;
        modalBookBtn.textContent = "Event Ended";
    } else if (stats.availableSeats <= 0) {
        modalBookBtn.disabled = true;
        modalBookBtn.textContent = "Sold Out";
    } else {
        modalBookBtn.disabled = false;
        modalBookBtn.innerHTML = '<i class="fa-solid fa-ticket"></i> Book Now';
    }

    eventDetailModal.hidden = false;
}

function closeEventModal() {
    if (eventDetailModal) eventDetailModal.hidden = true;
    activeModalEvent = null;
}

closeEventModalBtn?.addEventListener("click", closeEventModal);
eventDetailModal?.addEventListener("click", (e) => {
    if (e.target === eventDetailModal) closeEventModal();
});
document.getElementById("modalBookBtn")?.addEventListener("click", () => {
    if (!activeModalEvent) return;
    window.location.href =
        "booking.html?eventId=" + encodeURIComponent(activeModalEvent.id);
});

// =======================================
// CATEGORY MATCHING
// =======================================

function matchesCategory(event) {
    if (selectedCategory === "all") return true;

    const category = String(event.category || "").toLowerCase().trim();

    if (selectedCategory === "AI") {
        return (
            category === "ai" ||
            category.includes("artificial intelligence") ||
            category.includes("ai ")
        );
    }

    return category === selectedCategory.toLowerCase();
}

function matchesSearch(event, queryText) {
    if (!queryText) return true;
    return (
        (event.title || "").toLowerCase().includes(queryText) ||
        (event.location || event.venue || "").toLowerCase().includes(queryText) ||
        (event.category || "").toLowerCase().includes(queryText)
    );
}

// =======================================
// LOAD EVENTS AND BOOKINGS
// =======================================

async function loadEvents() {
    if (!currentUser) return;

    try {
        const [eventSnapshot, bookingSnapshot] = await Promise.all([
            getDocs(collection(db, "events")),
            getDocs(collection(db, "bookings"))
        ]);

        allEvents = eventSnapshot.docs.map((doc) => ({
            id: doc.id,
            ...doc.data()
        }));

        allBookings = bookingSnapshot.docs.map((doc) => ({
            id: doc.id,
            ...doc.data()
        }));

        renderSections();
    } catch (error) {
        console.error("Loading Error:", error);
        if (eventContainer) {
            eventContainer.innerHTML = "<p>Unable to load events.</p>";
        }
    }
}

// =======================================
// RENDER BOTH SECTIONS
// =======================================

function sortEventsList(list) {
    const mode = sortEventsSelect?.value || "date-asc";
    return [...list].sort((a, b) => {
        if (mode === "date-desc") {
            return (b.date || "").localeCompare(a.date || "");
        }
        if (mode === "price-asc") {
            return (Number(a.price) || 0) - (Number(b.price) || 0);
        }
        if (mode === "price-desc") {
            return (Number(b.price) || 0) - (Number(a.price) || 0);
        }
        if (mode === "name-asc") {
            return (a.title || "").localeCompare(b.title || "");
        }
        if (mode === "seats-desc") {
            const seatsA = getEventSeatStats(a, allBookings).availableSeats;
            const seatsB = getEventSeatStats(b, allBookings).availableSeats;
            return seatsB - seatsA;
        }
        return (a.date || "").localeCompare(b.date || "");
    });
}

function renderSections() {
    if (!currentUser) return;

    const searchText = (searchInput?.value || "").toLowerCase().trim();
    const priceMode = priceFilter?.value || "all";
    const availMode = availabilityFilter?.value || "all";

    const filteredUpcoming = allEvents.filter((event) => {
        const status = String(event.status || "active").toLowerCase();
        if (status !== "active" || isEventExpired(event)) return false;
        if (!matchesCategory(event) || !matchesSearch(event, searchText)) return false;

        const price = Number(event.price) || 0;
        if (priceMode === "free" && price !== 0) return false;
        if (priceMode === "paid" && price <= 0) return false;

        if (availMode === "available") {
            const stats = getEventSeatStats(event, allBookings);
            if (stats.availableSeats <= 0) return false;
        }

        return true;
    });

    const upcomingEvents = sortEventsList(filteredUpcoming);

    const myBookings = allBookings.filter(
        (booking) =>
            booking.createdBy === currentUser.uid && isConfirmedBooking(booking)
    );

    const attendedIds = new Set(myBookings.map((booking) => booking.eventId));

    const attendedEvents = allEvents.filter(
        (event) => attendedIds.has(event.id) && isEventExpired(event)
    );

    displayEvents(upcomingEvents);
    displayAttendedEvents(attendedEvents);
}

// =======================================
// CREATE EVENT CARD
// =======================================

function createEventCard(event, attended = false) {
    const stats = getEventSeatStats(event, allBookings);

    const card = document.createElement("div");
    card.className = "event-card";

    const image = document.createElement("img");
    image.src = resolveEventImage(event);
    image.alt = event.title || event.category || "Event";
    image.onerror = () => {
        image.onerror = null;
        image.src = FALLBACK_EVENT_IMAGE;
    };

    const content = document.createElement("div");
    content.className = "event-content";

    const categoryBadge = document.createElement("span");
    categoryBadge.className = "event-category-pill";
    categoryBadge.textContent = event.category || "Event";

    const title = document.createElement("h3");
    title.textContent = event.title || "Untitled Event";

    const date = document.createElement("p");
    date.textContent = "📅 " + formatEventDate(event.date);

    const location = document.createElement("p");
    location.textContent =
        "📍 " + (event.venue || event.location || "Location unavailable");

    const time = document.createElement("p");
    time.textContent = "🕒 " + (event.time || "Time unavailable");

    const parking = document.createElement("p");
    parking.textContent =
        "🅿️ Parking: " + (event.parking || "Not specified");

    content.append(categoryBadge, title, date, location, time, parking);

    if (attended) {
        const badge = document.createElement("span");
        badge.className = "attended-badge";
        badge.textContent = "✓ Attended";
        content.appendChild(badge);
    } else {
        const seats = document.createElement("p");
        seats.className = "seats-available-text";
        seats.textContent =
            stats.availableSeats > 0
                ? `🎟 Seats Available: ${stats.availableSeats} / ${stats.totalSeats}`
                : "🎟 Sold Out";

        const footer = document.createElement("div");
        footer.className = "event-footer";

        const price = document.createElement("span");
        price.textContent =
            Number(event.price) === 0 ? "FREE" : formatCurrency(event.price);

        const actionGroup = document.createElement("div");
        actionGroup.className = "card-btn-group";

        const detailsButton = document.createElement("button");
        detailsButton.type = "button";
        detailsButton.className = "details-btn";
        detailsButton.textContent = "Details";
        detailsButton.addEventListener("click", () => openEventModal(event));

        const bookButton = document.createElement("button");
        bookButton.type = "button";
        bookButton.className = "book-btn";

        if (stats.availableSeats <= 0) {
            bookButton.textContent = "Sold Out";
            bookButton.disabled = true;
        } else {
            bookButton.textContent = "Book Now";
            bookButton.addEventListener("click", () => {
                if (isEventExpired(event)) {
                    alert("This event has already started.");
                    loadEvents();
                    return;
                }

                window.location.href =
                    "booking.html?eventId=" + encodeURIComponent(event.id);
            });
        }

        actionGroup.append(detailsButton, bookButton);
        footer.append(price, actionGroup);
        content.append(seats, footer);
    }

    card.append(image, content);
    return card;
}

function displayEvents(events) {
    if (!eventContainer) return;
    eventContainer.innerHTML = "";

    if (events.length === 0) {
        eventContainer.innerHTML =
            "<p>No upcoming events available matching your filters.</p>";
        return;
    }

    events.forEach((event) => {
        eventContainer.appendChild(createEventCard(event, false));
    });
}

function displayAttendedEvents(events) {
    if (!attendedEventsContainer) return;
    attendedEventsContainer.innerHTML = "";

    if (events.length === 0) {
        attendedEventsContainer.innerHTML = "<p>No attended events yet.</p>";
        return;
    }

    events.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    events.forEach((event) => {
        attendedEventsContainer.appendChild(createEventCard(event, true));
    });
}

// =======================================
// FILTERS
// =======================================

categoryButtons.forEach((button) => {
    button.addEventListener("click", () => {
        selectedCategory = button.dataset.category || "all";
        categoryButtons.forEach((item) => item.classList.remove("active"));
        button.classList.add("active");
        renderSections();
    });
});

searchInput?.addEventListener("input", renderSections);
priceFilter?.addEventListener("change", renderSections);
availabilityFilter?.addEventListener("change", renderSections);
sortEventsSelect?.addEventListener("change", renderSections);

// =======================================
// AUTHENTICATION
// =======================================

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.replace("index.html");
        return;
    }

    currentUser = user;

    const prefs = await syncUserPreferences(user);
    if (headerProfileImg) {
        headerProfileImg.src = prefs?.photoURL || user.photoURL || FALLBACK_PROFILE_IMAGE;
        headerProfileImg.onerror = () => {
            headerProfileImg.onerror = null;
            headerProfileImg.src = FALLBACK_PROFILE_IMAGE;
        };
    }

    loadEvents();
});

setInterval(() => {
    if (currentUser) renderSections();
}, 15000);
