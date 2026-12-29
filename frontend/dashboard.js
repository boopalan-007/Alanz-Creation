// =======================================
// ALANZ CREATION - DASHBOARD JAVASCRIPT
// =======================================

import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";

import {
    collection,
    onSnapshot,
    doc,
    getDoc
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

import {
    FALLBACK_EVENT_IMAGE,
    FALLBACK_PROFILE_IMAGE,
    escapeHTML,
    formatCurrency,
    formatEventDate,
    getEventSeatStats,
    getSafeMapLink,
    isConfirmedBooking,
    isEventExpired,
    resolveEventImage
} from "./event-utils.js";

import {
    getCachedNotificationEnabled,
    saveThemePreference,
    syncUserPreferences
} from "./user-preferences.js";

// =======================================
// GLOBAL VARIABLES
// =======================================

let currentUser = null;
let rawEvents = [];
let allBookings = [];
let allEvents = [];
let selectedCategory = "all";
let statsStarted = false;
let notificationsEnabled = getCachedNotificationEnabled();
let notificationsRead = false;

const $ = (id) => document.getElementById(id);

const eventContainer = $("eventContainer");
const searchInput = $("searchInput");
const categoryButtons = document.querySelectorAll("#dashboardCategories button");

// =======================================
// EVENT DETAILS MODAL
// =======================================

const eventDetailModal = $("eventDetailModal");
const closeEventModalBtn = $("closeEventModalBtn");
let activeModalEvent = null;

function openEventModal(event) {
    if (!eventDetailModal || !event) return;
    activeModalEvent = event;

    const stats = getEventSeatStats(event, allBookings);

    const modalImg = $("modalEventImage");
    modalImg.src = resolveEventImage(event);
    modalImg.onerror = () => {
        modalImg.onerror = null;
        modalImg.src = FALLBACK_EVENT_IMAGE;
    };

    $("modalEventCategory").textContent = event.category || "Event";
    $("modalEventTitle").textContent = event.title || "Untitled Event";
    $("modalEventDate").textContent = formatEventDate(event.date);
    $("modalEventTime").textContent = event.time || "Time TBA";
    $("modalEventVenue").textContent =
        event.venue || event.location || "Venue TBA";
    $("modalEventPrice").textContent =
        Number(event.price) === 0 ? "FREE" : formatCurrency(event.price);
    $("modalEventSeats").textContent =
        `${stats.availableSeats} available / ${stats.totalSeats} total`;
    $("modalEventParking").textContent =
        event.parking || "Not specified";
    $("modalEventOrganizer").textContent =
        event.organizer || "Alanz Creation";
    $("modalEventDescription").textContent =
        event.description || "No additional description provided.";

    const mapLink = $("modalEventMapLink");
    const safeUrl = getSafeMapLink(event.mapLink || event.googleMapsLink || "");
    if (safeUrl) {
        mapLink.href = safeUrl;
        mapLink.hidden = false;
    } else {
        mapLink.removeAttribute("href");
        mapLink.hidden = true;
    }

    const modalBookBtn = $("modalBookBtn");
    if (stats.availableSeats <= 0) {
        modalBookBtn.disabled = true;
        modalBookBtn.textContent = "Sold Out";
    } else {
        modalBookBtn.disabled = false;
        modalBookBtn.innerHTML =
            '<i class="fa-solid fa-ticket"></i> Book Ticket';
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
$("modalBookBtn")?.addEventListener("click", () => {
    if (!activeModalEvent) return;
    window.location.href =
        "booking.html?eventId=" + encodeURIComponent(activeModalEvent.id);
});

// =======================================
// MOBILE SIDEBAR DRAWER
// =======================================

const sidebar = $("sidebar");
const sidebarOverlay = $("sidebarOverlay");
const mobileMenuBtn = $("mobileMenuBtn");

function closeSidebar() {
    sidebar?.classList.remove("open");
    sidebarOverlay?.classList.remove("active");
}

mobileMenuBtn?.addEventListener("click", () => {
    sidebar?.classList.add("open");
    sidebarOverlay?.classList.add("active");
});

sidebarOverlay?.addEventListener("click", closeSidebar);

// =======================================
// NOTIFICATIONS PANEL
// =======================================

const notificationBtn = $("notificationBtn");
const notificationDot = $("notificationDot");
const notificationPanel = $("notificationPanel");
const notificationList = $("notificationList");
const markReadBtn = $("markReadBtn");

function renderNotifications() {
    if (!notificationList) return;

    if (!notificationsEnabled) {
        if (notificationDot) notificationDot.hidden = true;
        notificationList.innerHTML =
            '<p class="notification-empty">Notifications are turned off in Settings.</p>';
        return;
    }

    const items = [];

    const upcomingActive = allEvents.slice(0, 3);
    upcomingActive.forEach((ev) => {
        items.push({
            icon: "fa-calendar-days",
            text: `Upcoming: ${ev.title || "Event"} on ${formatEventDate(ev.date)}`,
            href: `booking.html?eventId=${encodeURIComponent(ev.id)}`
        });
    });

    if (currentUser) {
        const myConfirmed = allBookings
            .filter((b) => b.createdBy === currentUser.uid && isConfirmedBooking(b))
            .slice(0, 2);

        myConfirmed.forEach((b) => {
            items.push({
                icon: "fa-ticket",
                text: `Confirmed booking (${b.bookingId}): ${b.event || "Event"}`,
                href: "booking.html#history"
            });
        });
    }

    if (notificationDot) {
        notificationDot.hidden = notificationsRead || items.length === 0;
    }

    if (items.length === 0) {
        notificationList.innerHTML =
            '<p class="notification-empty">You are all caught up! No new notifications.</p>';
        return;
    }

    notificationList.innerHTML = "";
    items.forEach((item) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "notification-item";

        const icon = document.createElement("i");
        icon.className = `fa-solid ${item.icon}`;

        const span = document.createElement("span");
        span.textContent = item.text;

        btn.append(icon, span);
        btn.addEventListener("click", () => {
            window.location.href = item.href;
        });
        notificationList.appendChild(btn);
    });
}

notificationBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!notificationPanel) return;
    const isHidden = notificationPanel.hidden;
    notificationPanel.hidden = !isHidden;
    notificationBtn.setAttribute("aria-expanded", String(isHidden));
    if (isHidden) {
        notificationsRead = true;
        if (notificationDot) notificationDot.hidden = true;
    }
});

markReadBtn?.addEventListener("click", () => {
    notificationsRead = true;
    if (notificationDot) notificationDot.hidden = true;
    if (notificationPanel) notificationPanel.hidden = true;
});

document.addEventListener("click", (e) => {
    if (
        notificationPanel &&
        !notificationPanel.hidden &&
        !notificationPanel.contains(e.target) &&
        !notificationBtn?.contains(e.target)
    ) {
        notificationPanel.hidden = true;
        notificationBtn?.setAttribute("aria-expanded", "false");
    }
});

// =======================================
// AUTHENTICATION + PROFILE VERIFICATION
// =======================================

async function initializeDashboard(user) {
    const loader = $("loader");

    if (!user) {
        window.location.replace("index.html");
        return;
    }

    currentUser = user;
    let userData;

    try {
        const userRef = doc(db, "users", user.uid);
        const userSnapshot = await getDoc(userRef);

        if (
            !userSnapshot.exists() ||
            userSnapshot.data().profileCompleted !== true
        ) {
            window.location.replace("profile.html");
            return;
        }

        userData = userSnapshot.data();
        const prefs = await syncUserPreferences(user);
        if (prefs) {
            notificationsEnabled = prefs.notificationToggle;
            updateThemeButtonUI(prefs.isDark);
        }
    } catch (error) {
        console.error("Profile Verification Error:", error);
        if (loader) loader.style.display = "none";
        alert("Unable to verify your profile. Please try again.");
        return;
    }

    const name =
        userData.name ||
        userData.fullName ||
        user.displayName ||
        user.email?.split("@")[0] ||
        "Member";

    if ($("userName")) $("userName").textContent = name;
    if ($("profileUserName")) $("profileUserName").textContent = name;
    if ($("profileCardName")) $("profileCardName").textContent = name;

    const profilePhoto = userData.photoURL || user.photoURL || "";
    const profileImages = [$("profileImage"), $("profileCardImage")];

    profileImages.forEach((img) => {
        if (!img) return;
        img.src = profilePhoto || FALLBACK_PROFILE_IMAGE;
        img.onerror = () => {
            img.onerror = null;
            img.src = FALLBACK_PROFILE_IMAGE;
        };
    });

    if (!statsStarted) {
        statsStarted = true;
        startDashboardStats(user);
    }

    if (loader) loader.style.display = "none";
}

let authInitialized = false;

onAuthStateChanged(auth, async (user) => {
    if (authInitialized) return;
    authInitialized = true;
    await initializeDashboard(user);
});

// =======================================
// EVENT FILTERING & DISPLAY
// =======================================

function matchesCategory(event) {
    if (selectedCategory === "all") return true;
    const cat = String(event.category || "").toLowerCase().trim();
    if (selectedCategory === "AI") {
        return cat === "ai" || cat.includes("artificial intelligence") || cat.includes("ai ");
    }
    return cat === selectedCategory.toLowerCase();
}

function sortDashboardEvents(list) {
    const sortMode = document.getElementById("dashboardSortEvents")?.value || "date-asc";
    return [...list].sort((a, b) => {
        if (sortMode === "date-desc") {
            return (b.date || "").localeCompare(a.date || "");
        }
        if (sortMode === "price-asc") {
            return (Number(a.price) || 0) - (Number(b.price) || 0);
        }
        if (sortMode === "price-desc") {
            return (Number(b.price) || 0) - (Number(a.price) || 0);
        }
        if (sortMode === "name-asc") {
            return (a.title || "").localeCompare(b.title || "");
        }
        if (sortMode === "seats-desc") {
            const seatsA = getEventSeatStats(a, allBookings).availableSeats;
            const seatsB = getEventSeatStats(b, allBookings).availableSeats;
            return seatsB - seatsA;
        }
        return (a.date || "").localeCompare(b.date || "");
    });
}

function updateAndDisplayEvents() {
    allEvents = rawEvents
        .filter((event) => {
            const status = String(event.status || "active").toLowerCase();
            return status === "active" && !isEventExpired(event);
        })
        .sort((a, b) => (a.date || "").localeCompare(b.date || ""));

    const queryText = (searchInput?.value || "").toLowerCase().trim();
    const priceMode = document.getElementById("dashboardPriceFilter")?.value || "all";
    const availMode = document.getElementById("dashboardAvailabilityFilter")?.value || "all";

    const filtered = allEvents.filter((event) => {
        if (!matchesCategory(event)) return false;

        const price = Number(event.price) || 0;
        if (priceMode === "free" && price !== 0) return false;
        if (priceMode === "paid" && price <= 0) return false;

        if (availMode === "available") {
            const stats = getEventSeatStats(event, allBookings);
            if (stats.availableSeats <= 0) return false;
        }

        if (!queryText) return true;

        return (
            (event.title || "").toLowerCase().includes(queryText) ||
            (event.location || event.venue || "").toLowerCase().includes(queryText) ||
            (event.category || "").toLowerCase().includes(queryText)
        );
    });

    displayEvents(sortDashboardEvents(filtered));
    renderNotifications();
}

["dashboardPriceFilter", "dashboardAvailabilityFilter", "dashboardSortEvents"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", updateAndDisplayEvents);
});

function displayEvents(events) {
    if (!eventContainer) return;
    eventContainer.innerHTML = "";

    if (events.length === 0) {
        eventContainer.innerHTML =
            "<p>No upcoming events match your current filter.</p>";
        return;
    }

    events.forEach((event) => {
        const stats = getEventSeatStats(event, allBookings);

        const card = document.createElement("div");
        card.className = "event-card";

        const img = document.createElement("img");
        img.src = resolveEventImage(event);
        img.alt = event.title || "Event";
        img.onerror = () => {
            img.onerror = null;
            img.src = FALLBACK_EVENT_IMAGE;
        };

        const content = document.createElement("div");
        content.className = "event-content";

        const categoryBadge = document.createElement("span");
        categoryBadge.className = "event-category-pill";
        categoryBadge.textContent = event.category || "Event";

        const title = document.createElement("h3");
        title.textContent = event.title || "Untitled Event";

        const location = document.createElement("p");
        location.textContent =
            "📍 " + (event.venue || event.location || "Location unavailable");

        const date = document.createElement("p");
        date.textContent = "🗓 " + formatEventDate(event.date);

        const time = document.createElement("p");
        time.textContent = "🕒 " + (event.time || "Time unavailable");

        const seatsInfo = document.createElement("p");
        seatsInfo.className = "event-seats-line";
        seatsInfo.textContent =
            stats.availableSeats > 0
                ? `🎟 ${stats.availableSeats} / ${stats.totalSeats} seats left`
                : "🎟 Sold Out";

        const footer = document.createElement("div");
        footer.className = "event-footer";

        const price = document.createElement("span");
        price.className = "event-price-tag";
        price.textContent =
            Number(event.price) === 0 ? "FREE" : formatCurrency(event.price);

        const actions = document.createElement("div");
        actions.className = "event-card-actions";

        const detailsBtn = document.createElement("button");
        detailsBtn.type = "button";
        detailsBtn.className = "detailsBtn";
        detailsBtn.textContent = "Details";
        detailsBtn.addEventListener("click", () => openEventModal(event));

        const bookBtn = document.createElement("button");
        bookBtn.type = "button";
        bookBtn.className = "bookBtn";

        if (stats.availableSeats <= 0) {
            bookBtn.textContent = "Sold Out";
            bookBtn.disabled = true;
        } else {
            bookBtn.textContent = "Book Ticket";
            bookBtn.addEventListener("click", () => {
                window.location.href =
                    "booking.html?eventId=" + encodeURIComponent(event.id);
            });
        }

        actions.append(detailsBtn, bookBtn);
        footer.append(price, actions);
        content.append(categoryBadge, title, location, date, time, seatsInfo, footer);
        card.append(img, content);
        eventContainer.appendChild(card);
    });
}

categoryButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
        selectedCategory = btn.dataset.category || "all";
        categoryButtons.forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        updateAndDisplayEvents();
    });
});

searchInput?.addEventListener("input", updateAndDisplayEvents);

// =======================================
// DASHBOARD STATISTICS
// =======================================

function startDashboardStats(user) {
    const eventCount = $("eventCount");
    const bookingCount = $("bookingCount");
    const communityCount = $("communityCount");

    onSnapshot(
        collection(db, "events"),
        (snapshot) => {
            rawEvents = snapshot.docs.map((d) => ({
                id: d.id,
                ...d.data()
            }));

            if (eventCount) {
                eventCount.textContent = snapshot.size.toLocaleString("en-IN");
            }

            updateAndDisplayEvents();
        },
        (error) => {
            console.error("Event Count Error:", error);
            if (eventCount) eventCount.textContent = "—";
            if (eventContainer) {
                eventContainer.innerHTML =
                    "<p>Unable to load events. Please refresh.</p>";
            }
        }
    );

    onSnapshot(
        collection(db, "bookings"),
        (snapshot) => {
            allBookings = snapshot.docs.map((d) => ({
                id: d.id,
                ...d.data()
            }));

            if (bookingCount) {
                bookingCount.textContent = snapshot.size.toLocaleString("en-IN");
            }

            updateAndDisplayEvents();
        },
        (error) => {
            console.error("Booking Count Error:", error);
            if (bookingCount) bookingCount.textContent = "—";
        }
    );

    onSnapshot(
        collection(db, "users"),
        (snapshot) => {
            if (communityCount) {
                communityCount.textContent = snapshot.size.toLocaleString("en-IN");
            }
        },
        (error) => {
            console.error("User Count Error:", error);
            if (communityCount) communityCount.textContent = "—";
        }
    );

    startPersonalActivityScore(user);
    startSeatAvailabilityMonitor();
}

// =======================================
// MY ACTIVITY SCORE
// =======================================

function startPersonalActivityScore(user) {
    const scoreContainer = $("activityScoreContent");
    if (!scoreContainer) return;

    let myEvents = [];
    let myBookings = [];
    let myPosts = [];

    function calculateScore() {
        const eventPoints = Math.min(myEvents.length * 20, 40);
        const bookingPoints = Math.min(myBookings.length * 10, 30);
        const communityPoints = Math.min(myPosts.length * 5, 30);

        const totalScore = eventPoints + bookingPoints + communityPoints;

        let level = "Getting Started";
        if (totalScore >= 80) level = "Outstanding Member";
        else if (totalScore >= 50) level = "Active Member";
        else if (totalScore >= 25) level = "Regular Member";

        scoreContainer.innerHTML = `
            <div class="activity-score-main">
                <div class="score-circle">
                    <strong>${totalScore}</strong>
                    <span>OUT OF 100</span>
                </div>
                <div class="score-description">
                    <h3>${level}</h3>
                    <p>
                        Keep using Alanz Creation to improve
                        your activity score.
                    </p>
                </div>
            </div>

            <div class="activity-score-grid">
                <div class="score-stat">
                    <div class="score-stat-icon">
                        <i class="fa-solid fa-calendar-plus"></i>
                    </div>
                    <div>
                        <p>Events Created</p>
                        <h3>${myEvents.length}</h3>
                    </div>
                </div>

                <div class="score-stat">
                    <div class="score-stat-icon">
                        <i class="fa-solid fa-ticket"></i>
                    </div>
                    <div>
                        <p>Bookings</p>
                        <h3>${myBookings.length}</h3>
                    </div>
                </div>

                <div class="score-stat">
                    <div class="score-stat-icon">
                        <i class="fa-solid fa-comments"></i>
                    </div>
                    <div>
                        <p>Community Posts</p>
                        <h3>${myPosts.length}</h3>
                    </div>
                </div>
            </div>

            <div class="score-progress">
                <div class="score-progress-heading">
                    <span>Activity Progress</span>
                    <span>${totalScore}/100</span>
                </div>
                <div class="score-progress-track">
                    <div
                        class="score-progress-fill"
                        style="width:${totalScore}%">
                    </div>
                </div>
            </div>
        `;
    }

    onSnapshot(
        collection(db, "events"),
        (snapshot) => {
            myEvents = snapshot.docs
                .map((d) => d.data())
                .filter((event) => event.createdByUid === user.uid);
            calculateScore();
        },
        (error) => console.error("Activity Events Error:", error)
    );

    onSnapshot(
        collection(db, "bookings"),
        (snapshot) => {
            myBookings = snapshot.docs
                .map((d) => d.data())
                .filter(
                    (booking) =>
                        booking.createdBy === user.uid &&
                        isConfirmedBooking(booking)
                );
            calculateScore();
        },
        (error) => console.error("Activity Bookings Error:", error)
    );

    onSnapshot(
        collection(db, "community"),
        (snapshot) => {
            myPosts = snapshot.docs
                .map((d) => d.data())
                .filter((post) => post.createdByUid === user.uid);
            calculateScore();
        },
        (error) => console.error("Activity Community Error:", error)
    );
}

// =======================================
// SEAT AVAILABILITY MONITOR
// =======================================

function startSeatAvailabilityMonitor() {
    const eventSelect = $("seatEventSelect");
    const result = $("seatAvailabilityResult");

    if (!eventSelect || !result) return;

    let eventsData = [];
    let bookingsData = [];
    let selectedEventId = "";

    function renderEvents() {
        const previousSelection = selectedEventId;

        const activeEvents = eventsData.filter(
            (event) =>
                String(event.status || "active").toLowerCase() === "active" &&
                !isEventExpired(event)
        );

        eventSelect.innerHTML = `
            <option value="">Choose an event</option>
            ${activeEvents
                .map(
                    (event) => `
                <option value="${escapeHTML(event.id)}">
                    ${escapeHTML(event.title || event.name || "Untitled Event")}
                </option>
            `
                )
                .join("")}
        `;

        const stillExists = activeEvents.some(
            (event) => event.id === previousSelection
        );

        if (stillExists) {
            eventSelect.value = previousSelection;
            selectedEventId = previousSelection;
        } else {
            eventSelect.value = "";
            selectedEventId = "";
        }

        if (activeEvents.length === 0) {
            result.innerHTML = `
                <div class="seat-empty">
                    <i class="fa-solid fa-calendar-xmark"></i>
                    <p>No active events available.</p>
                </div>
            `;
            return;
        }

        if (selectedEventId) {
            renderSelectedEvent();
        } else {
            result.innerHTML = `
                <div class="seat-empty">
                    <i class="fa-solid fa-ticket"></i>
                    <p>Select an event to view seat availability.</p>
                </div>
            `;
        }
    }

    function renderSelectedEvent() {
        selectedEventId = eventSelect.value;

        if (!selectedEventId) {
            result.innerHTML = `
                <div class="seat-empty">
                    <i class="fa-solid fa-ticket"></i>
                    <p>Select an event to view seat availability.</p>
                </div>
            `;
            return;
        }

        const event = eventsData.find((item) => item.id === selectedEventId);

        if (!event || isEventExpired(event)) {
            selectedEventId = "";
            eventSelect.value = "";
            renderEvents();
            return;
        }

        const stats = getEventSeatStats(event, bookingsData);

        result.innerHTML = `
            <div class="seat-stats-grid">
                <div class="seat-stat">
                    <i class="fa-solid fa-chair"></i>
                    <h3>${stats.totalSeats}</h3>
                    <p>Total Seats</p>
                </div>

                <div class="seat-stat">
                    <i class="fa-solid fa-ticket"></i>
                    <h3>${stats.bookedSeats}</h3>
                    <p>Booked Seats</p>
                </div>

                <div class="seat-stat">
                    <i class="fa-solid fa-check-circle"></i>
                    <h3>${stats.availableSeats}</h3>
                    <p>Available Seats</p>
                </div>
            </div>

            <div class="seat-progress">
                <div class="seat-progress-info">
                    <span>Booking Progress</span>
                    <span>${stats.occupancyPercent}%</span>
                </div>
                <div class="seat-progress-track">
                    <div
                        class="seat-progress-fill"
                        style="width:${stats.occupancyPercent}%">
                    </div>
                </div>
            </div>
        `;
    }

    eventSelect.addEventListener("change", renderSelectedEvent);

    onSnapshot(
        collection(db, "events"),
        (snapshot) => {
            eventsData = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
            renderEvents();
        },
        (error) => {
            console.error("Seat Events Error:", error);
            result.innerHTML = `
                <div class="seat-empty">
                    <p>Unable to load events.</p>
                </div>
            `;
        }
    );

    onSnapshot(
        collection(db, "bookings"),
        (snapshot) => {
            bookingsData = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
            if (selectedEventId) renderSelectedEvent();
        },
        (error) => {
            console.error("Seat Bookings Error:", error);
            result.innerHTML = `
                <div class="seat-empty">
                    <p>Unable to load booking details.</p>
                </div>
            `;
        }
    );

    setInterval(renderEvents, 15000);
}

// =======================================
// LATEST COMMUNITY POSTS
// =======================================

const dashboardCommunityFeed = $("dashboardCommunityFeed");

if (dashboardCommunityFeed) {
    onSnapshot(
        collection(db, "community"),
        (snapshot) => {
            dashboardCommunityFeed.innerHTML = "";

            const posts = snapshot.docs.map((d) => ({
                id: d.id,
                ...d.data()
            }));

            posts.sort((a, b) => {
                const dateA = a.createdAt?.toMillis?.() || 0;
                const dateB = b.createdAt?.toMillis?.() || 0;
                return dateB - dateA;
            });

            if (posts.length === 0) {
                dashboardCommunityFeed.innerHTML =
                    "<p>No community posts yet.</p>";
                return;
            }

            posts.slice(0, 4).forEach((post) => {
                const card = document.createElement("div");
                card.className = "community-post";

                const img = document.createElement("img");
                img.src = post.photoURL || FALLBACK_PROFILE_IMAGE;
                img.alt = "Member avatar";
                img.onerror = () => {
                    img.onerror = null;
                    img.src = FALLBACK_PROFILE_IMAGE;
                };

                const content = document.createElement("div");

                const name = document.createElement("h3");
                name.textContent =
                    post.userName || post.user || "Community Member";

                const message = document.createElement("p");
                message.textContent = post.text || post.message || "";

                content.append(name, message);
                card.append(img, content);
                dashboardCommunityFeed.appendChild(card);
            });
        },
        (error) => {
            console.error("Community Feed Error:", error);
            dashboardCommunityFeed.innerHTML =
                "<p>Unable to load community posts.</p>";
        }
    );
}

// =======================================
// LOGOUT
// =======================================

$("logoutBtn")?.addEventListener("click", async () => {
    if (!confirm("Are you sure you want to logout?")) return;

    try {
        await signOut(auth);
        window.location.replace("index.html");
    } catch (error) {
        console.error("Logout Error:", error);
        alert(error.message);
    }
});

// =======================================
// NAVIGATION
// =======================================

$("dashboardBtn")?.addEventListener("click", closeSidebar);
$("eventsBtn")?.addEventListener("click", () => (window.location.href = "events.html"));
$("bookingBtn")?.addEventListener("click", () => (window.location.href = "booking.html"));
$("trackingBtn")?.addEventListener("click", () => (window.location.href = "tracking.html"));
$("assistantBtn")?.addEventListener("click", () => (window.location.href = "assistant.html"));
$("communityBtn")?.addEventListener("click", () => (window.location.href = "community.html"));
$("analyticsBtn")?.addEventListener("click", () => (window.location.href = "analytics.html"));
$("profileBtn")?.addEventListener("click", () => (window.location.href = "profile.html"));
$("settingsBtn")?.addEventListener("click", () => (window.location.href = "settings.html"));

$("exploreEventsBtn")?.addEventListener("click", () => (window.location.href = "events.html"));
$("createEventBtn")?.addEventListener("click", () => (window.location.href = "create-event.html"));
$("viewAllEventsBtn")?.addEventListener("click", () => (window.location.href = "events.html"));
$("viewCommunityBtn")?.addEventListener("click", () => (window.location.href = "community.html"));

$("quickCreateEvent")?.addEventListener("click", () => (window.location.href = "create-event.html"));
$("quickBookings")?.addEventListener("click", () => (window.location.href = "booking.html"));
$("quickCommunity")?.addEventListener("click", () => (window.location.href = "community.html"));
$("quickAnalytics")?.addEventListener("click", () => (window.location.href = "analytics.html"));

$("editProfileBtn")?.addEventListener("click", () => (window.location.href = "profile.html"));
$("profileImage")?.addEventListener("click", () => (window.location.href = "profile.html"));
$("profileCardImage")?.addEventListener("click", () => (window.location.href = "profile.html"));

// =======================================
// GLOBAL THEME TOGGLE
// =======================================

const themeToggle = $("themeToggle");

function updateThemeButtonUI(isDark) {
    const isLight = !isDark;
    const icon = themeToggle?.querySelector("i");
    icon?.classList.toggle("fa-sun", isLight);
    icon?.classList.toggle("fa-moon", !isLight);
    themeToggle?.setAttribute("aria-pressed", String(isLight));
    themeToggle?.setAttribute(
        "aria-label",
        `Switch to ${isLight ? "dark" : "light"} theme`
    );
}

updateThemeButtonUI(
    window.isGlobalDarkTheme ? window.isGlobalDarkTheme() : true
);

window.addEventListener("alanzThemeChanged", (event) => {
    updateThemeButtonUI(Boolean(event.detail?.isDark));
});

themeToggle?.addEventListener("click", async () => {
    const currentlyDark = window.isGlobalDarkTheme
        ? window.isGlobalDarkTheme()
        : !document.body.classList.contains("light-mode");
    const nextDark = !currentlyDark;

    updateThemeButtonUI(nextDark);
    await saveThemePreference(currentUser?.uid, nextDark);
});

setInterval(updateAndDisplayEvents, 15000);

document.getElementById("bookingHistoryBtn")?.addEventListener("click", (e) => {
    const target = e.currentTarget.dataset.href || "booking-history.html";
    window.location.href = target;
});