import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";

import {
    collection,
    getDocs
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

import {
    FALLBACK_PROFILE_IMAGE,
    escapeHTML,
    getSafeMapLink,
    isConfirmedBooking,
    isEventExpired
} from "./event-utils.js";

import { syncUserPreferences } from "./user-preferences.js";

// =======================================
// HTML ELEMENTS
// =======================================

const $ = (id) => document.getElementById(id);

const loader = $("loader");
const eventSelect = $("eventSelect");
const bookingMessage = $("bookingMessage");
const activityList = $("activityList");
const headerProfileImg = $("headerProfileImg");
const notificationBtn = $("notificationBtn");

let bookedEvents = [];
let selectedEvent = null;

let map = null;
let userMarker = null;
let eventMarker = null;
let routeLine = null;

let userLocation = null;
let watchId = null;
let lastActivityTime = 0;
let routeRequestRunning = false;
let expiryInterval = null;

// =======================================
// MAP INITIALIZATION
// =======================================

function initializeMap() {
    if (map) return;

    map = L.map("map").setView([11.0168, 76.9558], 6);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap contributors"
    }).addTo(map);
}

// =======================================
// LIVE ACTIVITY
// =======================================

function addActivity(message) {
    if (!activityList) return;

    const empty = activityList.querySelector(".empty-activity");
    if (empty) empty.remove();

    const item = document.createElement("div");
    item.className = "timeline-item";

    const time = document.createElement("span");
    time.textContent = new Date().toLocaleTimeString();

    const description = document.createElement("p");
    description.textContent = message;

    item.append(time, description);
    activityList.prepend(item);

    while (activityList.children.length > 30) {
        activityList.removeChild(activityList.lastElementChild);
    }
}

// =======================================
// BASIC HELPERS
// =======================================

function setText(id, value) {
    const element = $(id);
    if (element) element.textContent = value ?? "--";
}

function getEventName(event) {
    return event.title || event.name || "Untitled Event";
}

function getVenueText(event) {
    return event.venue || event.location || event.address || "";
}

// =======================================
// EVENT COORDINATES
// =======================================

function getEventCoordinates(event) {
    const lat = Number(event.latitude ?? event.lat);
    const lng = Number(event.longitude ?? event.lng);

    if (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        Math.abs(lat) <= 90 &&
        Math.abs(lng) <= 180
    ) {
        return [lat, lng];
    }

    const link = event.mapLink || event.locationLink || "";

    const match = String(link).match(
        /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/
    );
    if (match) {
        return [Number(match[1]), Number(match[2])];
    }

    const queryMatch = String(link).match(
        /[?&](?:q|query|destination)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/
    );
    if (queryMatch) {
        return [Number(queryMatch[1]), Number(queryMatch[2])];
    }

    return null;
}

// =======================================
// LOAD USER BOOKINGS
// =======================================

async function loadBookedEvents(user) {
    eventSelect.innerHTML = "";

    const loadingOption = document.createElement("option");
    loadingOption.textContent = "Loading your bookings...";
    eventSelect.appendChild(loadingOption);

    try {
        const [bookingSnapshot, eventSnapshot] = await Promise.all([
            getDocs(collection(db, "bookings")),
            getDocs(collection(db, "events"))
        ]);

        const eventMap = new Map();
        eventSnapshot.forEach((document) => {
            eventMap.set(document.id, {
                id: document.id,
                ...document.data()
            });
        });

        const userBookings = [];
        bookingSnapshot.forEach((document) => {
            const booking = document.data();
            if (
                booking.createdBy === user.uid &&
                isConfirmedBooking(booking)
            ) {
                userBookings.push({
                    id: document.id,
                    ...booking
                });
            }
        });

        const uniqueEvents = new Map();
        userBookings.forEach((booking) => {
            const eventId = booking.eventId;
            if (!eventId || uniqueEvents.has(eventId)) return;

            const event = eventMap.get(eventId);
            if (
                event &&
                String(event.status || "active").toLowerCase() === "active" &&
                !isEventExpired(event)
            ) {
                uniqueEvents.set(eventId, {
                    ...event,
                    id: eventId
                });
            }
        });

        bookedEvents = [...uniqueEvents.values()];
        eventSelect.innerHTML = "";

        if (bookedEvents.length === 0) {
            eventSelect.disabled = true;

            const option = document.createElement("option");
            option.value = "";
            option.textContent = "No upcoming booked events";
            eventSelect.appendChild(option);

            bookingMessage.hidden = false;

            setText("trackingStatus", "NO EVENT");
            setText("previewStatus", "NO EVENT");
            setText("previewText", "No upcoming booked events.");

            addActivity("No upcoming confirmed event bookings found.");
            clearSelectedEvent();
            return;
        }

        bookingMessage.hidden = true;
        eventSelect.disabled = false;

        bookedEvents.forEach((event) => {
            const option = document.createElement("option");
            option.value = event.id;
            option.textContent = getEventName(event);
            eventSelect.appendChild(option);
        });

        addActivity(`${bookedEvents.length} upcoming booked event(s) loaded.`);
        await selectEvent(bookedEvents[0].id);
    } catch (error) {
        console.error("Booking load error:", error);
        eventSelect.innerHTML = "<option>Unable to load bookings</option>";
        setText("trackingStatus", "LOAD ERROR");
        addActivity("Unable to load bookings. Please check your connection.");
    }
}

// =======================================
// CLEAR SELECTED EVENT
// =======================================

function clearSelectedEvent() {
    selectedEvent = null;

    if (eventMarker && map) {
        map.removeLayer(eventMarker);
        eventMarker = null;
    }

    if (routeLine && map) {
        map.removeLayer(routeLine);
        routeLine = null;
    }

    setText("selectedEvent", "No Event");
    setText("venue", "--");
    setText("eventDate", "--");
    setText("organizer", "--");
    setText("phone", "--");
    setText("parkingStatus", "Not provided");
    setText("distance", "--");
    setText("eta", "--");
    setText("trackingStatus", "NO EVENT");
    setText("previewStatus", "NO EVENT");
    setText("previewText", "No upcoming booked event.");
}

// =======================================
// SELECT EVENT
// =======================================

async function selectEvent(eventId) {
    const event = bookedEvents.find((item) => item.id === eventId);

    if (!event || isEventExpired(event)) {
        await refreshExpiredEvents();
        return;
    }

    selectedEvent = event;

    setText("selectedEvent", getEventName(event));
    setText("venue", getVenueText(event) || "Venue not provided");
    setText("eventDate", event.date || "--");
    setText("organizer", event.organizer || "Alanz Creation");
    setText("phone", event.phone || event.organizerPhone || "--");
    setText("parkingStatus", event.parking || "Not provided");
    setText("distance", "--");
    setText("eta", "--");

    addActivity(`Selected booked event: ${getEventName(event)}.`);

    await showEventLocation(event);

    if (userLocation && selectedEvent === event) {
        await drawRoute();
    }
}

eventSelect.addEventListener("change", () => {
    selectEvent(eventSelect.value);
});

// =======================================
// REFRESH EXPIRED EVENTS
// =======================================

async function refreshExpiredEvents() {
    const previousEventId = selectedEvent?.id;

    const stillValidEvents = bookedEvents.filter(
        (event) =>
            String(event.status || "active").toLowerCase() === "active" &&
            !isEventExpired(event)
    );

    const expiredCount = bookedEvents.length - stillValidEvents.length;
    bookedEvents = stillValidEvents;
    eventSelect.innerHTML = "";

    if (bookedEvents.length === 0) {
        eventSelect.disabled = true;

        const option = document.createElement("option");
        option.value = "";
        option.textContent = "No upcoming booked events";
        eventSelect.appendChild(option);

        bookingMessage.hidden = false;
        clearSelectedEvent();

        if (expiredCount > 0) {
            addActivity("Expired event removed from live tracking.");
        }
        return;
    }

    eventSelect.disabled = false;
    bookingMessage.hidden = true;

    bookedEvents.forEach((event) => {
        const option = document.createElement("option");
        option.value = event.id;
        option.textContent = getEventName(event);
        eventSelect.appendChild(option);
    });

    if (expiredCount > 0) {
        addActivity(`${expiredCount} expired event(s) removed from tracking.`);
    }

    const selectedStillValid = bookedEvents.some(
        (event) => event.id === previousEventId
    );
    const nextEvent = selectedStillValid
        ? previousEventId
        : bookedEvents[0].id;

    eventSelect.value = nextEvent;

    if (!selectedStillValid || !selectedEvent) {
        await selectEvent(nextEvent);
    }
}

// =======================================
// FIND EVENT VENUE COORDINATES
// =======================================

async function getVenueCoordinates(event) {
    const directCoordinates = getEventCoordinates(event);
    if (directCoordinates) return directCoordinates;

    const address = getVenueText(event);
    if (!address) {
        addActivity("This event does not have a venue address.");
        return null;
    }

    try {
        const response = await fetch(
            `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(address)}`
        );

        if (!response.ok) throw new Error("Geocoding failed");

        const results = await response.json();
        if (!results.length) {
            addActivity("Could not find the event venue on the map.");
            return null;
        }

        return [Number(results[0].lat), Number(results[0].lon)];
    } catch (error) {
        console.error("Venue location error:", error);
        addActivity("Unable to find venue coordinates. Check the venue address.");
        return null;
    }
}

// =======================================
// SHOW EVENT LOCATION
// =======================================

async function showEventLocation(event) {
    const coordinates = await getVenueCoordinates(event);
    if (selectedEvent !== event) return;

    if (!coordinates) {
        setText("trackingStatus", "VENUE NOT FOUND");
        setText("previewStatus", "VENUE NOT FOUND");
        setText("previewText", "Please check the event venue address.");
        return;
    }

    if (isEventExpired(event)) {
        await refreshExpiredEvents();
        return;
    }

    event._trackingCoordinates = coordinates;

    if (eventMarker) map.removeLayer(eventMarker);

    eventMarker = L.marker(coordinates)
        .addTo(map)
        .bindPopup(`🎉 ${escapeHTML(getEventName(event))} - Event Venue`);

    map.setView(coordinates, 14);

    setText("trackingStatus", userLocation ? "LIVE" : "VENUE FOUND");
    setText("previewStatus", "VENUE FOUND");
    setText("previewText", "Event location displayed on map.");

    addActivity(`Event venue location displayed for ${getEventName(event)}.`);
    setTimeout(() => map.invalidateSize(), 200);
}

// =======================================
// USER GPS TRACKING
// =======================================

function startLocationTracking() {
    if (!navigator.geolocation) {
        setText("trackingStatus", "GPS UNSUPPORTED");
        addActivity("This browser does not support GPS location.");
        return;
    }

    if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
    }

    watchId = navigator.geolocation.watchPosition(
        async (position) => {
            const lat = position.coords.latitude;
            const lng = position.coords.longitude;

            userLocation = {
                lat,
                lng,
                accuracy: position.coords.accuracy,
                speed: position.coords.speed
            };

            if (!userMarker) {
                userMarker = L.marker([lat, lng])
                    .addTo(map)
                    .bindPopup("📍 Your Current Location");
            } else {
                userMarker.setLatLng([lat, lng]);
            }

            const speed = position.coords.speed;
            setText(
                "speed",
                speed !== null && speed >= 0
                    ? (speed * 3.6).toFixed(1) + " km/h"
                    : "0 km/h"
            );

            setText("trackingStatus", "LIVE");
            setText("previewStatus", "GPS ACTIVE");
            setText("previewText", "Your location is updating.");

            const now = Date.now();
            if (now - lastActivityTime > 15000) {
                addActivity(
                    `Your GPS location updated. Accuracy: ${Math.round(position.coords.accuracy)} metres.`
                );
                lastActivityTime = now;
            }

            if (selectedEvent && !isEventExpired(selectedEvent)) {
                await drawRoute();
            } else if (selectedEvent) {
                await refreshExpiredEvents();
            }
        },
        (error) => {
            console.error("GPS error:", error);
            setText("trackingStatus", "GPS UNAVAILABLE");
            setText("previewStatus", "GPS UNAVAILABLE");

            let message = "GPS location access failed.";
            if (error.code === 1) {
                message = "Location permission denied. Allow location access in your browser.";
            } else if (error.code === 2) {
                message = "Your current location is unavailable.";
            } else if (error.code === 3) {
                message = "GPS location request timed out.";
            }
            addActivity(message);
        },
        {
            enableHighAccuracy: true,
            maximumAge: 5000,
            timeout: 15000
        }
    );

    addActivity("Live GPS tracking started.");
}

// =======================================
// ROAD ROUTE + DISTANCE + ETA
// =======================================

async function drawRoute() {
    if (
        !userLocation ||
        !selectedEvent ||
        !selectedEvent._trackingCoordinates ||
        routeRequestRunning ||
        isEventExpired(selectedEvent)
    ) {
        return;
    }

    routeRequestRunning = true;

    try {
        const eventAtRequest = selectedEvent;
        const [destinationLat, destinationLng] =
            eventAtRequest._trackingCoordinates;

        const url =
            `https://router.project-osrm.org/route/v1/driving/` +
            `${userLocation.lng},${userLocation.lat};` +
            `${destinationLng},${destinationLat}?overview=full&geometries=geojson`;

        const response = await fetch(url);
        if (!response.ok) throw new Error("Route service unavailable");

        const data = await response.json();
        if (!data.routes || !data.routes.length) {
            throw new Error("No road route found");
        }

        if (
            selectedEvent !== eventAtRequest ||
            isEventExpired(eventAtRequest)
        ) {
            return;
        }

        const route = data.routes[0];
        const distanceKm = route.distance / 1000;
        const durationMinutes = Math.ceil(route.duration / 60);

        setText("distance", distanceKm.toFixed(2) + " km");
        setText(
            "eta",
            durationMinutes < 60
                ? durationMinutes + " mins"
                : Math.floor(durationMinutes / 60) +
                      " hr " +
                      (durationMinutes % 60) +
                      " mins"
        );

        const routeCoordinates = route.geometry.coordinates.map((point) => [
            point[1],
            point[0]
        ]);

        if (routeLine) map.removeLayer(routeLine);

        routeLine = L.polyline(routeCoordinates, {
            color: "#00c9ef",
            weight: 5,
            opacity: 0.85
        }).addTo(map);

        const bounds = L.latLngBounds(routeCoordinates);
        map.fitBounds(bounds, { padding: [35, 35] });

        setText("trackingStatus", "LIVE");
        setText("previewText", "Your route to the event is ready.");

        addActivity(
            `Road route updated. Distance: ${distanceKm.toFixed(2)} km. Estimated travel time: ${durationMinutes} minutes.`
        );
    } catch (error) {
        console.error("Route error:", error);
        if (!selectedEvent || isEventExpired(selectedEvent)) return;

        const [destinationLat, destinationLng] =
            selectedEvent._trackingCoordinates;

        const straightDistance = calculateDistance(
            userLocation.lat,
            userLocation.lng,
            destinationLat,
            destinationLng
        );

        setText("distance", straightDistance.toFixed(2) + " km");
        setText("eta", "Route unavailable");
        addActivity(
            "Road route could not be loaded. Showing straight-line distance instead."
        );
    } finally {
        routeRequestRunning = false;
    }
}

function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos((lat1 * Math.PI) / 180) *
            Math.cos((lat2 * Math.PI) / 180) *
            Math.sin(dLon / 2) ** 2;

    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// =======================================
// BUTTON HANDLERS
// =======================================

$("currentLocationBtn").addEventListener("click", () => {
    if (!userLocation) {
        addActivity("Your GPS location is not available yet.");
        startLocationTracking();
        return;
    }

    map.setView([userLocation.lat, userLocation.lng], 16);
    userMarker?.openPopup();
    addActivity("You viewed your current location on the map.");
});

function openNavigation() {
    if (!selectedEvent || isEventExpired(selectedEvent)) {
        addActivity("Select an upcoming booked event first.");
        return;
    }

    if (selectedEvent._trackingCoordinates) {
        const [destinationLat, destinationLng] =
            selectedEvent._trackingCoordinates;

        const url = userLocation
            ? `https://www.google.com/maps/dir/?api=1&origin=${userLocation.lat},${userLocation.lng}&destination=${destinationLat},${destinationLng}&travelmode=driving`
            : `https://www.google.com/maps/dir/?api=1&destination=${destinationLat},${destinationLng}&travelmode=driving`;

        window.open(url, "_blank", "noopener,noreferrer");
        addActivity("Google Maps navigation opened for your selected event.");
        return;
    }

    const fallbackLink = getSafeMapLink(
        selectedEvent.mapLink || selectedEvent.googleMapsLink || ""
    );
    if (fallbackLink) {
        window.open(fallbackLink, "_blank", "noopener,noreferrer");
        addActivity("Opened event Google Maps link.");
        return;
    }

    const venueQuery = getVenueText(selectedEvent);
    if (venueQuery) {
        const searchUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venueQuery)}`;
        window.open(searchUrl, "_blank", "noopener,noreferrer");
        addActivity("Opened Google Maps search for event venue.");
        return;
    }

    addActivity("No venue location available for Google Maps navigation.");
}

$("openMapBtn").addEventListener("click", openNavigation);
$("navigateBtn").addEventListener("click", openNavigation);

$("refreshBtn").addEventListener("click", async () => {
    addActivity("Tracking information refresh requested.");
    await refreshExpiredEvents();

    if (selectedEvent) {
        await showEventLocation(selectedEvent);
    }

    if (userLocation && selectedEvent) {
        await drawRoute();
    } else if (!userLocation && bookedEvents.length > 0) {
        startLocationTracking();
    }
});

$("bookNowBtn").addEventListener("click", () => {
    window.location.href = "events.html";
});

headerProfileImg?.addEventListener("click", () => {
    window.location.href = "profile.html";
});

notificationBtn?.addEventListener("click", () => {
    if (bookedEvents.length > 0) {
        addActivity(
            `You have ${bookedEvents.length} upcoming booked event(s) ready for tracking.`
        );
    } else {
        addActivity("No upcoming booked events right now.");
    }
});

// =======================================
// SIDEBAR NAVIGATION
// =======================================

$("dashboardBtn")?.addEventListener("click", () => (window.location.href = "dashboard.html"));
$("eventsBtn")?.addEventListener("click", () => (window.location.href = "events.html"));
$("bookingBtn")?.addEventListener("click", () => (window.location.href = "booking.html"));
$("assistantBtn")?.addEventListener("click", () => (window.location.href = "assistant.html"));
$("communityBtn")?.addEventListener("click", () => (window.location.href = "community.html"));
$("analyticsBtn")?.addEventListener("click", () => (window.location.href = "analytics.html"));
$("profileBtn")?.addEventListener("click", () => (window.location.href = "profile.html"));
$("settingsBtn")?.addEventListener("click", () => (window.location.href = "settings.html"));

// =======================================
// LOGOUT
// =======================================

$("logoutBtn")?.addEventListener("click", async () => {
    try {
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        if (expiryInterval !== null) clearInterval(expiryInterval);
        await signOut(auth);
        window.location.replace("index.html");
    } catch (error) {
        console.error("Logout error:", error);
        alert("Unable to logout. Please try again.");
    }
});

// =======================================
// AUTHENTICATION
// =======================================

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.replace("index.html");
        return;
    }

    try {
        const prefs = await syncUserPreferences(user);
        if (headerProfileImg) {
            headerProfileImg.src =
                prefs?.photoURL || user.photoURL || FALLBACK_PROFILE_IMAGE;
            headerProfileImg.onerror = () => {
                headerProfileImg.onerror = null;
                headerProfileImg.src = FALLBACK_PROFILE_IMAGE;
            };
        }

        initializeMap();
        await loadBookedEvents(user);

        if (bookedEvents.length > 0) {
            startLocationTracking();
        }

        if (expiryInterval !== null) clearInterval(expiryInterval);
        expiryInterval = setInterval(refreshExpiredEvents, 30000);
    } catch (error) {
        console.error("Tracking initialization error:", error);
        addActivity("Unable to initialize tracking.");
    } finally {
        if (loader) loader.style.display = "none";
        setTimeout(() => map?.invalidateSize(), 300);
    }
});
