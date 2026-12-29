import { auth, db } from "./firebase.js";

import {
    addDoc,
    collection,
    getDocs,
    query,
    where,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";

import {
    FALLBACK_EVENT_IMAGE,
    formatCurrency,
    formatEventDate,
    getEventSeatStats,
    isEventExpired,
    parseEventDateTime,
    resolveEventImage
} from "./event-utils.js";

import { syncUserPreferences } from "./user-preferences.js";

// =======================================
// ELEMENTS
// =======================================

const chatBox = document.getElementById("chatBox");
const aiInput = document.getElementById("aiInput");
const sendBtn = document.getElementById("sendBtn");
const loader = document.getElementById("loader");
const newChatBtn = document.getElementById("newChatBtn");
const quickBar = document.getElementById("quickBar");
const aiStatusBadge = document.getElementById("aiStatusBadge");
const aiStatusText = document.getElementById("aiStatusText");
const chatSubStatus = document.getElementById("chatSubStatus");

const API_BASE = "https://alanz-creation-1.onrender.com";
const API_URL = `${API_BASE}/api/chat`;
const HEALTH_URL = `${API_BASE}/api/health`;

let currentUser = null;
let currentUserPhoto = "";
let currentUserName = "User";
let currentUserLanguage = "English";
let isSending = false;
let chatHistory = [];

// =======================================
// FORMAT AI MESSAGE (CLEAN & NEAT + TABLE TO KEY-VALUE CARDS)
// =======================================

function formatAIMessage(text) {
    const safe = String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/^---+$/gm, "");

    const lines = safe.split("\n");
    let html = "";
    let inList = false;
    let tableHeaders = null;

    const closeList = () => {
        if (inList) {
            html += "</ul>";
            inList = false;
        }
    };

    for (let rawLine of lines) {
        const line = rawLine.trim();

        if (!line) {
            closeList();
            tableHeaders = null;
            continue;
        }

        // Convert Markdown tables (| Col1 | Col2 |) into neat Label: Value cards
        if (line.startsWith("|") && line.endsWith("|")) {
            closeList();
            const cells = line
                .slice(1, -1)
                .split("|")
                .map((c) => c.trim());

            // Skip separator row like |---|---|
            if (cells.every((c) => /^:?-{2,}:?$/.test(c))) {
                continue;
            }

            if (!tableHeaders) {
                tableHeaders = cells;
            } else {
                html += '<div class="ai-kv-card">';
                cells.forEach((val, idx) => {
                    const label = tableHeaders[idx] || `Field ${idx + 1}`;
                    html += `<p class="ai-kv-row"><strong>${label}:</strong> ${val}</p>`;
                });
                html += "</div>";
            }
            continue;
        }

        tableHeaders = null;

        // Apply bold formatting
        const formatted = line.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");

        // Headings (### Heading)
        if (/^#{1,6}\s+/.test(line)) {
            closeList();
            const headingText = formatted.replace(/^#{1,6}\s+/, "");
            html += `<h4 class="ai-heading">${headingText}</h4>`;
        }
        // Bullet points (- item or • item)
        else if (/^[-*•]\s+/.test(line)) {
            if (!inList) {
                html += '<ul class="ai-list">';
                inList = true;
            }
            const itemText = formatted.replace(/^[-*•]\s+/, "");
            html += `<li>${itemText}</li>`;
        }
        // Numbered items (1. item)
        else if (/^\d+\.\s+/.test(line)) {
            closeList();
            html += `<p class="ai-step">${formatted}</p>`;
        }
        // Normal paragraph
        else {
            closeList();
            html += `<p class="ai-para">${formatted}</p>`;
        }
    }

    closeList();
    return html;
}

// =======================================
// BACKEND HEALTH CHECK (GROQ)
// =======================================

async function checkBackendHealth() {
    try {
        const res = await fetch(HEALTH_URL, {
            method: "GET",
            cache: "no-store"
        });
        if (!res.ok) throw new Error("Backend error");
        const data = await res.json();

        if (data.success && data.groqConfigured) {
            aiStatusBadge?.classList.remove("offline");
            if (aiStatusText) aiStatusText.textContent = "ALANZ AI ONLINE";
            if (chatSubStatus) chatSubStatus.textContent = "Ready to help you";
        } else {
            aiStatusBadge?.classList.add("offline");
            if (aiStatusText) aiStatusText.textContent = "ALANZ AI OFFLINE";
            if (chatSubStatus) chatSubStatus.textContent = "AI service is not configured";
        }
    } catch {
        aiStatusBadge?.classList.add("offline");
        if (aiStatusText) aiStatusText.textContent = "ALANZ AI OFFLINE";
        if (chatSubStatus) chatSubStatus.textContent = "Connecting to server...";
    }
}

// =======================================
// USER PROFILE
// =======================================

async function loadUserProfile(user) {
    currentUserName =
        user.displayName || user.email?.split("@")[0] || "User";
    currentUserPhoto = user.photoURL || "";

    const prefs = await syncUserPreferences(user);
    if (prefs) {
        currentUserName = prefs.name || currentUserName;
        currentUserPhoto = prefs.photoURL || currentUserPhoto;
    }
    currentUserLanguage =
        document.documentElement.lang === "ta" ? "Tamil" : "English";
}

// =======================================
// CREATE USER AVATAR
// =======================================

function createUserAvatar() {
    const avatar = document.createElement("div");
    avatar.className = "avatar";

    if (currentUserPhoto) {
        const image = document.createElement("img");
        image.src = currentUserPhoto;
        image.alt = currentUserName + " profile";
        image.onerror = function () {
            avatar.innerHTML = "";
            avatar.textContent = currentUserName.charAt(0).toUpperCase();
        };
        avatar.appendChild(image);
    } else {
        avatar.textContent = currentUserName.charAt(0).toUpperCase();
    }

    return avatar;
}

// =======================================
// WELCOME SCREEN & SAVED HISTORY
// =======================================

function showWelcomeScreen() {
    chatBox.innerHTML = `
        <div class="welcome-message">
            <div class="welcome-robot">
                <i class="fa-solid fa-wand-magic-sparkles"></i>
            </div>

            <h3>How can I help you today?</h3>
            <p>
                Ask me anything about events, bookings
                or event planning, or tap a quick action below.
            </p>
        </div>
    `;
}

async function loadSavedChats(user) {
    try {
        const q = query(
            collection(db, "aiChats"),
            where("userId", "==", user.uid)
        );
        const snap = await getDocs(q);
        const records = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => {
                const tA = a.timestamp?.toMillis?.() || 0;
                const tB = b.timestamp?.toMillis?.() || 0;
                return tA - tB;
            });

        if (records.length === 0) {
            showWelcomeScreen();
            return;
        }

        chatBox.innerHTML = "";
        chatHistory = [];

        records.slice(-15).forEach((item) => {
            if (item.message) {
                addMessage(item.message, "user");
                chatHistory.push({ role: "user", content: item.message });
            }
            if (item.reply) {
                addMessage(item.reply, "ai");
                chatHistory.push({ role: "assistant", content: item.reply });
            }
        });
    } catch (error) {
        console.error("Failed to load chat history:", error);
        showWelcomeScreen();
    }
}

// =======================================
// AUTHENTICATION
// =======================================

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.replace("index.html");
        return;
    }

    currentUser = user;
    await loadUserProfile(user);
    await checkBackendHealth();
    chatHistory = [];
    showWelcomeScreen();

    isSending = false;
    if (aiInput) aiInput.value = "";
    if (sendBtn) sendBtn.disabled = false;
    if (loader) loader.style.display = "none";
});

// =======================================
// ADD CHAT MESSAGE
// =======================================

function addMessage(message, type) {
    const welcome = chatBox.querySelector(".welcome-message");
    if (welcome) welcome.remove();

    const wrapper = document.createElement("div");
    wrapper.className = type === "user" ? "user-message" : "ai-message";

    let avatar;
    if (type === "user") {
        avatar = createUserAvatar();
    } else {
        avatar = document.createElement("div");
        avatar.className = "avatar";
        avatar.textContent = "🤖";
    }

    const bubble = document.createElement("div");
    bubble.className = "message";
    if (type === "ai") {
        bubble.innerHTML = formatAIMessage(message);
    } else {
        bubble.textContent = String(message);
    }

    wrapper.append(avatar, bubble);
    chatBox.appendChild(wrapper);
    chatBox.scrollTop = chatBox.scrollHeight;
}

// =======================================
// EVENT CARDS
// =======================================

function addEventCards(events, detailed = false) {
    const welcome = chatBox.querySelector(".welcome-message");
    if (welcome) welcome.remove();

    const wrapper = document.createElement("div");
    wrapper.className = "ai-message";

    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.textContent = "🤖";

    const content = document.createElement("div");
    content.className = "event-card-container";

    const heading = document.createElement("h3");
    heading.className = "event-response-heading";
    heading.textContent = detailed ? "Event Details" : "Upcoming Events";
    content.appendChild(heading);

    if (!events.length) {
        const empty = document.createElement("p");
        empty.className = "no-events";
        empty.textContent = "Currently, no upcoming events are available.";
        content.appendChild(empty);
    }

    events.forEach((event) => {
        const card = document.createElement("div");
        card.className = "ai-event-card";

        const image = document.createElement("img");
        image.className = "ai-event-image";
        image.alt = event.title;
        image.src = resolveEventImage(event);
        image.onerror = function () {
            this.onerror = null;
            this.src = FALLBACK_EVENT_IMAGE;
        };

        const details = document.createElement("div");
        details.className = "ai-event-details";

        const category = document.createElement("span");
        category.className = "ai-event-category";
        category.textContent = event.category || "Event";

        const title = document.createElement("h3");
        title.textContent = event.title;

        const date = document.createElement("p");
        date.innerHTML = '<i class="fa-regular fa-calendar"></i> ';
        date.append(document.createTextNode(event.formattedDate || "N/A"));

        const time = document.createElement("p");
        time.innerHTML = '<i class="fa-regular fa-clock"></i> ';
        time.append(document.createTextNode(event.time || "N/A"));

        const venue = document.createElement("p");
        venue.innerHTML = '<i class="fa-solid fa-location-dot"></i> ';
        venue.append(document.createTextNode(event.venue || "N/A"));

        const price = document.createElement("div");
        price.className = "ai-event-price";
        price.textContent =
            Number(event.price) === 0 ? "FREE" : formatCurrency(event.price);

        const seats = document.createElement("p");
        seats.className = "ai-event-seats";
        seats.textContent =
            event.availableSeats > 0
                ? `Available Seats: ${event.availableSeats} / ${event.totalSeats}`
                : "Sold Out";

        details.append(category, title, date, time, venue, price, seats);

        if (detailed) {
            const parking = document.createElement("p");
            parking.innerHTML = '<i class="fa-solid fa-square-parking"></i> ';
            parking.append(
                document.createTextNode("Parking: " + (event.parking || "Not specified"))
            );

            const organizer = document.createElement("p");
            organizer.innerHTML = '<i class="fa-solid fa-user-tie"></i> ';
            organizer.append(
                document.createTextNode("Organizer: " + (event.organizer || "Alanz Creation"))
            );

            details.append(parking, organizer);

            if (event.description) {
                const desc = document.createElement("p");
                desc.className = "ai-event-description";
                desc.textContent = event.description;
                details.appendChild(desc);
            }
        }

        const bookButton = document.createElement("button");
        bookButton.className = "ai-book-btn";
        bookButton.type = "button";

        if (event.availableSeats <= 0) {
            bookButton.textContent = "Sold Out";
            bookButton.disabled = true;
        } else {
            bookButton.innerHTML =
                'Book Now <i class="fa-solid fa-arrow-right"></i>';
            bookButton.addEventListener("click", () => {
                window.location.href =
                    "booking.html?eventId=" + encodeURIComponent(event.id);
            });
        }

        details.appendChild(bookButton);
        card.append(image, details);
        content.appendChild(card);
    });

    wrapper.append(avatar, content);
    chatBox.appendChild(wrapper);
    chatBox.scrollTop = chatBox.scrollHeight;
}

// =======================================
// GET FIREBASE EVENTS & BOOKINGS
// =======================================

async function getEventsAndBookings() {
    try {
        const [eventSnapshot, allBookingSnapshot, myBookingSnapshot] =
            await Promise.all([
                getDocs(collection(db, "events")),
                getDocs(collection(db, "bookings")),
                getDocs(
                    query(
                        collection(db, "bookings"),
                        where("createdBy", "==", currentUser.uid)
                    )
                )
            ]);

        const allBookingsList = allBookingSnapshot.docs.map((d) => ({
            id: d.id,
            ...d.data()
        }));

        const events = eventSnapshot.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter(
                (event) =>
                    String(event.status || "active").toLowerCase() === "active" &&
                    !isEventExpired(event)
            )
            .sort((a, b) => {
                const dA = parseEventDateTime(a)?.getTime() ?? Number.MAX_SAFE_INTEGER;
                const dB = parseEventDateTime(b)?.getTime() ?? Number.MAX_SAFE_INTEGER;
                return dA - dB;
            })
            .map((event) => {
                const stats = getEventSeatStats(event, allBookingsList);
                return {
                    id: event.id,
                    title: event.title || event.name || "Untitled Event",
                    category: event.category || "",
                    date: event.date || "",
                    formattedDate: formatEventDate(event.date),
                    time: event.time || "",
                    venue: event.venue || event.location || "",
                    price: event.price ?? 0,
                    seats: stats.availableSeats,
                    availableSeats: stats.availableSeats,
                    totalSeats: stats.totalSeats,
                    bookedSeats: stats.bookedSeats,
                    parking: event.parking || "Not specified",
                    organizer: event.organizer || "Alanz Creation",
                    image: resolveEventImage(event),
                    status: event.status || "active",
                    description: event.description || ""
                };
            });

        const bookings = myBookingSnapshot.docs.map((d) => {
            const data = d.data();
            return {
                bookingId: data.bookingId || d.id,
                event: data.event || "",
                eventDate: data.eventDate || "",
                eventTime: data.eventTime || "",
                eventVenue: data.eventVenue || "",
                tickets: data.tickets ?? 1,
                pricePerTicket: data.pricePerTicket ?? 0,
                totalPrice: data.totalPrice ?? 0,
                paymentMethod: data.paymentMethod || "",
                paymentStatus: data.paymentStatus || "",
                bookingStatus: data.bookingStatus || ""
            };
        });

        return { events, bookings };
    } catch (error) {
        console.error("Firebase Data Error:", error);
        throw new Error("Unable to load events and bookings from Firebase.");
    }
}

// =======================================
// QUICK-ACTION INTENT MATCHING
// =======================================

function matchCardIntent(message) {
    const text = message.toLowerCase().trim();

    if (
        text === "show event details" ||
        text === "event details" ||
        text === "show all event details"
    ) {
        return { mode: "cards", detailed: true };
    }

    const upcomingPhrases = [
        "show upcoming events",
        "upcoming events",
        "show events",
        "available events",
        "future events",
        "event list",
        "enna events",
        "events iruka",
        "events sollu"
    ];

    if (upcomingPhrases.some((p) => text === p || text.includes(p))) {
        return { mode: "cards", detailed: false };
    }

    return { mode: "ai", detailed: false };
}

// =======================================
// TYPING & LOADING INDICATOR
// =======================================

function showTyping() {
    if (loader) loader.style.display = "flex";

    const typing = document.createElement("div");
    typing.id = "typing";
    typing.className = "ai-message";

    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.textContent = "🤖";

    const dots = document.createElement("div");
    dots.className = "typing";
    for (let i = 0; i < 3; i++) {
        dots.appendChild(document.createElement("span"));
    }

    typing.append(avatar, dots);
    chatBox.appendChild(typing);
    chatBox.scrollTop = chatBox.scrollHeight;
}

function removeTyping() {
    if (loader) loader.style.display = "none";
    document.getElementById("typing")?.remove();
}

// =======================================
// AI BACKEND CALL (WITH COLD-START RETRY)
// =======================================

async function fetchChatWithRetry(payload) {
    try {
        await fetch(HEALTH_URL, { method: "GET", cache: "no-store" });
    } catch (_) {
        // Ignore warm-up failure; retry loop handles it
    }

    const maxAttempts = 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 70000);

        try {
            const response = await fetch(API_URL, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
                signal: controller.signal
            });

            if (
                (response.status === 502 ||
                    response.status === 503 ||
                    response.status === 504) &&
                attempt < maxAttempts
            ) {
                await new Promise((resolve) => setTimeout(resolve, 3000));
                continue;
            }

            return response;
        } catch (err) {
            if (attempt < maxAttempts) {
                await new Promise((resolve) => setTimeout(resolve, 3000));
                continue;
            }
            if (err?.name === "AbortError") {
                throw new Error(
                    `Alanz AI backend at ${API_BASE} is waking up or timed out. Please retry in a few seconds.`
                );
            }
            throw new Error(
                `Cannot connect to Alanz AI backend at ${API_BASE}. Make sure Flask (backend/app.py) is running.`
            );
        } finally {
            clearTimeout(timer);
        }
    }
}

async function generateAIReply(message) {
    const { events, bookings } = await getEventsAndBookings();
    const intent = matchCardIntent(message);

    if (intent.mode === "cards") {
        return {
            type: "events",
            detailed: intent.detailed,
            events
        };
    }

    const response = await fetchChatWithRetry({
        message,
        history: chatHistory.slice(-10),
        events,
        bookings,
        language: currentUserLanguage
    });

    let data = {};
    try {
        data = await response.json();
    } catch {
        throw new Error(
            response.status === 502
                ? "Alanz AI backend returned 502 Bad Gateway while restarting. Please retry."
                : "Invalid response received from AI backend."
        );
    }

    if (!response.ok || !data.success) {
        throw new Error(data.error || `AI service error (HTTP ${response.status}).`);
    }

    if (!data.reply) {
        throw new Error("AI reply was empty.");
    }

    return {
        type: "text",
        reply: data.reply
    };
}

// =======================================
// PROCESS MESSAGE
// =======================================

async function processAIMessage(message) {
    if (isSending) return;

    isSending = true;
    if (sendBtn) sendBtn.disabled = true;
    if (aiInput) aiInput.disabled = true;

    showTyping();

    try {
        const result = await generateAIReply(message);
        removeTyping();

        if (result.type === "events") {
            addEventCards(result.events, result.detailed);

            const reply = result.events.length
                ? `Displayed ${result.events.length} upcoming event(s).`
                : "Currently, no upcoming events are available.";

            chatHistory.push({ role: "assistant", content: reply });
            await saveChat(message, reply);
        } else {
            addMessage(result.reply, "ai");
            chatHistory.push({ role: "assistant", content: result.reply });
            await saveChat(message, result.reply);
        }
    } catch (error) {
        console.error("Alanz AI Error:", error);
        removeTyping();
        addMessage("Alanz AI Error: " + error.message, "ai");
    } finally {
        isSending = false;
        if (sendBtn) sendBtn.disabled = false;
        if (aiInput) {
            aiInput.disabled = false;
            aiInput.focus();
        }
    }
}

// =======================================
// SAVE CHAT TO FIREBASE
// =======================================

async function saveChat(message, reply) {
    try {
        await addDoc(collection(db, "aiChats"), {
            userId: currentUser.uid,
            message,
            reply,
            timestamp: serverTimestamp()
        });
    } catch (error) {
        console.error("Save Chat Error:", error);
    }
}

// =======================================
// SEND MESSAGE & CONTROLS
// =======================================

async function sendMessage(text = aiInput.value) {
    const message = String(text).trim();
    if (!message || isSending || !currentUser) return;

    addMessage(message, "user");
    if (aiInput && text === aiInput.value) {
        aiInput.value = "";
    }

    chatHistory.push({ role: "user", content: message });
    await processAIMessage(message);
}

quickBar?.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
        sendMessage(btn.dataset.prompt || btn.innerText);
    });
});

newChatBtn?.addEventListener("click", () => {
    if (isSending) return;
    chatHistory = [];
    showWelcomeScreen();
});

sendBtn?.addEventListener("click", () => sendMessage());

aiInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
        event.preventDefault();
        sendMessage();
    }
});