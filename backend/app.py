import json
import os
from datetime import datetime

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from flask_cors import CORS
import requests

load_dotenv()

app = Flask(__name__)
CORS(app)

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"
GROQ_MODELS_URL = "https://api.groq.com/openai/v1/models"
CONFIGURED_MODEL = os.getenv("GROQ_MODEL", "").strip()
PORT = int(os.getenv("PORT", "3001"))

# ==========================================
# CASHFREE EASY SPLIT CONFIG
# ==========================================
CASHFREE_ENV = os.getenv("CASHFREE_ENV", "sandbox").lower()
CASHFREE_BASE_URL = (
    "https://api.cashfree.com/pg"
    if CASHFREE_ENV == "production"
    else "https://sandbox.cashfree.com/pg"
)
CASHFREE_APP_ID = os.getenv("CASHFREE_APP_ID", "").strip()
CASHFREE_SECRET_KEY = os.getenv("CASHFREE_SECRET_KEY", "").strip()
CASHFREE_API_VERSION = "2026-01-01"

_cached_model = None


def get_cashfree_headers():
    return {
        "Content-Type": "application/json",
        "x-client-id": CASHFREE_APP_ID,
        "x-client-secret": CASHFREE_SECRET_KEY,
        "x-api-version": CASHFREE_API_VERSION,
    }


def safe_json(res):
    """Safely parse JSON from Cashfree responses without raising JSONDecodeError."""
    try:
        data = res.json()
        return data if isinstance(data, dict) else {}
    except ValueError:
        return {"message": (res.text or "")[:300] or f"Non-JSON response (HTTP {res.status_code})"}


def get_working_model():
    """Auto-detect an active text chat model from Groq API."""
    global _cached_model
    if _cached_model:
        return _cached_model

    if CONFIGURED_MODEL:
        _cached_model = CONFIGURED_MODEL
        return _cached_model

    headers = {"Authorization": f"Bearer {GROQ_API_KEY}"}
    resp = requests.get(GROQ_MODELS_URL, headers=headers, timeout=15)
    resp.raise_for_status()
    models = resp.json().get("data", [])

    ids = [m.get("id", "") for m in models if isinstance(m, dict)]

    # 1. Prefer well-known fast chat models
    for preferred in [
        "llama-3.3-70b-versatile",
        "llama-3.1-8b-instant",
        "llama3-8b-8192",
        "llama3-70b-8192",
        "mixtral-8x7b-32768",
        "gemma2-9b-it",
    ]:
        if preferred in ids:
            _cached_model = preferred
            return _cached_model

    # 2. Fallback: pick first active text chat model (skip audio/tts/orpheus/guard)
    skip_words = [
        "whisper", "tts", "guard", "embed", "orpheus",
        "canopylabs", "playai", "audio", "vision", "safeguard"
    ]
    allow_words = ["llama", "qwen", "gemma", "mixtral", "deepseek", "gpt-oss"]

    for mid in ids:
        low = mid.lower()
        if any(x in low for x in skip_words):
            continue
        if any(x in low for x in allow_words):
            _cached_model = mid
            return _cached_model

    raise ValueError("No active text chat model found on Groq account.")


@app.route("/", methods=["GET"])
def home():
    return jsonify({
        "success": True,
        "message": "Alanz Creation Backend Running (Groq AI + Cashfree Easy Split)",
        "model": _cached_model or CONFIGURED_MODEL or "auto",
        "cashfreeEnv": CASHFREE_ENV,
        "port": PORT,
    })


@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({
        "success": True,
        "backend": "running",
        "groqConfigured": bool(GROQ_API_KEY),
        "cashfreeConfigured": bool(CASHFREE_APP_ID and CASHFREE_SECRET_KEY),
        "cashfreeEnv": CASHFREE_ENV,
        "model": _cached_model or CONFIGURED_MODEL or "auto",
    }), 200


# ==========================================
# CASHFREE ROUTES
# ==========================================

@app.route("/api/cashfree/create-order", methods=["POST"])
def create_cashfree_order():
    if not CASHFREE_APP_ID or not CASHFREE_SECRET_KEY:
        return jsonify({
            "error": "Cashfree API keys are missing in environment variables."
        }), 500

    data = request.get_json(silent=True) or {}
    order_id = str(data.get("orderId", "")).strip()
    try:
        order_amount = float(data.get("amount", 0))
    except (TypeError, ValueError):
        order_amount = 0

    customer_id = str(data.get("customerId", "")).strip()
    customer_name = str(data.get("customerName", "Customer")).strip()
    customer_email = str(data.get("customerEmail", "")).strip()
    customer_phone = str(data.get("customerPhone", "9999999999")).strip()
    vendor_id = str(data.get("vendorId", "")).strip()
    return_url = str(data.get("returnUrl", "")).strip()

    if not order_id or order_amount <= 0 or not customer_id:
        return jsonify({"error": "Missing or invalid order details."}), 400

    payload = {
        "order_id": order_id,
        "order_amount": round(order_amount, 2),
        "order_currency": "INR",
        "customer_details": {
            "customer_id": customer_id,
            "customer_name": customer_name,
            "customer_email": customer_email or "customer@example.com",
            "customer_phone": customer_phone or "9999999999",
        },
    }

    if return_url:
        payload["order_meta"] = {"return_url": return_url}

    # Attach 90% automatic split to event creator if vendor_id is linked
    if vendor_id:
        payload["order_splits"] = [
            {
                "vendor_id": vendor_id,
                "percentage": 90
            }
        ]

    try:
        res = requests.post(
            f"{CASHFREE_BASE_URL}/orders",
            json=payload,
            headers=get_cashfree_headers(),
            timeout=15,
        )
        res_data = safe_json(res)
        if res.status_code not in (200, 201):
            return jsonify({
                "error": res_data.get("message", "Order creation failed"),
                "details": res_data,
            }), res.status_code

        return jsonify({
            "order_id": res_data.get("order_id"),
            "payment_session_id": res_data.get("payment_session_id"),
            "order_status": res_data.get("order_status"),
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/cashfree/verify-order/<order_id>", methods=["GET"])
def verify_cashfree_order(order_id):
    if not CASHFREE_APP_ID or not CASHFREE_SECRET_KEY:
        return jsonify({
            "error": "Cashfree API keys are missing in environment variables."
        }), 500

    try:
        res = requests.get(
            f"{CASHFREE_BASE_URL}/orders/{order_id}",
            headers=get_cashfree_headers(),
            timeout=15,
        )
        res_data = safe_json(res)
        if res.status_code != 200:
            return jsonify({
                "error": res_data.get("message", "Verification failed")
            }), res.status_code

        return jsonify({
            "order_id": res_data.get("order_id"),
            "order_status": res_data.get("order_status"),
            "order_amount": res_data.get("order_amount"),
            "cf_order_id": res_data.get("cf_order_id"),
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ==========================================
# GROQ AI CHAT ROUTE
# ==========================================

@app.route("/api/chat", methods=["POST"])
def chat():
    global _cached_model
    try:
        if not GROQ_API_KEY:
            return jsonify({
                "success": False,
                "error": "GROQ_API_KEY is missing in Render Environment Variables."
            }), 500

        data = request.get_json(silent=True) or {}

        message = data.get("message", "")
        if not isinstance(message, str) or not message.strip():
            return jsonify({
                "success": False,
                "error": "Please enter a message."
            }), 400

        history = data.get("history", [])
        events = data.get("events", [])
        bookings = data.get("bookings", [])
        language = data.get("language", "English")

        if not isinstance(history, list):
            history = []
        if not isinstance(events, list):
            events = []
        if not isinstance(bookings, list):
            bookings = []
        if not isinstance(language, str) or not language.strip():
            language = "English"

        events_json = json.dumps(events[:50], ensure_ascii=False, indent=2)
        bookings_json = json.dumps(bookings[:20], ensure_ascii=False, indent=2)
        today_str = datetime.now().strftime("%Y-%m-%d")

        system_prompt = f"""
You are Alanz AI, the intelligent assistant for Alanz Creation (an Event Management Platform).

Current Date: {today_str}
User Preferred Language: {language}

Help users with:
- Upcoming event information (titles, dates, times, venues, prices, available seats, parking)
- Event planning ideas and advice
- User booking information (booking IDs, event names, dates, tickets, payment status)
- Event dates, venues and prices

Language instructions:
- Reply in the language used by the user (Tamil, Tanglish, Hindi, or English). If unclear, prefer {language}.

Rules:
- NEVER use Markdown tables (`| col | col |`). Always show bookings and event details as clean `Label: Value` lines, one per line.
- For bookings, format exactly like this:
  **Booking ID:** <id>
  **Event:** <event>
  **Date:** <date>
  **Time:** <time>
  **Venue:** <venue>
  **Tickets:** <tickets>
  **Price per Ticket:** <price>
  **Total Price:** <total>
  **Payment Method:** <method>
  **Payment Status:** <status>
  **Booking Status:** <status>
- Use ONLY the supplied EVENT DATA and BOOKING DATA when stating specific events or bookings.
- Never invent event details, ticket prices, seat counts, or booking status.
- If no matching events or bookings exist in the supplied data, state that clearly.
- Payments are processed securely via Cashfree with automated verification.
- Do not claim to create, cancel, or modify bookings directly.
- Keep answers concise, clear, accurate, and friendly.

EVENT DATA (JSON):
{events_json}

BOOKING DATA (JSON):
{bookings_json}
"""

        messages = [{"role": "system", "content": system_prompt}]

        for item in history[-10:]:
            if not isinstance(item, dict):
                continue
            role = item.get("role")
            if role not in ["user", "assistant"]:
                continue
            content = item.get("content", "")
            if isinstance(content, str) and content.strip():
                messages.append({"role": role, "content": content[:2000]})

        messages.append({"role": "user", "content": message.strip()[:2000]})

        model = get_working_model()
        headers = {
            "Authorization": f"Bearer {GROQ_API_KEY}",
            "Content-Type": "application/json",
        }

        response = requests.post(
            GROQ_API_URL,
            headers=headers,
            json={"model": model, "messages": messages, "temperature": 0.4},
            timeout=60,
        )

        if response.status_code == 404:
            _cached_model = None
            model = get_working_model()
            response = requests.post(
                GROQ_API_URL,
                headers=headers,
                json={"model": model, "messages": messages, "temperature": 0.4},
                timeout=60,
            )

        if response.status_code == 401:
            return jsonify({
                "success": False,
                "error": "Invalid GROQ_API_KEY. Create a new key in console.groq.com and update Render Environment."
            }), 401

        if not response.ok:
            return jsonify({
                "success": False,
                "error": f"Groq Error {response.status_code}: {response.text[:300]}"
            }), 500

        result = response.json()
        choices = result.get("choices", [])
        reply = ""
        if choices and isinstance(choices[0], dict):
            reply = choices[0].get("message", {}).get("content", "").strip()

        if not reply:
            return jsonify({
                "success": False,
                "error": "AI returned an empty response. Please try again."
            }), 502

        return jsonify({"success": True, "reply": reply})

    except requests.exceptions.Timeout:
        return jsonify({
            "success": False,
            "error": "AI response timed out. Please try again."
        }), 504

    except Exception as error:
        print("AI ERROR:", error)
        return jsonify({
            "success": False,
            "error": f"Backend Error: {str(error)}"
        }), 500


if __name__ == "__main__":
    debug_mode = os.getenv("FLASK_DEBUG", "false").lower() == "true"
    app.run(host="0.0.0.0", port=PORT, debug=debug_mode)