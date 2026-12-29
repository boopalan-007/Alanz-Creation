import { auth, db } from "./firebase.js";

import {
    collection,
    addDoc,
    doc,
    getDoc,
    getDocs,
    query,
    where,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";

import {
    escapeHTML,
    formatCurrency,
    getEventSeatStats,
    isConfirmedBooking,
    isEventExpired
} from "./event-utils.js";

import { generateQRDataURL } from "./qr-utils.js";
import { syncUserPreferences } from "./user-preferences.js";

// =======================================
// CONFIG
// =======================================

// Render backend URL podunga (trailing slash illama)
const BACKEND_URL = "https://alanz-creation-1.onrender.com";
const CASHFREE_MODE = "sandbox"; // Live-ku pogumbodhu "production" nu maathunga
const COMMISSION_RATE = 0.10; // 10% platform fee, 90% creator payout

// =======================================
// HTML ELEMENTS
// =======================================

const bookingId = document.getElementById("bookingId");
const customerName = document.getElementById("customerName");
const eventName = document.getElementById("eventName");
const eventDate = document.getElementById("eventDate");
const ticketCount = document.getElementById("ticketCount");
const totalAmount = document.getElementById("totalAmount");
const paymentStatus = document.getElementById("paymentStatus");

const successBtn = document.getElementById("successBtn");
const cancelBtn = document.getElementById("cancelBtn");

const resultPopup = document.getElementById("resultPopup");
const resultIcon = document.getElementById("resultIcon");
const resultTitle = document.getElementById("resultTitle");
const resultMessage = document.getElementById("resultMessage");
const resultButton = document.getElementById("resultButton");

// =======================================
// VARIABLES
// =======================================

let isProcessing = false;
let paymentCompleted = false;

let pendingBooking = null;
let savedBooking = null;

// Initialize Cashfree JS SDK v3
const cashfree = typeof window.Cashfree === "function"
    ? window.Cashfree({ mode: CASHFREE_MODE })
    : null;

// =======================================
// AUTHENTICATION
// =======================================

const authReady = new Promise((resolve) => {
    let unsubscribe = null;
    unsubscribe = onAuthStateChanged(auth, async (user) => {
        if (unsubscribe) unsubscribe();
        if (user) {
            await syncUserPreferences(user);
        }
        resolve(user);
    });
});

// =======================================
// HELPER FUNCTIONS
// =======================================

function formatPriceLabel(amount) {
    return Number(amount) === 0 ? "FREE (₹0)" : formatCurrency(amount);
}

function isSameUserBooking(booking, uid) {
    if (!booking || !uid) return false;
    return (
        booking.createdBy === uid ||
        booking.userId === uid ||
        booking.uid === uid
    );
}

async function parseJsonSafe(res, fallbackLabel) {
    const rawText = await res.text();
    if (!rawText) {
        return {
            data: {},
            rawText: "",
            parseError: `${fallbackLabel}: empty response (HTTP ${res.status})`
        };
    }
    try {
        return { data: JSON.parse(rawText), rawText, parseError: null };
    } catch {
        return {
            data: {},
            rawText,
            parseError: `${fallbackLabel}: non-JSON response (HTTP ${res.status}) - ${rawText.slice(0, 140)}`
        };
    }
}

function createEntryQRData() {
    return JSON.stringify({
        bookingId: savedBooking.bookingId,
        event: savedBooking.event,
        eventDate: savedBooking.eventDate,
        tickets: savedBooking.tickets,
        type: "EVENT_ENTRY"
    });
}

function getLocalEntryQRImage() {
    return generateQRDataURL(createEntryQRData(), 240);
}

// =======================================
// LOAD BOOKING DETAILS
// =======================================

function loadBookingDetails() {
    const storedData = sessionStorage.getItem("pendingBooking");

    if (!storedData) {
        alert("No pending booking found!");
        window.location.href = "booking.html";
        return false;
    }

    try {
        pendingBooking = JSON.parse(storedData);
    } catch {
        alert("Invalid booking information!");
        window.location.href = "booking.html";
        return false;
    }

    const tickets = Number(pendingBooking.tickets);
    const amount = Number(pendingBooking.total);

    if (
        !pendingBooking.bookingId ||
        !pendingBooking.name ||
        !pendingBooking.email ||
        !pendingBooking.event ||
        !pendingBooking.eventDate ||
        !Number.isInteger(tickets) ||
        tickets < 1 ||
        tickets > 10 ||
        !Number.isFinite(amount) ||
        amount < 0
    ) {
        alert("Booking details are incomplete or invalid!");
        window.location.href = "booking.html";
        return false;
    }

    bookingId.textContent = pendingBooking.bookingId;
    customerName.textContent = pendingBooking.name;
    eventName.textContent = pendingBooking.event;
    eventDate.textContent = pendingBooking.eventDate;
    ticketCount.textContent = tickets;
    totalAmount.textContent = formatPriceLabel(amount);

    paymentStatus.textContent = amount === 0 ? "FREE EVENT" : "READY TO PAY";
    paymentStatus.style.color = amount === 0 ? "#00e6a0" : "#ffc857";

    if (successBtn) {
        successBtn.innerHTML =
            amount === 0
                ? '<i class="fa-solid fa-check"></i> Confirm Free Booking'
                : `<i class="fa-solid fa-lock"></i> Pay ${formatCurrency(amount)} Securely`;
    }

    return true;
}

// =======================================
// RESULT POPUP
// =======================================

function showResult(success, message) {
    if (success) {
        resultIcon.className = "fa-solid fa-circle-check";
        resultIcon.style.color = "#00e6a0";
        resultTitle.textContent = "Booking Confirmed!";
        resultButton.textContent = "View Ticket";
    } else {
        resultIcon.className = "fa-solid fa-circle-xmark";
        resultIcon.style.color = "#ff7185";
        resultTitle.textContent = "Payment Notice";
        resultButton.textContent = "Close";
    }

    resultMessage.textContent = message;
    resultPopup.classList.add("active");
}

// =======================================
// DOWNLOAD RECEIPT WITH ENTRY QR
// =======================================

function downloadReceipt() {
    if (!savedBooking) {
        alert("Receipt is not available yet.");
        return;
    }

    const qrImageSource = getLocalEntryQRImage();

    const receiptHTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Alanz Creation - Event Ticket</title>
<style>
*{box-sizing:border-box}
body{margin:0;padding:30px;background:#f1f5f9;font-family:Arial,sans-serif;color:#1e293b}
.receipt{max-width:650px;margin:30px auto;padding:35px;background:white;border-radius:15px;box-shadow:0 5px 25px rgba(0,0,0,0.08)}
.header{text-align:center;padding-bottom:20px;border-bottom:2px dashed #cbd5e1}
.header h1{color:#087eaf;margin-bottom:5px;letter-spacing:2px}
.header p{color:#64748b;margin-top:5px}
.success{text-align:center;margin:25px 0;padding:12px;background:#dcfce7;color:#15803d;border-radius:8px;font-weight:bold}
.details{margin-top:25px}
.row{display:flex;justify-content:space-between;gap:15px;padding:13px 0;border-bottom:1px solid #e2e8f0}
.row span:first-child{color:#64748b}
.row span:last-child{font-weight:bold;text-align:right;overflow-wrap:anywhere}
.total{margin-top:20px;padding:18px;background:#eff6ff;border-radius:10px;display:flex;justify-content:space-between;font-size:20px;font-weight:bold;color:#075985}
.qr-section{text-align:center;margin-top:30px;padding:20px;border:2px dashed #087eaf;border-radius:12px}
.qr-section h2{color:#075985}
.qr-section img{width:220px;height:220px;object-fit:contain;display:block;margin:15px auto}
.qr-section p{color:#64748b;font-size:13px}
.footer{text-align:center;margin-top:30px;padding-top:20px;border-top:2px dashed #cbd5e1;color:#64748b;font-size:13px;line-height:1.6}
.print-btn{display:block;margin:25px auto 0;padding:12px 25px;background:#087eaf;color:white;border:none;border-radius:7px;cursor:pointer;font-size:15px}
@media print{body{background:white;padding:0}.receipt{margin:0 auto;box-shadow:none}.print-btn{display:none}}
</style>
</head>
<body>
<div class="receipt">
    <div class="header">
        <h1>ALANZ CREATION</h1>
        <h2>EVENT TICKET & RECEIPT</h2>
        <p>Event Management System</p>
    </div>
    <div class="success">${escapeHTML(savedBooking.paymentStatus)}</div>
    <div class="details">
        <div class="row"><span>Booking ID</span><span>${escapeHTML(savedBooking.bookingId)}</span></div>
        <div class="row"><span>Customer Name</span><span>${escapeHTML(savedBooking.name)}</span></div>
        <div class="row"><span>Email</span><span>${escapeHTML(savedBooking.email)}</span></div>
        <div class="row"><span>Phone</span><span>${escapeHTML(savedBooking.phone || "-")}</span></div>
        <div class="row"><span>Event Name</span><span>${escapeHTML(savedBooking.event)}</span></div>
        <div class="row"><span>Event Date</span><span>${escapeHTML(savedBooking.eventDate)}</span></div>
        <div class="row"><span>Event Time</span><span>${escapeHTML(savedBooking.eventTime || "-")}</span></div>
        <div class="row"><span>Venue</span><span>${escapeHTML(savedBooking.eventVenue || "-")}</span></div>
        <div class="row"><span>Tickets</span><span>${savedBooking.tickets}</span></div>
        <div class="row"><span>Price Per Ticket</span><span>${formatPriceLabel(savedBooking.pricePerTicket)}</span></div>
        <div class="row"><span>Payment Method</span><span>${escapeHTML(savedBooking.paymentMethod)}</span></div>
        <div class="row"><span>Payment Ref ID</span><span>${escapeHTML(savedBooking.paymentRef || "-")}</span></div>
        <div class="row"><span>Payment Status</span><span>${escapeHTML(savedBooking.paymentStatus)}</span></div>
    </div>
    <div class="total"><span>Total Amount</span><span>${formatPriceLabel(savedBooking.totalPrice)}</span></div>
    <div class="qr-section">
        <h2>EVENT ENTRY QR</h2>
        <img src="${qrImageSource}" alt="Event Entry QR Code">
        <p>Booking ID: ${escapeHTML(savedBooking.bookingId)}</p>
        <p>Show this QR at the event entrance.</p>
    </div>
    <div class="footer">
        <p>Thank you for booking with Alanz Creation!</p>
    </div>
    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
</div>
</body>
</html>`;

    const blob = new Blob([receiptHTML], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Alanz-Creation-Ticket-${savedBooking.bookingId}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// =======================================
// GENERATE TICKET UI
// =======================================

function generateDemoTicket() {
    const oldTicket = document.getElementById("demoTicket");
    if (oldTicket) oldTicket.remove();

    const qrDataURL = getLocalEntryQRImage();

    const ticket = document.createElement("section");
    ticket.id = "demoTicket";

    ticket.innerHTML = `
        <h2>ALANZ CREATION</h2>
        <h3>EVENT TICKET</h3>

        <div class="ticket-details">
            <p><strong>Booking ID:</strong> ${escapeHTML(savedBooking.bookingId)}</p>
            <p><strong>Name:</strong> ${escapeHTML(savedBooking.name)}</p>
            <p><strong>Event:</strong> ${escapeHTML(savedBooking.event)}</p>
            <p><strong>Date:</strong> ${escapeHTML(savedBooking.eventDate)}</p>
            <p><strong>Tickets:</strong> ${savedBooking.tickets}</p>
            <p><strong>Amount:</strong> ${formatPriceLabel(savedBooking.totalPrice)}</p>
            <p><strong>Payment:</strong> ${escapeHTML(savedBooking.paymentMethod)}</p>
            <p><strong>Ref ID:</strong> ${escapeHTML(savedBooking.paymentRef || "-")}</p>
            <p class="demo-paid">${escapeHTML(savedBooking.paymentStatus)}</p>
        </div>

        <img
            src="${qrDataURL}"
            alt="Event Ticket QR"
            width="220"
            height="220">

        <div class="ticket-action-row">
            <button id="downloadReceiptBtn" type="button">
                <i class="fa-solid fa-download"></i>
                Download Ticket with QR
            </button>

            <button id="printDemoTicket" type="button">
                <i class="fa-solid fa-print"></i>
                Print Ticket
            </button>

            <button id="goHistoryBtn" type="button">
                <i class="fa-solid fa-clock-rotate-left"></i>
                Booking History
            </button>
        </div>
    `;

    document.querySelector(".payment-container").appendChild(ticket);

    document
        .getElementById("downloadReceiptBtn")
        .addEventListener("click", downloadReceipt);

    document
        .getElementById("printDemoTicket")
        .addEventListener("click", () => window.print());

    document
        .getElementById("goHistoryBtn")
        .addEventListener("click", () => {
            window.location.href = "booking-history.html";
        });
}

// =======================================
// SAVE CONFIRMED BOOKING TO FIRESTORE
// =======================================

async function saveConfirmedBooking({ user, total, isFree, creatorVendorId, paymentRef }) {
    const platformFee = isFree ? 0 : Math.round(total * COMMISSION_RATE);
    const creatorPayout = total - platformFee;

    const bookingData = {
        bookingId: pendingBooking.bookingId,
        eventId: pendingBooking.eventId || "",
        name: pendingBooking.name,
        email: pendingBooking.email,
        accountEmail: user.email || pendingBooking.accountEmail || "",
        phone: pendingBooking.phone || "",
        event: pendingBooking.event,
        eventDate: pendingBooking.eventDate,
        eventTime: pendingBooking.eventTime || "",
        eventVenue: pendingBooking.eventVenue || "",
        eventMapLink: pendingBooking.eventMapLink || "",
        eventCategory: pendingBooking.eventCategory || "",
        pricePerTicket: Number(pendingBooking.pricePerTicket || 0),
        tickets: Number(pendingBooking.tickets),
        totalPrice: total,
        platformFee,
        creatorPayout,
        creatorVendorId: creatorVendorId || "",
        paymentRef: isFree ? "FREE" : paymentRef,
        paymentMethod: isFree ? "FREE" : "CASHFREE_EASY_SPLIT",
        paymentStatus: isFree ? "FREE_CONFIRMED" : "PAID",
        bookingStatus: "CONFIRMED",
        payoutStatus: isFree ? "NOT_APPLICABLE" : "AUTO_SPLIT",
        isDemo: false,
        createdBy: user.uid,
        userId: user.uid,
        uid: user.uid,
        createdAt: serverTimestamp()
    };

    await addDoc(collection(db, "bookings"), bookingData);

    savedBooking = {
        ...bookingData,
        totalPrice: total
    };

    paymentCompleted = true;
    sessionStorage.setItem("completedBookingId", pendingBooking.bookingId);
    sessionStorage.removeItem("pendingBooking");

    paymentStatus.textContent = bookingData.paymentStatus;
    paymentStatus.style.color = "#00e6a0";

    generateDemoTicket();
    downloadReceipt();

    showResult(
        true,
        isFree
            ? "Your free booking is confirmed! Your entry ticket has been generated."
            : "Payment verified automatically! Your ticket is confirmed and 90/10 split is processed."
    );
}

// =======================================
// COMPLETE PAYMENT (CASHFREE EASY SPLIT)
// =======================================

async function completePayment() {
    if (isProcessing || paymentCompleted) return;

    const total = Number(pendingBooking.total);
    const isFree = total === 0;

    isProcessing = true;
    successBtn.disabled = true;
    if (cancelBtn) cancelBtn.disabled = true;
    successBtn.textContent = isFree ? "Confirming..." : "Starting Checkout...";

    try {
        const user = await authReady;
        if (!user) {
            throw new Error("Please login before completing booking.");
        }

        if (pendingBooking.createdBy && pendingBooking.createdBy !== user.uid) {
            throw new Error("Booking session belongs to a different account.");
        }

        const existingSessionId = sessionStorage.getItem("completedBookingId");
        if (existingSessionId === pendingBooking.bookingId) {
            throw new Error("This booking is already completed.");
        }

        // Re-verify event existence, expiry, duplicate booking, and seat availability
        let creatorVendorId = pendingBooking.creatorVendorId || "";
        if (pendingBooking.eventId) {
            const [eventSnap, eventBookingsSnap] = await Promise.all([
                getDoc(doc(db, "events", pendingBooking.eventId)),
                getDocs(
                    query(
                        collection(db, "bookings"),
                        where("eventId", "==", pendingBooking.eventId)
                    )
                )
            ]);

            if (!eventSnap.exists()) {
                throw new Error("Selected event no longer exists.");
            }

            const eventRecord = { id: eventSnap.id, ...eventSnap.data() };
            creatorVendorId = eventRecord.creatorVendorId || creatorVendorId;

            if (
                String(eventRecord.status || "active").toLowerCase() !== "active" ||
                isEventExpired(eventRecord)
            ) {
                throw new Error("This event is no longer open for booking.");
            }

            const existingEventBookings = eventBookingsSnap.docs.map((d) => ({
                id: d.id,
                ...d.data()
            }));

            const duplicateUserBooking = existingEventBookings.find(
                (b) => isSameUserBooking(b, user.uid) && isConfirmedBooking(b)
            );
            if (duplicateUserBooking) {
                throw new Error(
                    `Duplicate booking prevented: you already booked this event (${duplicateUserBooking.bookingId}).`
                );
            }

            const duplicateId = existingEventBookings.find(
                (b) => b.bookingId === pendingBooking.bookingId
            );
            if (duplicateId) {
                throw new Error("This Booking ID has already been processed.");
            }

            const stats = getEventSeatStats(eventRecord, existingEventBookings);
            if (Number(pendingBooking.tickets) > stats.availableSeats) {
                throw new Error(
                    `Only ${stats.availableSeats} seat(s) left for this event.`
                );
            }
        }

        // Free Event: Confirm immediately
        if (isFree) {
            await saveConfirmedBooking({
                user,
                total: 0,
                isFree: true,
                creatorVendorId,
                paymentRef: "FREE"
            });
            return;
        }

        if (!cashfree) {
            throw new Error("Cashfree SDK failed to load. Check payment.html script tag.");
        }

        const apiBase = BACKEND_URL.replace(/\/+$/, "");

        // 1. Create Order in Flask Backend (attaches 90/10 Easy Split)
        const orderRes = await fetch(`${apiBase}/api/cashfree/create-order`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                orderId: pendingBooking.bookingId,
                amount: total,
                customerId: user.uid,
                customerName: pendingBooking.name,
                customerEmail: pendingBooking.email,
                customerPhone: pendingBooking.phone || "9999999999",
                vendorId: creatorVendorId,
                returnUrl: `${window.location.origin}${window.location.pathname}`
            })
        });

        const { data: orderData, parseError: orderParseError } = await parseJsonSafe(
            orderRes,
            "Create order"
        );
        if (orderParseError) {
            throw new Error(orderParseError);
        }
        if (!orderRes.ok || !orderData.payment_session_id) {
            throw new Error(orderData.error || "Could not create Cashfree payment order.");
        }

        // 2. Open Cashfree Checkout Modal
        const result = await cashfree.checkout({
            paymentSessionId: orderData.payment_session_id,
            redirectTarget: "_modal"
        });

        if (result.error) {
            throw new Error(result.error.message || "Payment cancelled or failed.");
        }

        // 3. Auto-Verify Order Status via Flask Backend
        successBtn.textContent = "Verifying Payment...";
        const verifyRes = await fetch(
            `${apiBase}/api/cashfree/verify-order/${encodeURIComponent(orderData.order_id)}`
        );
        const { data: verifyData, parseError: verifyParseError } = await parseJsonSafe(
            verifyRes,
            "Verify order"
        );
        if (verifyParseError) {
            throw new Error(verifyParseError);
        }

        if (!verifyRes.ok || verifyData.order_status !== "PAID") {
            throw new Error(
                `Payment not completed (Status: ${verifyData.order_status || "UNKNOWN"}).`
            );
        }

        // 4. Save Confirmed Booking & Generate Ticket
        await saveConfirmedBooking({
            user,
            total,
            isFree: false,
            creatorVendorId,
            paymentRef: String(verifyData.cf_order_id || orderData.order_id)
        });
    } catch (error) {
        console.error("Cashfree Payment Error:", error);
        showResult(false, error.message);
    } finally {
        isProcessing = false;
        successBtn.disabled = paymentCompleted;
        if (cancelBtn) cancelBtn.disabled = paymentCompleted;
        if (!paymentCompleted && pendingBooking) {
            const amt = Number(pendingBooking.total);
            successBtn.innerHTML =
                amt === 0
                    ? '<i class="fa-solid fa-check"></i> Confirm Free Booking'
                    : `<i class="fa-solid fa-lock"></i> Pay ${formatCurrency(amt)} Securely`;
        }
    }
}

// =======================================
// BUTTON EVENTS
// =======================================

successBtn?.addEventListener("click", completePayment);

cancelBtn?.addEventListener("click", () => {
    if (isProcessing || paymentCompleted) return;
    window.location.href = "booking.html";
});

resultButton?.addEventListener("click", () => {
    resultPopup.classList.remove("active");
    if (paymentCompleted) {
        document.getElementById("demoTicket")?.scrollIntoView({
            behavior: "smooth"
        });
    }
});

// =======================================
// INITIALIZE PAYMENT PAGE
// =======================================

async function initializePaymentPage() {
    if (!loadBookingDetails()) return;

    const user = await authReady;
    if (!user) {
        alert("Please login to continue.");
        window.location.replace("index.html");
        return;
    }

    if (pendingBooking.createdBy && pendingBooking.createdBy !== user.uid) {
        alert("Please use the same account used for booking.");
        window.location.href = "booking.html";
    }
}

initializePaymentPage();