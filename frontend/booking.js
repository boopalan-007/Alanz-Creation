import { auth, db } from "./firebase.js";

import {
    collection,
    getDocs
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";

import {
    formatCurrency,
    getEventSeatStats,
    getSafeMapLink,
    isConfirmedBooking,
    isEventExpired,
    parseEventDateTime,
    parsePrice
} from "./event-utils.js";

import { syncUserPreferences } from "./user-preferences.js";

// =======================================
// HTML ELEMENTS
// =======================================

const bookingForm = document.getElementById("bookingForm");
const bookingAlert = document.getElementById("bookingAlert");
const continuePaymentBtn = document.getElementById("continuePaymentBtn");

const fullName = document.getElementById("fullName");
const email = document.getElementById("email");
const phone = document.getElementById("phone");

const eventName = document.getElementById("eventName");
const availableSeatsField = document.getElementById("availableSeatsField");
const eventParking = document.getElementById("eventParking");
const eventDate = document.getElementById("eventDate");
const eventTime = document.getElementById("eventTime");
const eventVenue = document.getElementById("eventVenue");

const mapLinkGroup = document.getElementById("mapLinkGroup");
const eventMapLink = document.getElementById("eventMapLink");

const ticketCount = document.getElementById("ticketCount");
const pricePerTicket = document.getElementById("pricePerTicket");
const totalPrice = document.getElementById("totalPrice");
const bookingId = document.getElementById("bookingId");

const summaryName = document.getElementById("summaryName");
const summaryEvent = document.getElementById("summaryEvent");
const summaryDate = document.getElementById("summaryDate");
const summaryTime = document.getElementById("summaryTime");
const summaryVenue = document.getElementById("summaryVenue");
const summarySeats = document.getElementById("summarySeats");
const summaryUnitPrice = document.getElementById("summaryUnitPrice");
const summaryTickets = document.getElementById("summaryTickets");
const summaryPrice = document.getElementById("summaryPrice");
const summaryBookingId = document.getElementById("summaryBookingId");

// =======================================
// GLOBAL VARIABLES
// =======================================

let currentUser = null;
let allEvents = [];
let rawEvents = [];
let allBookings = [];
let selectedEvent = null;
let selectedSeatStats = { totalSeats: 0, bookedSeats: 0, availableSeats: 0 };
let currentPrice = 0;
let authReady = false;

// =======================================
// HELPERS
// =======================================

function generateBookingID() {
    const random = Math.random().toString(36).substring(2, 7).toUpperCase();
    return "ALZ-" + Date.now() + "-" + random;
}

bookingId.value = generateBookingID();
summaryBookingId.textContent = bookingId.value;

function showBookingAlert(message, type = "warning") {
    if (!bookingAlert) return;
    if (!message) {
        bookingAlert.hidden = true;
        bookingAlert.textContent = "";
        bookingAlert.className = "booking-alert";
        return;
    }
    bookingAlert.textContent = message;
    bookingAlert.className = `booking-alert ${type}`;
    bookingAlert.hidden = false;
}

function formatPriceLabel(amount) {
    return Number(amount) === 0 ? "FREE (₹0)" : formatCurrency(amount);
}

// =======================================
// AUTHENTICATION
// =======================================

const authPromise = new Promise((resolve) => {
    onAuthStateChanged(auth, async (user) => {
        currentUser = user;

        if (user) {
            const prefs = await syncUserPreferences(user);
            fullName.value = prefs?.name || user.displayName || "";
            email.value = user.email || "";
            if (prefs?.phone && !phone.value) {
                phone.value = prefs.phone;
            }
            updateSummary();
            if (selectedEvent) selectEvent();
        } else {
            window.location.replace("index.html");
        }

        if (!authReady) {
            authReady = true;
            resolve(user);
        }
    });
});

// =======================================
// LOAD EVENTS & BOOKINGS (FOR SEAT STATS)
// =======================================

async function loadEventsAndBookings() {
    try {
        const previousSelection = eventName.value;

        if (allEvents.length === 0) {
            eventName.innerHTML = '<option value="">Loading events...</option>';
        }

        const [eventSnapshot, bookingSnapshot] = await Promise.all([
            getDocs(collection(db, "events")),
            getDocs(collection(db, "bookings"))
        ]);

        rawEvents = eventSnapshot.docs.map((doc) => ({
            id: doc.id,
            ...doc.data()
        }));

        allBookings = bookingSnapshot.docs.map((doc) => ({
            id: doc.id,
            ...doc.data()
        }));

        allEvents = rawEvents.filter((event) => {
            const status = String(event.status || "active").toLowerCase();
            return status === "active" && event.date && !isEventExpired(event);
        });

        allEvents.sort((a, b) => {
            const dA = parseEventDateTime(a)?.getTime() ?? Number.MAX_SAFE_INTEGER;
            const dB = parseEventDateTime(b)?.getTime() ?? Number.MAX_SAFE_INTEGER;
            return dA - dB;
        });

        eventName.innerHTML = '<option value="">Choose Event</option>';

        if (allEvents.length === 0) {
            eventName.innerHTML =
                '<option value="">No upcoming events available</option>';
            selectEvent();
            return;
        }

        allEvents.forEach((event) => {
            const stats = getEventSeatStats(event, allBookings);
            const option = document.createElement("option");
            option.value = event.id;
            const priceText =
                parsePrice(event.price) === 0
                    ? "FREE"
                    : formatCurrency(parsePrice(event.price));
            const seatText =
                stats.availableSeats > 0
                    ? `${stats.availableSeats} seats left`
                    : "Sold Out";
            option.textContent = `${event.title || "Untitled Event"} - ${priceText} (${seatText})`;
            eventName.appendChild(option);
        });

        const params = new URLSearchParams(window.location.search);
        const queryEventId = params.get("eventId");
        const storedEventId = sessionStorage.getItem("selectedEventId");
        const targetId =
            previousSelection || queryEventId || storedEventId || "";

        if (targetId && allEvents.some((ev) => ev.id === targetId)) {
            eventName.value = targetId;
        }

        selectEvent();
    } catch (error) {
        console.error("Event Loading Error:", error);
        eventName.innerHTML = '<option value="">Unable to load events</option>';
    }
}

// =======================================
// CHECK EXISTING USER BOOKING (1 TIME ONLY)
// =======================================

function findExistingUserBooking(eventId) {
    if (!currentUser || !eventId) return null;
    return (
        allBookings.find(
            (b) =>
                b.eventId === eventId &&
                (b.createdBy === currentUser.uid ||
                    b.userId === currentUser.uid ||
                    b.uid === currentUser.uid) &&
                isConfirmedBooking(b)
        ) || null
    );
}

// =======================================
// SELECT EVENT
// =======================================

function selectEvent() {
    const selectedId = eventName.value;
    selectedEvent = allEvents.find((event) => event.id === selectedId) || null;
    showBookingAlert("");

    if (!selectedEvent) {
        currentPrice = 0;
        selectedSeatStats = { totalSeats: 0, bookedSeats: 0, availableSeats: 0 };

        availableSeatsField.value = "-";
        eventParking.value = "-";
        eventDate.value = "";
        eventTime.value = "";
        eventVenue.value = "";
        summarySeats.textContent = "-";

        mapLinkGroup.hidden = true;
        eventMapLink.removeAttribute("href");

        ticketCount.max = 10;
        continuePaymentBtn.disabled = false;
        calculatePrice();
        updateSummary();
        return;
    }

    if (isEventExpired(selectedEvent)) {
        showBookingAlert("This event has already started. Booking is closed.", "error");
        selectedEvent = null;
        loadEventsAndBookings();
        return;
    }

    currentPrice = parsePrice(selectedEvent.price);
    selectedSeatStats = getEventSeatStats(selectedEvent, allBookings);

    availableSeatsField.value =
        selectedSeatStats.availableSeats > 0
            ? `${selectedSeatStats.availableSeats} / ${selectedSeatStats.totalSeats}`
            : `0 / ${selectedSeatStats.totalSeats} (Sold Out)`;
    eventParking.value = selectedEvent.parking || "Not specified";
    eventDate.value = selectedEvent.date || "";
    eventTime.value = selectedEvent.time || "Not announced";
    eventVenue.value =
        selectedEvent.venue || selectedEvent.location || "Venue not announced";
    summarySeats.textContent =
        selectedSeatStats.availableSeats > 0
            ? `${selectedSeatStats.availableSeats} left`
            : "Sold Out";

    const mapUrl = getSafeMapLink(
        selectedEvent.mapLink || selectedEvent.googleMapsLink || ""
    );

    if (mapUrl) {
        eventMapLink.href = mapUrl;
        mapLinkGroup.hidden = false;
    } else {
        eventMapLink.removeAttribute("href");
        mapLinkGroup.hidden = true;
    }

    const existingBooking = findExistingUserBooking(selectedEvent.id);

    if (selectedSeatStats.availableSeats <= 0) {
        ticketCount.max = 1;
        ticketCount.value = 1;
        continuePaymentBtn.disabled = true;
        showBookingAlert(
            "All seats for this event are currently booked (Sold Out).",
            "error"
        );
    } else if (existingBooking) {
        continuePaymentBtn.disabled = true;
        showBookingAlert(
            `You already booked this event (${existingBooking.bookingId}). Only 1 booking per user is allowed.`,
            "warning"
        );
    } else {
        const maxBookable = Math.min(10, selectedSeatStats.availableSeats);
        ticketCount.max = maxBookable;
        if (Number(ticketCount.value) > maxBookable) {
            ticketCount.value = maxBookable;
        }
        if (Number(ticketCount.value) < 1) {
            ticketCount.value = 1;
        }
        continuePaymentBtn.disabled = false;
    }

    calculatePrice();
    updateSummary();
}

// =======================================
// PRICE & SUMMARY
// =======================================

function calculatePrice() {
    const tickets = Math.max(0, Number(ticketCount.value) || 0);
    const total = tickets * currentPrice;

    pricePerTicket.value = formatPriceLabel(currentPrice);
    totalPrice.value = formatPriceLabel(total);
    summaryUnitPrice.textContent = formatPriceLabel(currentPrice);
    summaryTickets.textContent = tickets;
    summaryPrice.textContent = formatPriceLabel(total);
}

function updateSummary() {
    summaryName.textContent = fullName.value || "-";
    summaryEvent.textContent = selectedEvent?.title || "-";
    summaryDate.textContent = eventDate.value || "-";
    summaryTime.textContent = eventTime.value || "-";
    summaryVenue.textContent = eventVenue.value || "-";
}

eventName.addEventListener("change", selectEvent);
ticketCount.addEventListener("input", calculatePrice);
fullName.addEventListener("input", updateSummary);

// =======================================
// FORM SUBMIT
// =======================================

bookingForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const user = await authPromise;
    if (!user) {
        window.location.replace("index.html");
        return;
    }

    if (!bookingForm.reportValidity()) return;

    if (!selectedEvent) {
        showBookingAlert("Please select an event first.", "error");
        return;
    }

    if (isEventExpired(selectedEvent)) {
        showBookingAlert("This event has already started. Booking is closed.", "error");
        await loadEventsAndBookings();
        return;
    }

    const existingBooking = findExistingUserBooking(selectedEvent.id);
    if (existingBooking) {
        continuePaymentBtn.disabled = true;
        showBookingAlert(
            `Duplicate booking prevented: you already booked this event (${existingBooking.bookingId}).`,
            "error"
        );
        return;
    }

    const tickets = Number(ticketCount.value);
    if (!Number.isInteger(tickets) || tickets < 1 || tickets > 10) {
        showBookingAlert("Please select between 1 and 10 tickets.", "error");
        return;
    }

    const latestStats = getEventSeatStats(selectedEvent, allBookings);
    if (tickets > latestStats.availableSeats) {
        showBookingAlert(
            `Only ${latestStats.availableSeats} seat(s) available for this event.`,
            "error"
        );
        return;
    }

    const total = tickets * currentPrice;
    const platformFee = Math.round(total * 0.10);
    const creatorPayout = total - platformFee;

    const bookingDetails = {
        bookingId: bookingId.value,
        eventId: selectedEvent.id,
        event: selectedEvent.title || "Untitled Event",
        eventDate: selectedEvent.date || "",
        eventTime: selectedEvent.time || "",
        eventVenue: selectedEvent.venue || selectedEvent.location || "",
        eventMapLink: getSafeMapLink(
            selectedEvent.mapLink || selectedEvent.googleMapsLink || ""
        ),
        eventCategory: selectedEvent.category || "",
        name: fullName.value.trim(),
        email: email.value.trim(),
        accountEmail: user.email || "",
        createdBy: user.uid,
        phone: phone.value.trim(),
        pricePerTicket: currentPrice,
        tickets: tickets,
        total: total,
        platformFee: platformFee,
        creatorPayout: creatorPayout,
        creatorUpiId: selectedEvent.creatorUpiId || ""
    };

    sessionStorage.setItem("pendingBooking", JSON.stringify(bookingDetails));
    sessionStorage.removeItem("selectedEventId");
    window.location.href = "payment.html";
});

// =======================================
// INITIAL LOAD & AUTO REFRESH
// =======================================

async function initializeBooking() {
    await authPromise;
    if (!currentUser) return;
    await loadEventsAndBookings();
    calculatePrice();
    updateSummary();
}

initializeBooking();

setInterval(async () => {
    if (currentUser) {
        await loadEventsAndBookings();
    }
}, 20000);