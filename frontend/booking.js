import { auth, db } from "./firebase.js";

import {
    collection,
    getDocs
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";

import {
    escapeHTML,
    formatCurrency,
    formatEventDate,
    getEventSeatStats,
    getSafeMapLink,
    isConfirmedBooking,
    isEventExpired,
    parseEventDateTime,
    parsePrice
} from "./event-utils.js";

import { generateQRDataURL } from "./qr-utils.js";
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

const bookingHistoryContainer = document.getElementById("bookingHistoryContainer");
const ticketModal = document.getElementById("ticketModal");
const ticketModalContent = document.getElementById("ticketModalContent");
const closeTicketModalBtn = document.getElementById("closeTicketModalBtn");
const modalDownloadReceiptBtn = document.getElementById("modalDownloadReceiptBtn");
const modalPrintTicketBtn = document.getElementById("modalPrintTicketBtn");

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
let activeModalBooking = null;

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
// LOAD EVENTS & BOOKINGS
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
            renderBookingHistory();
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
        renderBookingHistory();
    } catch (error) {
        console.error("Event Loading Error:", error);
        eventName.innerHTML = '<option value="">Unable to load events</option>';
        if (bookingHistoryContainer) {
            bookingHistoryContainer.innerHTML =
                '<p class="history-empty">Unable to load booking history.</p>';
        }
    }
}

// =======================================
// CHECK DUPLICATE USER BOOKING
// =======================================

function findExistingUserBooking(eventId) {
    if (!currentUser || !eventId) return null;
    return (
        allBookings.find(
            (b) =>
                b.eventId === eventId &&
                b.createdBy === currentUser.uid &&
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
            `You already have a confirmed booking (${existingBooking.bookingId}) for this event. Duplicate bookings are prevented — view your ticket in Booking History below.`,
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
        showBookingAlert(
            `Duplicate booking blocked: you already booked this event (${existingBooking.bookingId}).`,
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
    const platformFee = Math.round(total * 0.10);      // 10% website commission
    const creatorPayout = total - platformFee;         // 90% event creator-ku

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
// BOOKING HISTORY + TICKET RECEIPT
// =======================================

function buildQRPayload(booking) {
    return JSON.stringify({
        bookingId: booking.bookingId,
        event: booking.event,
        eventDate: booking.eventDate,
        tickets: booking.tickets,
        type: "EVENT_ENTRY"
    });
}

function downloadBookingReceipt(booking) {
    const qrDataUrl = generateQRDataURL(buildQRPayload(booking), 240);
    const totalVal = Number(booking.totalPrice ?? booking.total ?? 0);
    const unitVal = Number(booking.pricePerTicket ?? 0);

    const receiptHTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Alanz Creation - Ticket ${escapeHTML(booking.bookingId)}</title>
<style>
*{box-sizing:border-box}
body{margin:0;padding:30px;background:#f1f5f9;font-family:Arial,sans-serif;color:#1e293b}
.receipt{max-width:650px;margin:20px auto;padding:35px;background:#fff;border-radius:15px;box-shadow:0 5px 25px rgba(0,0,0,.08)}
.header{text-align:center;padding-bottom:20px;border-bottom:2px dashed #cbd5e1}
.header h1{color:#087eaf;margin-bottom:5px;letter-spacing:2px}
.success{text-align:center;margin:22px 0;padding:12px;background:#dcfce7;color:#15803d;border-radius:8px;font-weight:bold}
.row{display:flex;justify-content:space-between;gap:15px;padding:12px 0;border-bottom:1px solid #e2e8f0}
.row span:first-child{color:#64748b}
.row span:last-child{font-weight:bold;text-align:right;overflow-wrap:anywhere}
.total{margin-top:20px;padding:16px;background:#eff6ff;border-radius:10px;display:flex;justify-content:space-between;font-size:19px;font-weight:bold;color:#075985}
.qr-section{text-align:center;margin-top:26px;padding:20px;border:2px dashed #087eaf;border-radius:12px}
.qr-section img{width:210px;height:210px;display:block;margin:14px auto}
.footer{text-align:center;margin-top:26px;padding-top:16px;border-top:2px dashed #cbd5e1;color:#64748b;font-size:13px}
.print-btn{display:block;margin:22px auto 0;padding:12px 24px;background:#087eaf;color:#fff;border:none;border-radius:7px;cursor:pointer;font-size:15px}
@media print{body{background:#fff;padding:0}.receipt{box-shadow:none}.print-btn{display:none}}
</style>
</head>
<body>
<div class="receipt">
    <div class="header">
        <h1>ALANZ CREATION</h1>
        <h2>EVENT TICKET & RECEIPT</h2>
        <p>Event Management System</p>
    </div>
    <div class="success">BOOKING STATUS (${escapeHTML(booking.paymentStatus || "PAID")})</div>
    <div class="details">
        <div class="row"><span>Booking ID</span><span>${escapeHTML(booking.bookingId)}</span></div>
        <div class="row"><span>Customer Name</span><span>${escapeHTML(booking.name)}</span></div>
        <div class="row"><span>Email</span><span>${escapeHTML(booking.email)}</span></div>
        <div class="row"><span>Phone</span><span>${escapeHTML(booking.phone || "-")}</span></div>
        <div class="row"><span>Event Name</span><span>${escapeHTML(booking.event)}</span></div>
        <div class="row"><span>Event Date</span><span>${escapeHTML(booking.eventDate)}</span></div>
        <div class="row"><span>Event Time</span><span>${escapeHTML(booking.eventTime || "-")}</span></div>
        <div class="row"><span>Venue</span><span>${escapeHTML(booking.eventVenue || "-")}</span></div>
        <div class="row"><span>Tickets</span><span>${Number(booking.tickets || 1)}</span></div>
        <div class="row"><span>Price Per Ticket</span><span>${formatPriceLabel(unitVal)}</span></div>
        <div class="row"><span>Payment Method</span><span>${escapeHTML(booking.paymentMethod || "UPI_QR")}</span></div>
        <div class="row"><span>UTR / Ref ID</span><span>${escapeHTML(booking.utrNumber || "-")}</span></div>
        <div class="row"><span>Payment Status</span><span>${escapeHTML(booking.paymentStatus || "PENDING_VERIFICATION")}</span></div>
    </div>
    <div class="total"><span>Total Amount</span><span>${formatPriceLabel(totalVal)}</span></div>
    <div class="qr-section">
        <h3>EVENT ENTRY QR</h3>
        <img src="${qrDataUrl}" alt="Event Entry QR Code">
        <p>Booking ID: ${escapeHTML(booking.bookingId)}</p>
    </div>
    <div class="footer">
        <p>Thank you for using Alanz Creation!</p>
    </div>
    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
</div>
</body>
</html>`;

    const blob = new Blob([receiptHTML], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Alanz-Creation-Ticket-${booking.bookingId}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function openTicketModal(booking) {
    if (!ticketModal || !ticketModalContent) return;
    activeModalBooking = booking;

    const qrDataUrl = generateQRDataURL(buildQRPayload(booking), 200);
    const totalVal = Number(booking.totalPrice ?? booking.total ?? 0);

    ticketModalContent.innerHTML = `
        <div class="modal-ticket-details">
            <p><strong>Booking ID:</strong> ${escapeHTML(booking.bookingId)}</p>
            <p><strong>Attendee:</strong> ${escapeHTML(booking.name)}</p>
            <p><strong>Event:</strong> ${escapeHTML(booking.event)}</p>
            <p><strong>Date & Time:</strong> ${escapeHTML(booking.eventDate)} ${escapeHTML(booking.eventTime || "")}</p>
            <p><strong>Venue:</strong> ${escapeHTML(booking.eventVenue || "-")}</p>
            <p><strong>Tickets:</strong> ${Number(booking.tickets || 1)}</p>
            <p><strong>Total Paid:</strong> ${formatPriceLabel(totalVal)}</p>
            <p><strong>UTR:</strong> ${escapeHTML(booking.utrNumber || "-")}</p>
            <p class="demo-paid-pill">${escapeHTML(booking.paymentStatus || "PENDING_VERIFICATION")} · ${escapeHTML(booking.bookingStatus || "PENDING_APPROVAL")}</p>
        </div>
        <img class="modal-qr-img" src="${qrDataUrl}" alt="Event Entry QR">
    `;

    ticketModal.hidden = false;
}

closeTicketModalBtn?.addEventListener("click", () => {
    if (ticketModal) ticketModal.hidden = true;
    activeModalBooking = null;
});
ticketModal?.addEventListener("click", (e) => {
    if (e.target === ticketModal) {
        ticketModal.hidden = true;
        activeModalBooking = null;
    }
});
modalDownloadReceiptBtn?.addEventListener("click", () => {
    if (activeModalBooking) downloadBookingReceipt(activeModalBooking);
});
modalPrintTicketBtn?.addEventListener("click", () => window.print());

function renderBookingHistory() {
    if (!bookingHistoryContainer || !currentUser) return;

    const myBookings = allBookings
        .filter((b) => b.createdBy === currentUser.uid)
        .sort((a, b) => {
            const tA = a.createdAt?.toMillis?.() || 0;
            const tB = b.createdAt?.toMillis?.() || 0;
            return tB - tA;
        });

    bookingHistoryContainer.innerHTML = "";

    if (myBookings.length === 0) {
        bookingHistoryContainer.innerHTML =
            '<p class="history-empty">You have not made any bookings yet.</p>';
        return;
    }

    myBookings.forEach((booking) => {
        const card = document.createElement("div");
        card.className = "history-card";

        const linkedEvent = rawEvents.find((ev) => ev.id === booking.eventId);
        const isActiveUpcoming = linkedEvent && !isEventExpired(linkedEvent);

        const header = document.createElement("div");
        header.className = "history-card-top";

        const title = document.createElement("h3");
        title.textContent = booking.event || "Untitled Event";

        const statusBadge = document.createElement("span");
        statusBadge.className = "history-status-badge";
        statusBadge.textContent = booking.paymentStatus || "PENDING_VERIFICATION";

        header.append(title, statusBadge);

        const meta = document.createElement("div");
        meta.className = "history-meta";

        const lines = [
            `Booking ID: ${booking.bookingId || booking.id}`,
            `Date: ${formatEventDate(booking.eventDate)} ${booking.eventTime ? "• " + booking.eventTime : ""}`,
            `Venue: ${booking.eventVenue || "-"}`,
            `Tickets: ${booking.tickets || 1} • Total: ${formatPriceLabel(booking.totalPrice ?? 0)}`,
            `Payment: ${booking.paymentMethod || "UPI_QR"} (${booking.bookingStatus || "PENDING_APPROVAL"})`
        ];

        lines.forEach((txt) => {
            const p = document.createElement("p");
            p.textContent = txt;
            meta.appendChild(p);
        });

        const actions = document.createElement("div");
        actions.className = "history-actions";

        const viewBtn = document.createElement("button");
        viewBtn.type = "button";
        viewBtn.className = "history-btn primary";
        viewBtn.innerHTML = '<i class="fa-solid fa-qrcode"></i> View Ticket';
        viewBtn.addEventListener("click", () => openTicketModal(booking));

        const dlBtn = document.createElement("button");
        dlBtn.type = "button";
        dlBtn.className = "history-btn";
        dlBtn.innerHTML = '<i class="fa-solid fa-download"></i> Receipt';
        dlBtn.addEventListener("click", () => downloadBookingReceipt(booking));

        actions.append(viewBtn, dlBtn);

        if (isActiveUpcoming) {
            const trackBtn = document.createElement("button");
            trackBtn.type = "button";
            trackBtn.className = "history-btn";
            trackBtn.innerHTML = '<i class="fa-solid fa-location-dot"></i> Track';
            trackBtn.addEventListener("click", () => {
                window.location.href = "tracking.html";
            });
            actions.appendChild(trackBtn);
        }

        card.append(header, meta, actions);
        bookingHistoryContainer.appendChild(card);
    });
}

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