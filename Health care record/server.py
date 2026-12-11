# server.py
# Run locally:  python server.py   then open http://127.0.0.1:5000/
#
# Environment variables (production sets these in ~/spark-deploy/.env and compose):
#   FLASK_SECRET_KEY      signs the login session cookie (required in production)
#   SPARK_DATA_DIR        where the database and uploads live (default: ../data)
#   SPARK_SECURE_COOKIES  "1" to send the session cookie over HTTPS only (also turns on HSTS)
#   SPARK_TRUST_PROXY     "1" when running behind Nginx, to read the real client IP
#   ANTHROPIC_API_KEY     optional, enables real AI answers (see ai.py for the other SPARK_AI_* settings)

import os

if __name__ == "__main__":
    # Local development (python server.py): use the free fake AI unless asked
    # otherwise with SPARK_AI_PROVIDER=anthropic. Production runs under gunicorn.
    os.environ.setdefault("SPARK_AI_PROVIDER", "fake")
    os.environ.setdefault("SPARK_AI_FAKE_DELAY", "0.05")
from datetime import datetime, timedelta
from urllib.parse import urlsplit
from pathlib import Path

from flask import (
    Flask,
    request,
    send_from_directory,
    jsonify,
    redirect,
    session,
    abort,
)
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename

import db
import uploads
from core import (
    DUMMY_HASH, EMAIL_RE, api_user, audit, current_user, fail, generate_account_id,
    login_url, now_iso, page, page_user, public_user, start_session, too_many,
)

# ---------------- Paths ----------------
BASE_DIR = Path(__file__).resolve().parent
STYLE_DIR = BASE_DIR / "Style"
IMAGES_DIR = BASE_DIR / "images"

DATA_DIR = Path(os.getenv("SPARK_DATA_DIR", BASE_DIR.parent / "data"))
UPLOADS_DIR = Path(os.getenv("SPARK_UPLOADS_DIR", DATA_DIR / "uploads"))
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

MAX_CONTENT_LENGTH = 20 * 1024 * 1024  # 20MB per request (uploads.py has the per-file and per-patient limits)
MAX_SYMPTOMS_CHARS = 5000
SAVE_INTERVAL_SECONDS = 2   # one real change to the notes per patient every 2 seconds

MAX_FAILED_LOGINS = 5      # per account, then the account is locked
LOCK_MINUTES = 10
IP_LOGIN_FAILS = 20        # per IP address within IP_WINDOW_MINUTES
IP_SIGNUPS = 5             # new accounts per IP address within an hour
IP_WINDOW_MINUTES = 10

app = Flask(__name__)
app.config.update(
    MAX_CONTENT_LENGTH=MAX_CONTENT_LENGTH,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.getenv("SPARK_SECURE_COOKIES") == "1",
    PERMANENT_SESSION_LIFETIME=timedelta(days=7),
)
app.secret_key = os.getenv("FLASK_SECRET_KEY") or "dev-secret-change-me"
if app.secret_key == "dev-secret-change-me":
    print("WARNING: FLASK_SECRET_KEY is not set; using an insecure development key.")
if os.getenv("SPARK_TRUST_PROXY") == "1":
    # Nginx is the only proxy in front of the app: trust exactly one hop.
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)

db.init_app(app, DATA_DIR / "spark.db")

import doctors  # noqa: E402  (needs the database set up first)
app.register_blueprint(doctors.bp)
import sharing  # noqa: E402
app.register_blueprint(sharing.bp)
import care  # noqa: E402
app.register_blueprint(care.bp)
import institutions  # noqa: E402
app.register_blueprint(institutions.bp)
import assistant  # noqa: E402
app.register_blueprint(assistant.bp)


# ---------------- Helpers ----------------
PLANS = {"free", "plus_monthly", "plus_yearly"}


# ---------------- Request guards and security headers ----------------
CSP = "; ".join([
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
])


@app.before_request
def block_cross_site_writes():
    """CSRF protection: a browser always sends Origin on POST; it must be this site."""
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return None
    origin = request.headers.get("Origin") or request.headers.get("Referer")
    if origin:
        host = urlsplit(origin).netloc
        if host != request.host:
            return fail("Cross-site request blocked.", 403)
    return None


@app.after_request
def security_headers(resp):
    h = resp.headers
    h.setdefault("Content-Security-Policy", CSP)
    h.setdefault("X-Content-Type-Options", "nosniff")
    h.setdefault("X-Frame-Options", "DENY")
    h.setdefault("Referrer-Policy", "same-origin")
    h.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if app.config["SESSION_COOKIE_SECURE"]:
        h.setdefault("Strict-Transport-Security", "max-age=31536000")
    if request.path.startswith(("/api/", "/files/")):
        h["Cache-Control"] = "no-store"  # never cache private data
    return resp


def record_payload(user) -> dict:
    con = db.get_db()
    rec = con.execute("SELECT symptoms, updated_at FROM records WHERE user_id = ?", (user["id"],)).fetchone()
    files = con.execute(
        "SELECT id, original, size, mime, created_at FROM files WHERE user_id = ? ORDER BY id",
        (user["id"],),
    ).fetchall()
    return {
        "patient_id": user["patient_id"],
        "notes": care.notes_for(user["id"]),
        "symptoms": rec["symptoms"] if rec else "",
        "updated_at": rec["updated_at"] if rec else "",
        "files": [
            {
                "id": f["id"],
                "original": f["original"],
                "size": f["size"],
                "type": f["mime"],
                "stored": f"/files/{f['id']}",
            }
            for f in files
        ],
    }


def save_symptoms(user, symptoms: str):
    con = db.get_db()
    con.execute(
        "INSERT INTO records (user_id, symptoms, updated_at) VALUES (?, ?, ?) "
        "ON CONFLICT(user_id) DO UPDATE SET symptoms = excluded.symptoms, updated_at = excluded.updated_at",
        (user["id"], symptoms, now_iso()),
    )
    con.commit()


# ---------------- HTML routes ----------------
@app.get("/")
def home():
    return page("index.html")

@app.get("/ar")
def home_ar():
    return page("arabic.html")

@app.get("/auth_patient")
def auth_patient():
    return page("auth_patient.html")

@app.get("/auth_doctor")
def auth_doctor():
    return page("auth_doctor.html")

@app.get("/auth_institution")
def auth_institution():
    return page("auth_institution.html")

@app.get("/auth_patient_ar")
def auth_patient_ar():
    return page("auth_patient_ar.html")

@app.get("/auth_doctor_ar")
def auth_doctor_ar():
    return page("auth_doctor_ar.html")

@app.get("/auth_institution_ar")
def auth_institution_ar():
    return page("auth_institution_ar.html")

@app.get("/record")
@page_user("patient")
def record_en():
    return page("record.html")

@app.get("/record_ar")
@page_user("patient")
def record_ar():
    return page("record_ar.html")

@app.get("/med_search")
@page_user("patient")
def med_search():
    return page("med_search.html")

@app.get("/med_search_ar")
@page_user("patient")
def med_search_ar():
    return page("med_search_ar.html")

@app.get("/pain_3d")
def pain_3d():
    return page("pain_3d.html")

@app.get("/pain_3d_ar")
def pain_3d_ar():
    return page("pain_3d_ar.html")


# ---------------- Static folders ----------------
@app.get("/Style/<path:filename>")
def style_files(filename):
    return send_from_directory(STYLE_DIR, filename)

@app.get("/images/<path:filename>")
def images_files(filename):
    return send_from_directory(IMAGES_DIR, filename)


# ---------------- Uploaded files (owner, or a doctor the owner shared with) ----------------
@app.get("/files/<int:file_id>")
def get_file(file_id):
    user = current_user()
    if not user:
        abort(401)
    con = db.get_db()
    f = con.execute(
        "SELECT f.*, u.patient_id AS owner_account FROM files f JOIN users u ON u.id = f.user_id WHERE f.id = ?",
        (file_id,),
    ).fetchone()
    if not f:
        abort(404)
    if f["user_id"] == user["id"]:
        audit("file_download", user["id"], user["id"], f["original"])
    elif user["role"] == "doctor" and care.is_verified(user) and sharing.has_access(user["id"], f["user_id"]):
        audit("file_viewed", user["id"], f["user_id"], f["original"])
    else:
        abort(404)  # same answer as a missing file: no hint that it exists
    return send_from_directory(
        UPLOADS_DIR / f["owner_account"] / "files",
        f["stored_name"],
        download_name=f["original"],
    )


# ---------------- API: Accounts ----------------
@app.post("/api/auth/signup")
def api_signup():
    if too_many("signup", IP_SIGNUPS, 60):
        return fail("Too many new accounts from this network. Try again later.", 429)
    p = request.get_json(silent=True) or {}
    name = (p.get("name") or "").strip()
    email = (p.get("email") or "").strip().lower()
    password = p.get("password") or ""
    plan = p.get("plan") if p.get("plan") in PLANS else "free"

    if not name or len(name) > 100:
        return fail("Please enter your name.")
    if not EMAIL_RE.match(email) or len(email) > 200:
        return fail("Please enter a valid email.")
    if len(password) < 8:
        return fail("Password must be at least 8 characters.")

    con = db.get_db()
    if con.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
        return fail("An account with this email already exists.", 409)

    pid = generate_account_id()
    cur = con.execute(
        "INSERT INTO users (patient_id, name, email, password_hash, plan, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        (pid, name, email, generate_password_hash(password), plan, now_iso()),
    )
    con.commit()

    user = con.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
    audit("signup", user["id"], user["id"])
    start_session(user)
    return jsonify({"ok": True, "user": public_user(user)})


@app.post("/api/auth/login")
def api_login():
    if too_many("login_failed", IP_LOGIN_FAILS, IP_WINDOW_MINUTES):
        return fail(f"Too many failed attempts. Try again in {LOCK_MINUTES} minutes.", 429)
    p = request.get_json(silent=True) or {}
    email = (p.get("email") or "").strip().lower()
    password = p.get("password") or ""

    con = db.get_db()
    user = con.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    generic_error = "Wrong email or password."
    if not user:
        check_password_hash(DUMMY_HASH, password)  # same timing as a real account
        audit("login_failed", detail="unknown email")
        return fail(generic_error, 401)

    if user["locked_until"] and user["locked_until"] > now_iso():
        return fail(f"Too many failed attempts. Try again in {LOCK_MINUTES} minutes.", 429)

    if not check_password_hash(user["password_hash"], password):
        failed = user["failed_logins"] + 1
        locked = None
        if failed >= MAX_FAILED_LOGINS:
            locked = (datetime.now() + timedelta(minutes=LOCK_MINUTES)).isoformat(timespec="seconds")
            failed = 0
        con.execute("UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?", (failed, locked, user["id"]))
        con.commit()
        audit("login_failed", None, user["id"])
        if locked:
            audit("account_locked", None, user["id"])
        return fail(generic_error, 401)

    con.execute("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?", (user["id"],))
    con.commit()

    audit("login", user["id"], user["id"])
    start_session(user)
    return jsonify({"ok": True, "user": public_user(user)})


@app.post("/api/auth/logout")
def api_logout():
    user = current_user()
    if user:
        audit("logout", user["id"], user["id"])
    session.clear()
    return jsonify({"ok": True})


@app.get("/api/auth/me")
def api_me():
    user = current_user()
    return jsonify({"ok": True, "user": public_user(user) if user else None})


# ---------------- API: Record (always the signed-in user's own) ----------------
@app.get("/api/record")
@api_user("patient")
def api_get_record(user):
    return jsonify({"ok": True, "record": record_payload(user)})


@app.post("/api/record/symptoms")
@api_user("patient")
def api_save_symptoms(user):
    payload = request.get_json(silent=True) or {}
    symptoms = (payload.get("symptoms") or "").strip()[:MAX_SYMPTOMS_CHARS]
    row = db.get_db().execute(
        "SELECT symptoms, updated_at FROM records WHERE user_id = ?", (user["id"],),
    ).fetchone()
    current = row["symptoms"] if row else ""
    if symptoms == (current or ""):
        # Same text as saved: nothing to write (repeated clicks cost nothing).
        return jsonify({"ok": True, "unchanged": True, "record": record_payload(user)})
    if row and row["updated_at"]:
        since = (datetime.now() - datetime.fromisoformat(row["updated_at"])).total_seconds()
        if 0 <= since < SAVE_INTERVAL_SECONDS:
            return fail("You are saving too fast. Wait a moment and try again.", 429)
    save_symptoms(user, symptoms)
    return jsonify({"ok": True, "record": record_payload(user)})


@app.post("/api/record/upload")
@api_user("patient")
def api_upload(user):
    files = [f for f in request.files.getlist("files") if (f.filename or "").strip()]
    if not files:
        return fail("No files uploaded.")
    if len(files) > uploads.MAX_FILES_PER_UPLOAD:
        return fail(f"Upload at most {uploads.MAX_FILES_PER_UPLOAD} files at a time.")

    con = db.get_db()
    recent = con.execute(
        "SELECT COUNT(*) FROM audit_log WHERE actor_id = ? AND action IN ('file_upload', 'file_rejected') AND at > ?",
        (user["id"], (datetime.now() - timedelta(minutes=1)).isoformat(timespec="seconds")),
    ).fetchone()[0]
    if recent >= uploads.UPLOADS_PER_MINUTE or too_many("file_upload", uploads.UPLOADS_PER_MINUTE * 2, 1):
        return fail("Too many uploads. Wait a minute and try again.", 429)

    count, used = con.execute(
        "SELECT COUNT(*), COALESCE(SUM(size), 0) FROM files WHERE user_id = ?", (user["id"],),
    ).fetchone()
    today = con.execute(
        "SELECT COUNT(*) FROM files WHERE user_id = ? AND created_at >= ?", (user["id"], now_iso()[:10]),
    ).fetchone()[0]
    if today + len(files) > uploads.MAX_FILES_PER_DAY:
        return fail("You uploaded the most files allowed today. Try again tomorrow.", 429)
    if count + len(files) > uploads.MAX_FILES_TOTAL:
        return fail("Your record has the most files allowed.", 400)

    # Check every file (real type from its content, size) before saving any.
    checked, total, seen = [], 0, set()
    for f in files:
        mime, error = uploads.check(f)
        if not error:
            digest = uploads.fingerprint(f)
            if digest in seen or con.execute(
                "SELECT 1 FROM files WHERE user_id = ? AND sha256 = ?", (user["id"], digest),
            ).fetchone():
                error = f"This file is already in your record: {f.filename}"
        if error:
            audit("file_rejected", user["id"], user["id"], error[:200])
            return fail(error)
        seen.add(digest)
        total += uploads.file_size(f)
        checked.append((f, mime, digest))
    if used + total > uploads.MAX_STORAGE_BYTES:
        return fail("Not enough space left in your record (100MB per patient).", 400)

    files_dir = UPLOADS_DIR / user["patient_id"] / "files"
    files_dir.mkdir(parents=True, exist_ok=True)
    for f, mime, digest in checked:
        original = (f.filename or "")[:200]
        safe = secure_filename(original) or f"file.{uploads.extension(original)}"
        stored_name = f"{datetime.now().strftime('%Y%m%d_%H%M%S_%f')}__{safe}"
        path = files_dir / stored_name
        f.save(path)
        con.execute(
            "INSERT INTO files (user_id, original, stored_name, size, mime, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (user["id"], original, stored_name, path.stat().st_size, mime, digest, now_iso()),
        )
    con.commit()
    audit("file_upload", user["id"], user["id"], f"{len(checked)} file(s)")

    symptoms = (request.form.get("symptoms") or "").strip()[:MAX_SYMPTOMS_CHARS]
    if symptoms:
        save_symptoms(user, symptoms)
    return jsonify({"ok": True, "record": record_payload(user)})


# ---------------- Health check (used by deploy.sh and monitoring) ----------------
@app.get("/healthz")
def healthz():
    try:
        db.get_db().execute("SELECT 1").fetchone()
        version = db.schema_version()
    except Exception:
        app.logger.exception("Health check failed")
        return jsonify({"ok": False, "db": "error"}), 503
    # "ai" comes from local settings and the budget; the provider is not called on every check.
    return jsonify({"ok": True, "db": "ok", "schema": version, "ai": assistant.service_state()})


# ---------------- Errors ----------------
@app.errorhandler(413)
def too_large(e):
    return fail("File too large. Max is 20MB.", 413)

@app.errorhandler(401)
def unauthorized(e):
    if request.path.startswith("/api/"):
        return fail("Please sign in.", 401)
    return redirect(login_url())

@app.errorhandler(404)
def not_found(e):
    if request.path.startswith("/api/"):
        return fail("Not found.", 404)
    return "404 Not Found", 404


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.getenv("SPARK_PORT", "5000")), debug=True)
