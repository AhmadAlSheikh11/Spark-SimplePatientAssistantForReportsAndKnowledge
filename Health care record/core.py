# core.py: shared helpers used by every part of the app
# (responses, audit log, rate limits, sessions, role checks).
import re
import secrets
from datetime import datetime, timedelta
from functools import wraps
from pathlib import Path

from flask import jsonify, redirect, request, send_from_directory, session
from werkzeug.security import generate_password_hash

import db

HTML_DIR = Path(__file__).resolve().parent

DUMMY_HASH = generate_password_hash("not-a-real-password")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

# Where each role lands after signing in (English path; Arabic adds "_ar").
ROLE_HOME = {"patient": "/record", "doctor": "/doctor", "admin": "/admin", "institution": "/institution"}
# Which login page to send a signed-out visitor to, by page.
LOGIN_PAGE = {"/doctor": "/auth_doctor", "/institution": "/auth_institution"}


def now_iso():
    return datetime.now().isoformat(timespec="seconds")


def page(name):
    return send_from_directory(HTML_DIR, name)


def fail(message: str, status: int = 400):
    return jsonify({"ok": False, "error": message}), status


def is_ar_path() -> bool:
    return request.path.endswith("_ar")


def home_for(user, ar: bool = False) -> str:
    path = ROLE_HOME.get(user["role"], "/")
    if path == "/":
        return "/ar" if ar else "/"
    return path + ("_ar" if ar else "")


def generate_account_id() -> str:
    """8-digit ID shown to the user (column users.patient_id, for every role)."""
    con = db.get_db()
    while True:
        pid = str(secrets.randbelow(90_000_000) + 10_000_000)
        if not con.execute("SELECT 1 FROM users WHERE patient_id = ?", (pid,)).fetchone():
            return pid


def clean(payload: dict, key: str, max_len: int) -> str:
    return str(payload.get(key) or "").strip()[:max_len]


# ---------------- Audit log and rate limits ----------------
def client_ip() -> str:
    return request.remote_addr or ""


def audit(action: str, actor_id=None, target_id=None, detail: str | None = None):
    """Append one line to the audit log (it can never be edited or deleted)."""
    con = db.get_db()
    con.execute(
        "INSERT INTO audit_log (at, actor_id, action, target_id, ip, detail) VALUES (?, ?, ?, ?, ?, ?)",
        (now_iso(), actor_id, action, target_id, client_ip(), detail),
    )
    con.commit()


def too_many(action: str, limit: int, minutes: int) -> bool:
    """True when this IP did `action` at least `limit` times in the last `minutes`."""
    since = (datetime.now() - timedelta(minutes=minutes)).isoformat(timespec="seconds")
    n = db.get_db().execute(
        "SELECT COUNT(*) FROM audit_log WHERE ip = ? AND action = ? AND at > ?",
        (client_ip(), action, since),
    ).fetchone()[0]
    return n >= limit


# ---------------- Sessions ----------------
def start_session(user):
    """Fresh session on every sign-in (old session data is dropped)."""
    session.clear()
    session.permanent = True
    session["user_id"] = user["id"]
    session["sv"] = user["session_version"]


def current_user():
    uid = session.get("user_id")
    if not uid:
        return None
    user = db.get_db().execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
    # Bumping users.session_version signs the user out on every device.
    if not user or session.get("sv") != user["session_version"]:
        session.clear()
        return None
    return user


def public_user(user) -> dict:
    return {
        "patient_id": user["patient_id"],
        "name": user["name"],
        "email": user["email"],
        "plan": user["plan"],
        "role": user["role"],
        "home": home_for(user),
    }


def login_url() -> str:
    base = request.path[:-3] if is_ar_path() else request.path
    login = LOGIN_PAGE.get(base, "/auth_patient") + ("_ar" if is_ar_path() else "")
    return f"{login}?mode=login&next={request.path}"


# ---------------- Role checks (deny by default) ----------------
def page_user(*roles):
    """For HTML pages: signed-out visitors go to login; other roles go to their own home."""
    def deco(view):
        @wraps(view)
        def wrapper(*args, **kwargs):
            user = current_user()
            if not user:
                return redirect(login_url())
            if user["role"] not in roles:
                return redirect(home_for(user, is_ar_path()))
            return view(*args, **kwargs)
        return wrapper
    return deco


def api_user(*roles):
    """For API endpoints: 401 when signed out, 403 for a role that is not listed."""
    def deco(view):
        @wraps(view)
        def wrapper(*args, **kwargs):
            user = current_user()
            if not user:
                return fail("Please sign in.", 401)
            if user["role"] not in roles:
                return fail("You do not have access to this.", 403)
            return view(user, *args, **kwargs)
        return wrapper
    return deco
