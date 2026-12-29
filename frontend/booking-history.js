import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";
import {
    collection,
    query,
    where,
    getDocs
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";
import { escapeHTML, formatCurrency, formatEventDate } from "./event-utils.js";
import { generateQRDataURL } from "./qr-utils.js";

const listEl = document.getElementById("bookingHistoryList");
const searchEl = document.getElementById("historySearchInput");
const statusEl = document.getElementById("historyStatusFilter");
const sortEl = document.getElementById("historySortSelect");

const totalBookingsEl = document.getElementById("totalBookingsCount");
const totalTicketsEl = document.getElementById("totalTicketsCount");
const totalSpentEl = document.getElementById("totalSpentAmount");

let allBookings = [];
let activeModalBooking = null;

function toMillis(value) {
    if (!value) return 0;
    if (typeof value.toMillis === "function") return value.toMillis();
    if (typeof value.seconds === "number") return value.seconds * 1000;
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
}

function getAmount(item) {
    const raw = item.totalPrice ?? item.total ?? item.amount ?? item.price ?? 0;
    const num = Number(raw);
    return Number.isFinite(num) ? num : 0;
}

function getTickets(item) {
    const raw = item.tickets ?? item.seats ?? item.ticketCount ?? 1;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : 1;
}

function getStatusKey(item) {
    const raw = String(item.bookingStatus || item.paymentStatus || "confirmed").toLowerCase();
    if (raw.includes("cancel")) return "cancelled";
    if (raw.includes("complet") || raw.includes("paid") || raw.includes("confirm")) return "confirmed";
    return raw;
}

function buildQRPayload(booking) {
    return JSON.stringify({
        bookingId: booking.bookingId || booking.id,
        event: booking.event || booking.eventTitle || "Event",
        eventDate: booking.eventDate || "",
        tickets: getTickets(booking),
        type: "EVENT_ENTRY"
    });
}

function ensureTicketModal() {
    let modal = document.getElementById("bookingTicketModal");
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = "bookingTicketModal";
    modal.className = "ticket-modal-overlay";
    modal.hidden = true;
    modal.innerHTML = `
        <div class="ticket-modal-card" role="dialog" aria-modal="true" aria-labelledby="ticketModalTitle">
            <div class="ticket-modal-header">
                <h2 id="ticketModalTitle">Event Ticket</h2>
                <button type="button" class="secondary-btn ticket-modal-close" id="closeTicketModalBtn" aria-label="Close ticket">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>
            <div class="ticket-modal-body" id="ticketModalBody"></div>
            <div class="ticket-modal-footer">
                <button type="button" class="secondary-btn" id="modalPrintBtn">
                    <i class="fa-solid fa-print"></i> Print
                </button>
                <button type="button" class="primary-btn" id="modalDownloadBtn">
                    <i class="fa-solid fa-download"></i> Download Receipt
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    const closeModal = () => {
        modal.hidden = true;
        activeModalBooking = null;
    };

    modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
    });
    modal.querySelector("#closeTicketModalBtn")?.addEventListener("click", closeModal);
    modal.querySelector("#modalPrintBtn")?.addEventListener("click", () => window.print());
    modal.querySelector("#modalDownloadBtn")?.addEventListener("click", () => {
        if (activeModalBooking) downloadBookingReceipt(activeModalBooking);
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !modal.hidden) closeModal();
    });

    return modal;
}

function openTicketModal(booking) {
    const modal = ensureTicketModal();
    const body = modal.querySelector("#ticketModalBody");
    if (!body) return;

    activeModalBooking = booking;

    const bookingCode = booking.bookingId || booking.id;
    const title = booking.event || booking.eventTitle || "Untitled Event";
    const totalVal = getAmount(booking);
    const unitVal = Number(booking.pricePerTicket ?? 0);
    const qrDataUrl = generateQRDataURL(buildQRPayload(booking), 210);

    body.innerHTML = `
        <div class="ticket-modal-grid">
            <div class="ticket-details">
                <p><strong>Event:</strong> ${escapeHTML(title)}</p>
                <p><strong>Booking ID:</strong> ${escapeHTML(bookingCode)}</p>
                <p><strong>Attendee:</strong> ${escapeHTML(booking.name || "-")}</p>
                <p><strong>Email:</strong> ${escapeHTML(booking.email || "-")}</p>
                <p><strong>Phone:</strong> ${escapeHTML(booking.phone || "-")}</p>
                <p><strong>Date & Time:</strong> ${escapeHTML(formatEventDate(booking.eventDate))} ${escapeHTML(booking.eventTime || "")}</p>
                <p><strong>Venue:</strong> ${escapeHTML(booking.eventVenue || "-")}</p>
                <p><strong>Tickets:</strong> ${getTickets(booking)}</p>
                <p><strong>Price / Ticket:</strong> ${unitVal === 0 ? "FREE (₹0)" : formatCurrency(unitVal)}</p>
                <p><strong>Total:</strong> ${totalVal === 0 ? "FREE (₹0)" : formatCurrency(totalVal)}</p>
                <p><strong>Payment:</strong> ${escapeHTML(booking.paymentMethod || "UPI_QR")} (${escapeHTML(booking.paymentStatus || "CONFIRMED")})</p>
                <p><strong>UTR / Ref:</strong> ${escapeHTML(booking.utrNumber || "-")}</p>
            </div>
            <div class="ticket-qr-box">
                <img src="${qrDataUrl}" alt="Event Entry QR Code">
                <span>Scan at Venue Entry</span>
            </div>
        </div>
    `;

    modal.hidden = false;
}

function downloadBookingReceipt(booking) {
    const bookingCode = booking.bookingId || booking.id;
    const qrDataUrl = generateQRDataURL(buildQRPayload(booking), 240);
    const totalVal = getAmount(booking);
    const unitVal = Number(booking.pricePerTicket ?? 0);

    const receiptHTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Alanz Creation - Ticket ${escapeHTML(bookingCode)}</title>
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
.print-btn{display:block;margin:22px auto 0;padding:12px 24px;background:#087eaf;color:#fff;border:none;border-radius:7px;cursor:pointer;font-size:15px}
@media print{body{background:#fff;padding:0}.receipt{box-shadow:none}.print-btn{display:none}}
</style>
</head>
<body>
<div class="receipt">
    <div class="header">
        <h1>ALANZ CREATION</h1>
        <h2>EVENT TICKET & RECEIPT</h2>
    </div>
    <div class="success">${escapeHTML(booking.paymentStatus || booking.bookingStatus || "CONFIRMED")}</div>
    <div class="row"><span>Booking ID</span><span>${escapeHTML(bookingCode)}</span></div>
    <div class="row"><span>Customer Name</span><span>${escapeHTML(booking.name || "-")}</span></div>
    <div class="row"><span>Email</span><span>${escapeHTML(booking.email || "-")}</span></div>
    <div class="row"><span>Phone</span><span>${escapeHTML(booking.phone || "-")}</span></div>
    <div class="row"><span>Event Name</span><span>${escapeHTML(booking.event || booking.eventTitle || "Event")}</span></div>
    <div class="row"><span>Date & Time</span><span>${escapeHTML(formatEventDate(booking.eventDate))} ${escapeHTML(booking.eventTime || "")}</span></div>
    <div class="row"><span>Venue</span><span>${escapeHTML(booking.eventVenue || "-")}</span></div>
    <div class="row"><span>Tickets</span><span>${getTickets(booking)}</span></div>
    <div class="row"><span>Price / Ticket</span><span>${unitVal === 0 ? "FREE (₹0)" : formatCurrency(unitVal)}</span></div>
    <div class="row"><span>Payment Method</span><span>${escapeHTML(booking.paymentMethod || "UPI_QR")}</span></div>
    <div class="row"><span>UTR / Ref ID</span><span>${escapeHTML(booking.utrNumber || "-")}</span></div>
    <div class="total"><span>Total Amount</span><span>${totalVal === 0 ? "FREE (₹0)" : formatCurrency(totalVal)}</span></div>
    <div class="qr-section">
        <h3>EVENT ENTRY QR</h3>
        <img src="${qrDataUrl}" alt="Event Entry QR Code">
        <p>Booking ID: ${escapeHTML(bookingCode)}</p>
    </div>
    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
</div>
</body>
</html>`;

    const blob = new Blob([receiptHTML], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Alanz-Creation-Ticket-${bookingCode}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function renderSummary(items) {
    const activeItems = items.filter((item) => getStatusKey(item) !== "cancelled");
    const count = items.length;
    const tickets = activeItems.reduce((sum, item) => sum + getTickets(item), 0);
    const spent = activeItems.reduce((sum, item) => sum + getAmount(item), 0);

    totalBookingsEl.textContent = String(count);
    totalTicketsEl.textContent = String(tickets);
    totalSpentEl.textContent = formatCurrency(spent);
}

function renderBookings() {
    const term = (searchEl?.value || "").trim().toLowerCase();
    const statusFilter = statusEl?.value || "all";
    const sortBy = sortEl?.value || "newest";

    let filtered = allBookings.filter((item) => {
        const statusKey = getStatusKey(item);
        const matchesStatus = statusFilter === "all" || statusKey === statusFilter;

        const haystack = [
            item.event,
            item.eventTitle,
            item.bookingId,
            item.id,
            item.eventVenue,
            item.utrNumber
        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();

        const matchesTerm = !term || haystack.includes(term);
        return matchesStatus && matchesTerm;
    });

    filtered = [...filtered].sort((a, b) => {
        const amountA = getAmount(a);
        const amountB = getAmount(b);
        const timeA = toMillis(a.createdAt || a.bookedAt || a.eventDate);
        const timeB = toMillis(b.createdAt || b.bookedAt || b.eventDate);

        if (sortBy === "oldest") return timeA - timeB;
        if (sortBy === "amount-desc") return amountB - amountA;
        if (sortBy === "amount-asc") return amountA - amountB;
        return timeB - timeA;
    });

    renderSummary(filtered);

    if (!filtered.length) {
        listEl.innerHTML = `<p class="history-empty">No matching booking history found.</p>`;
        return;
    }

    listEl.innerHTML = "";

    filtered.forEach((item) => {
        const title = item.event || item.eventTitle || "Untitled Event";
        const bookingCode = item.bookingId || item.id;
        const dateText = `${formatEventDate(item.eventDate)}${item.eventTime ? ` • ${item.eventTime}` : ""}`;
        const venueText = item.eventVenue || "Venue TBA";
        const tickets = getTickets(item);
        const amount = getAmount(item);
        const badgeText = item.paymentStatus || item.bookingStatus || "CONFIRMED";
        const statusClass = getStatusKey(item);

        const trackLink = item.eventId
            ? `<a class="secondary-btn history-receipt-btn" href="tracking.html?eventId=${encodeURIComponent(item.eventId)}">
                   <i class="fa-solid fa-location-dot"></i> Track
               </a>`
            : "";

        const card = document.createElement("article");
        card.className = "history-card";

        card.innerHTML = `
            <div>
                <h3>${escapeHTML(title)}</h3>
                <div class="history-meta">
                    <span><i class="fa-regular fa-calendar"></i> ${escapeHTML(dateText)}</span>
                    <span><i class="fa-solid fa-location-dot"></i> ${escapeHTML(venueText)}</span>
                    <span><i class="fa-solid fa-ticket"></i> ${tickets} ticket(s)</span>
                    <span><i class="fa-solid fa-hashtag"></i> ${escapeHTML(bookingCode)}</span>
                </div>
            </div>
            <div class="history-right">
                <span class="status-pill ${escapeHTML(statusClass)}">${escapeHTML(badgeText)}</span>
                <strong>${amount === 0 ? "FREE (₹0)" : formatCurrency(amount)}</strong>
                <button type="button" class="primary-btn history-receipt-btn history-view-btn">
                    <i class="fa-solid fa-qrcode"></i> View
                </button>
                ${trackLink}
                <button type="button" class="secondary-btn history-receipt-btn history-download-btn">
                    <i class="fa-solid fa-download"></i> Receipt
                </button>
            </div>
        `;

        card.querySelector(".history-view-btn")?.addEventListener("click", () => {
            openTicketModal(item);
        });

        card.querySelector(".history-download-btn")?.addEventListener("click", () => {
            downloadBookingReceipt(item);
        });

        listEl.appendChild(card);
    });
}

async function fetchUserBookings(user) {
    const colRef = collection(db, "bookings");
    const uidQueries = [
        query(colRef, where("createdBy", "==", user.uid)),
        query(colRef, where("userId", "==", user.uid)),
        query(colRef, where("uid", "==", user.uid))
    ];

    const merged = new Map();

    for (const q of uidQueries) {
        try {
            const snap = await getDocs(q);
            snap.forEach((docSnap) => {
                merged.set(docSnap.id, { id: docSnap.id, ...docSnap.data() });
            });
        } catch (err) {
            console.warn("Booking UID query skipped:", err?.code || err);
        }
    }

    if (merged.size === 0 && user.email) {
        const emailQueries = [
            query(colRef, where("accountEmail", "==", user.email)),
            query(colRef, where("email", "==", user.email))
        ];

        for (const q of emailQueries) {
            try {
                const snap = await getDocs(q);
                snap.forEach((docSnap) => {
                    merged.set(docSnap.id, { id: docSnap.id, ...docSnap.data() });
                });
            } catch (err) {
                console.warn("Booking email query skipped:", err?.code || err);
            }
        }
    }

    return Array.from(merged.values());
}

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.replace("index.html");
        return;
    }

    if (listEl) {
        listEl.innerHTML = `<p class="history-empty">Loading booking history...</p>`;
    }

    try {
        allBookings = await fetchUserBookings(user);
        renderBookings();
    } catch (error) {
        console.error("Booking history load error:", error);
        if (listEl) {
            listEl.innerHTML = `<p class="history-empty">Unable to load booking history right now.</p>`;
        }
    }
});

searchEl?.addEventListener("input", renderBookings);
statusEl?.addEventListener("change", renderBookings);
sortEl?.addEventListener("change", renderBookings);