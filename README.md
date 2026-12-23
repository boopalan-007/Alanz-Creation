# Alanz Creation — Event Management Web Application

Alanz Creation is a full-stack Event Management Web Application built with **HTML, CSS, JavaScript**, **Firebase (Auth, Firestore, Storage)**, **Cashfree Payment Gateway (Easy Split 90/10)**, and a **Python Flask** backend powered by **Groq AI**.

---

## Project Structure

```text
project/
├── backend/
│   ├── app.py               # Flask API (Groq AI chat + Cashfree Easy Split order/verify)
│   ├── requirements.txt     # Python dependencies (Flask, flask-cors, gunicorn, requests, python-dotenv)
│   └── .env.example         # Environment variable template
├── frontend/
│   ├── index.html           # Login / Signup / Google Auth / Forgot Password
│   ├── dashboard.html       # Main dashboard, live stats, seat monitor, notifications, theme toggle
│   ├── events.html          # Event discovery, search, category filters, attended events, details modal
│   ├── create-event.html    # Event creation with category preview, parking & Cashfree Vendor ID
│   ├── booking.html         # Ticket booking, duplicate-booking protection, booking history & QR modal
│   ├── payment.html         # Cashfree v3 modal checkout + automated verification + QR receipt download
│   ├── tracking.html        # Live GPS tracking & Leaflet/OSRM route map for booked events
│   ├── assistant.html       # Alanz AI Assistant connected to Flask + Groq + Firestore chat history
│   ├── community.html       # Community feed backed by Firestore
│   ├── analytics.html       # Real-time event, booking, seat, and revenue analytics
│   ├── profile.html         # Profile setup/editing & Cloudinary/Firebase Storage photo upload
│   ├── settings.html        # Global Dark/Light mode, notifications, and language preferences
│   ├── firebase.js          # Firebase app, Auth, Firestore, Storage, Google provider
│   ├── theme.js             # Global Dark/Light theme controller (localStorage + instant apply)
│   ├── user-preferences.js  # Firestore <-> localStorage sync for theme, notifications, language
│   ├── event-utils.js       # Shared event expiry, formatting, seat availability, and map link helpers
│   ├── qr-utils.js          # Offline pure-JS ISO 18004 QR code SVG/DataURL generator
│   ├── profile-guard.js     # Route guard enforcing authentication & completed profile
│   └── assets/images/       # Local fallback images (hero.png, event-banner.png, profile.png)
└── README.md
```

---

## Features

1. **Authentication & Profile Management**
   - Email/password signup & login, Google Sign-In, password reset, logout, and `profile-guard.js` route protection.
   - Profile completion workflow with Cloudinary upload and Firebase Storage fallback.

2. **Dashboard & Event Management**
   - Real-time Firestore stats (Total Events, Total Bookings, Community Members, Personal Activity Score).
   - Upcoming & attended event filtering, category filters, live search, expired event filtering, and Seat Availability Monitor.
   - Event creation with date/time validation, parking availability, Google Maps link validation, and optional Cashfree Vendor ID.

3. **Booking, Cashfree Easy Split & QR Tickets**
   - Prevents duplicate bookings per user per event and enforces live seat availability.
   - Cashfree Sandbox/Production order creation (`/api/cashfree/create-order`) with automatic 90% organizer payout split (`order_splits`) and 10% platform commission.
   - Automatic order verification (`/api/cashfree/verify-order/<order_id>`) and offline pure-JS QR ticket & printable HTML receipt generation.

4. **Alanz AI Assistant**
   - Connects to Flask (`/api/chat` & `/api/health`) using Groq AI with live Firestore event & booking context, quick-action buttons, user profile avatar, and Firestore chat persistence (`aiChats`).

5. **Global Theme & Preferences**
   - Unified Dark/Light theme across all 12 pages (`theme.js` + `user-preferences.js`), persisted in both `localStorage` and Firestore.

---

## Environment Variables (`backend/.env`)

Copy `backend/.env.example` to `backend/.env` and fill in your credentials:

| Variable | Description | Default |
|---|---|---|
| `GROQ_API_KEY` | Groq API key for Alanz AI `/api/chat` | *(required for AI)* |
| `GROQ_MODEL` | Optional Groq model ID (auto-detected if empty) | `""` |
| `CASHFREE_ENV` | `sandbox` or `production` | `sandbox` |
| `CASHFREE_APP_ID` | Cashfree Payment Gateway App ID | *(required for paid orders)* |
| `CASHFREE_SECRET_KEY` | Cashfree Payment Gateway Secret Key | *(required for paid orders)* |
| `PORT` | Flask server port | `3001` |
| `FLASK_DEBUG` | `true` or `false` | `false` |

---

## Running Locally

### 1. Start the Backend (Flask)

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env   # then add your GROQ_API_KEY and Cashfree keys
python app.py
```

Backend runs at `http://127.0.0.1:3001` (`/` and `/api/health`).

> **Note:** In `frontend/assistant.js` (`API_BASE`) and `frontend/payment.js` (`BACKEND_URL`), the URL is currently configured for the Render deployment (`https://alanz-creation-1.onrender.com`). Change those constants to `http://127.0.0.1:3001` if testing against a local Flask instance.

### 2. Start the Frontend

Serve `frontend/` over HTTP (required for ES modules and Firebase Auth):

```bash
cd frontend
python -m http.server 5500
```

Open `http://127.0.0.1:5500/index.html` in your browser.

---

## Deploying Backend on Render

- **Root Directory:** `backend`
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `gunicorn app:app --bind 0.0.0.0:$PORT`
- **Environment Variables:** Set `GROQ_API_KEY`, `CASHFREE_ENV`, `CASHFREE_APP_ID`, and `CASHFREE_SECRET_KEY` in the Render Dashboard.
