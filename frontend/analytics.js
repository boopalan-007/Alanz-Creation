// =======================================
// ALANZ CREATION - ANALYTICS DASHBOARD
// =======================================

import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";

import {
    collection,
    getDocs
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

import {
    formatCurrency,
    formatEventDate,
    getEventSeatStats,
    isConfirmedBooking
} from "./event-utils.js";

import { syncUserPreferences } from "./user-preferences.js";

// =======================================
// AUTH CHECK
// =======================================

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.replace("index.html");
        return;
    }

    await syncUserPreferences(user);
    await loadAnalytics();
});

// =======================================
// BACK BUTTON
// =======================================

document.getElementById("backBtn")?.addEventListener("click", () => {
    window.location.href = "dashboard.html";
});

// =======================================
// LOAD ANALYTICS
// =======================================

async function loadAnalytics() {
    try {
        const [eventSnapshot, bookingSnapshot, communitySnapshot] =
            await Promise.all([
                getDocs(collection(db, "events")),
                getDocs(collection(db, "bookings")),
                getDocs(collection(db, "community"))
            ]);

        const events = eventSnapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        const bookings = bookingSnapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        const confirmedBookings = bookings.filter(isConfirmedBooking);

        document.getElementById("totalEvents").textContent =
            events.length.toLocaleString("en-IN");
        document.getElementById("totalBookings").textContent =
            confirmedBookings.length.toLocaleString("en-IN");
        document.getElementById("totalUsers").textContent =
            communitySnapshot.size.toLocaleString("en-IN");

        // Sum confirmed booking revenue (demo totals)
        const revenue = confirmedBookings.reduce((sum, booking) => {
            const amount = Number(
                booking.totalPrice ??
                    Number(booking.pricePerTicket || 0) * Number(booking.tickets || 0)
            );
            return sum + (Number.isFinite(amount) && amount > 0 ? amount : 0);
        }, 0);

        document.getElementById("totalRevenue").textContent =
            formatCurrency(revenue);

        const table = document.getElementById("eventTable");
        table.innerHTML = "";

        if (events.length === 0) {
            const emptyRow = document.createElement("tr");
            const cell = document.createElement("td");
            cell.colSpan = 6;
            cell.textContent = "No events created yet.";
            emptyRow.appendChild(cell);
            table.appendChild(emptyRow);
            return;
        }

        events
            .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
            .forEach((event) => {
                const stats = getEventSeatStats(event, bookings);

                const row = document.createElement("tr");

                const titleTd = document.createElement("td");
                titleTd.textContent = event.title || "-";

                const catTd = document.createElement("td");
                catTd.textContent = event.category || "-";

                const dateTd = document.createElement("td");
                dateTd.textContent = formatEventDate(event.date);

                const locTd = document.createElement("td");
                locTd.textContent = event.venue || event.location || "-";

                const seatsTd = document.createElement("td");
                seatsTd.textContent = `${stats.bookedSeats} / ${stats.totalSeats}`;

                const priceTd = document.createElement("td");
                priceTd.textContent =
                    Number(event.price) === 0
                        ? "FREE"
                        : formatCurrency(event.price || 0);

                row.append(titleTd, catTd, dateTd, locTd, seatsTd, priceTd);
                table.appendChild(row);
            });
    } catch (error) {
        console.error("Analytics Error:", error);
        alert("Failed to load analytics data.");
    }
}
