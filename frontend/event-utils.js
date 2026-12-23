// =======================================
// ALANZ CREATION - SHARED EVENT & FORMAT UTILITIES
// =======================================

export const FALLBACK_EVENT_IMAGE = "assets/images/event-banner.png";
export const FALLBACK_PROFILE_IMAGE = "assets/images/profile.png";

export const CATEGORY_IMAGES = {
    Technology:
        "https://images.unsplash.com/photo-1518770660439-4636190af475?w=1000",
    AI:
        "https://images.unsplash.com/photo-1677442136019-21780ecad995?w=1000",
    Workshop:
        "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=1000",
    Hackathon:
        "https://images.unsplash.com/photo-1504384308090-c894fdcc538d?w=1000",
    Conference:
        "https://images.unsplash.com/photo-1540575467063-178a50c2df87?w=1000",
    Cultural:
        "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=1000",
    Business:
        "https://images.unsplash.com/photo-1556761175-b413da4baf72?w=1000"
};

export function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => {
        const entities = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        };
        return entities[char];
    });
}

export function formatCurrency(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num) || num < 0) return "₹0";
    return "₹" + num.toLocaleString("en-IN");
}

export function parsePrice(price) {
    const value = Number(String(price ?? "").replace(/[^\d.]/g, ""));
    if (!Number.isFinite(value) || value < 0) return 0;
    return value;
}

export function getSafeMapLink(value) {
    if (!value) return "";
    try {
        const url = new URL(String(value).trim());
        if (url.protocol === "https:") {
            return url.href;
        }
        return "";
    } catch {
        return "";
    }
}

export function resolveEventImage(event) {
    if (!event) return FALLBACK_EVENT_IMAGE;
    return (
        event.image ||
        event.imageUrl ||
        event.banner ||
        CATEGORY_IMAGES[event.category] ||
        FALLBACK_EVENT_IMAGE
    );
}

export function parseEventDateTime(event) {
    if (!event) return null;

    const rawDate = event.date || event.eventDate;
    if (!rawDate) return null;

    let result = null;

    if (typeof rawDate.toDate === "function") {
        result = rawDate.toDate();
    } else if (rawDate instanceof Date) {
        result = new Date(rawDate);
    } else if (
        typeof rawDate === "object" &&
        typeof rawDate.seconds === "number"
    ) {
        result = new Date(rawDate.seconds * 1000);
    } else {
        const dateString = String(rawDate).trim();

        let match = dateString.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (match) {
            result = new Date(
                Number(match[1]),
                Number(match[2]) - 1,
                Number(match[3])
            );
        } else {
            match = dateString.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
            if (match) {
                result = new Date(
                    Number(match[3]),
                    Number(match[2]) - 1,
                    Number(match[1])
                );
            } else {
                const parsed = new Date(dateString);
                if (!Number.isNaN(parsed.getTime())) {
                    result = parsed;
                }
            }
        }
    }

    if (!result || Number.isNaN(result.getTime())) {
        return null;
    }

    const time = String(event.time || "").trim();
    const timeMatch = time.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);

    if (timeMatch) {
        let hour = Number(timeMatch[1]);
        const minute = Number(timeMatch[2]);
        const period = timeMatch[3]?.toUpperCase();

        if (period === "PM" && hour < 12) hour += 12;
        if (period === "AM" && hour === 12) hour = 0;

        result.setHours(hour, minute, 0, 0);
    } else if (!time) {
        result.setHours(23, 59, 59, 999);
    }

    return result;
}

export function isEventExpired(event) {
    if (!event) return true;

    const status = String(event.status || "active").trim().toLowerCase();
    const inactiveStatuses = [
        "completed",
        "cancelled",
        "canceled",
        "expired",
        "inactive"
    ];

    if (inactiveStatuses.includes(status)) {
        return true;
    }

    const eventDateTime = parseEventDateTime(event);
    if (!eventDateTime) return false;

    return Date.now() >= eventDateTime.getTime();
}

export function formatEventDate(dateValue) {
    if (!dateValue) return "Date unavailable";
    const parsed = parseEventDateTime({ date: dateValue, time: "" });
    if (!parsed) return String(dateValue);
    return parsed.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

export function isConfirmedBooking(booking) {
    if (!booking) return false;

    const paymentStatus = String(booking.paymentStatus || "").toUpperCase();
    const bookingStatus = String(booking.bookingStatus || "").toUpperCase();
    const status = String(booking.status || "").toUpperCase();

    return (
        paymentStatus === "PAID" ||
        paymentStatus === "DEMO_PAID" ||
        bookingStatus === "CONFIRMED" ||
        bookingStatus === "CONFIRMED_DEMO" ||
        status === "PAID" ||
        status === "CONFIRMED"
    );
}

export function getEventSeatStats(event, bookings = []) {
    const totalSeats = Math.max(
        0,
        Number(event?.totalSeats ?? event?.seats) || 0
    );

    const bookedSeats = bookings
        .filter(
            (booking) =>
                (booking.eventId ?? booking.event_id) === event?.id &&
                isConfirmedBooking(booking)
        )
        .reduce(
            (sum, booking) =>
                sum +
                Math.max(
                    0,
                    Number(booking.tickets ?? booking.seats ?? booking.seatCount) || 0
                ),
            0
        );

    const availableSeats = Math.max(0, totalSeats - bookedSeats);
    const occupancyPercent =
        totalSeats > 0
            ? Math.min(100, Math.round((bookedSeats / totalSeats) * 100))
            : 0;

    return {
        totalSeats,
        bookedSeats,
        availableSeats,
        occupancyPercent
    };
}