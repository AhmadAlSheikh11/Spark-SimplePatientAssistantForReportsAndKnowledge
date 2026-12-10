# server.py
# Run locally:  python server.py   then open http://127.0.0.1:5000/
#
# Environment variables (production sets these in ~/spark-deploy/.env and compose):
#   FLASK_SECRET_KEY      signs the login session cookie (required in production)
#   SPARK_DATA_DIR        where the database and uploads live (default: ../data)
#   SPARK_SECURE_COOKIES  "1" to send the session cookie over HTTPS only (also turns on HSTS)
#   SPARK_TRUST_PROXY     "1" when running behind Nginx, to read the real client IP
#   OPENAI_API_KEY        optional, enables real AI answers

import os
import re
import secrets
from datetime import datetime, timedelta
from urllib.parse import urlsplit
from functools import wraps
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

# ---------------- Paths ----------------
BASE_DIR = Path(__file__).resolve().parent
HTML_DIR = BASE_DIR
STYLE_DIR = BASE_DIR / "Style"
IMAGES_DIR = BASE_DIR / "images"

DATA_DIR = Path(os.getenv("SPARK_DATA_DIR", BASE_DIR.parent / "data"))
UPLOADS_DIR = Path(os.getenv("SPARK_UPLOADS_DIR", DATA_DIR / "uploads"))
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg", "webp", "gif", "pdf", "txt", "doc", "docx"}
MAX_CONTENT_LENGTH = 20 * 1024 * 1024  # 20MB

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


# ---------------- Optional OpenAI ----------------
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "").strip()
oa_client = None
try:
    if OPENAI_API_KEY:
        from openai import OpenAI
        oa_client = OpenAI(api_key=OPENAI_API_KEY)
except Exception:
    oa_client = None


# ---------------- Helpers ----------------
DUMMY_HASH = generate_password_hash("not-a-real-password")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PLANS = {"free", "plus_monthly", "plus_yearly"}


def now_iso():
    return datetime.now().isoformat(timespec="seconds")


def allowed_file(filename: str) -> bool:
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS


def fail(message: str, status: int = 400):
    return jsonify({"ok": False, "error": message}), status


def generate_patient_id() -> str:
    con = db.get_db()
    while True:
        pid = str(secrets.randbelow(90_000_000) + 10_000_000)  # 8 digits
        if not con.execute("SELECT 1 FROM users WHERE patient_id = ?", (pid,)).fetchone():
            return pid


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


def login_url() -> str:
    login = "/auth_patient_ar" if request.path.endswith("_ar") else "/auth_patient"
    return f"{login}?mode=login&next={request.path}"


def page_user(*roles):
    """For HTML pages: signed-out visitors go to login; other roles go home."""
    def deco(view):
        @wraps(view)
        def wrapper(*args, **kwargs):
            user = current_user()
            if not user:
                return redirect(login_url())
            if roles and user["role"] not in roles:
                return redirect("/ar" if request.path.endswith("_ar") else "/")
            return view(*args, **kwargs)
        return wrapper
    return deco


def api_user(*roles):
    """For API endpoints: 401 when signed out, 403 for a role that is not allowed.
    Everything is denied unless a role is listed here."""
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


def public_user(user) -> dict:
    return {
        "patient_id": user["patient_id"],
        "name": user["name"],
        "email": user["email"],
        "plan": user["plan"],
        "role": user["role"],
    }


def record_payload(user) -> dict:
    con = db.get_db()
    rec = con.execute("SELECT symptoms, updated_at FROM records WHERE user_id = ?", (user["id"],)).fetchone()
    files = con.execute(
        "SELECT id, original, size, mime, created_at FROM files WHERE user_id = ? ORDER BY id",
        (user["id"],),
    ).fetchall()
    return {
        "patient_id": user["patient_id"],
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
def page(name):
    return send_from_directory(HTML_DIR, name)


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


# ---------------- Uploaded files (owner only) ----------------
@app.get("/files/<int:file_id>")
def get_file(file_id):
    user = current_user()
    if not user:
        abort(401)
    f = db.get_db().execute(
        "SELECT * FROM files WHERE id = ? AND user_id = ?", (file_id, user["id"])
    ).fetchone()
    if not f:
        abort(404)
    audit("file_download", user["id"], user["id"], f["original"])
    return send_from_directory(
        UPLOADS_DIR / user["patient_id"] / "files",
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

    pid = generate_patient_id()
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
    symptoms = (payload.get("symptoms") or "").strip()
    save_symptoms(user, symptoms)
    return jsonify({"ok": True, "record": record_payload(user)})


@app.post("/api/record/upload")
@api_user("patient")
def api_upload(user):
    files = request.files.getlist("files")
    if not files:
        return fail("No files uploaded.")

    symptoms = (request.form.get("symptoms") or "").strip()
    files_dir = UPLOADS_DIR / user["patient_id"] / "files"
    files_dir.mkdir(parents=True, exist_ok=True)

    # Check every file before saving any.
    for f in files:
        safe = secure_filename(f.filename or "")
        if safe and not allowed_file(safe):
            return fail(f"File type not allowed: {f.filename}")

    con = db.get_db()
    for f in files:
        original = f.filename or ""
        safe = secure_filename(original)
        if not safe:
            continue
        stored_name = f"{datetime.now().strftime('%Y%m%d_%H%M%S_%f')}__{safe}"
        path = files_dir / stored_name
        f.save(path)
        con.execute(
            "INSERT INTO files (user_id, original, stored_name, size, mime, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (user["id"], original, stored_name, path.stat().st_size, f.mimetype or "", now_iso()),
        )
    con.commit()
    audit("file_upload", user["id"], user["id"], f"{len(files)} file(s)")

    if symptoms:
        save_symptoms(user, symptoms)
    return jsonify({"ok": True, "record": record_payload(user)})


# ---------------- AI / Chat API ----------------
def fallback_answer(q: str, ctx: str, lang: str = "en") -> str:
    text = (q + " " + ctx).lower()
    ar = lang == "ar"

    emergency_flags = [
        "chest pain", "ضغط على الصدر", "ألم صدر", "ضيق نفس شديد", "severe shortness",
        "fainting", "اغماء", "stroke", "جلطة", "weakness one side", "ضعف جهة",
        "severe bleeding", "نزيف شديد", "suicid", "انتح"
    ]
    for k in emergency_flags:
        if k in text:
            if ar:
                return (
                    "⚠️ تنبيه عاجل: رسالتك قد تشير إلى حالة طارئة.\n"
                    "يرجى التوجه فوراً إلى الطوارئ أو الاتصال بالإسعاف.\n\n"
                    "هذه الأداة للمعلومات فقط وليست تشخيصاً."
                )
            return (
                "⚠️ Urgent warning: your message may suggest an emergency.\n"
                "Please seek emergency medical care immediately or call local emergency services.\n\n"
                "This tool is information-only, not a diagnosis."
            )

    possibilities = []
    if any(k in text for k in ["fever", "حمى", "حرارة"]):
        possibilities.append("Infection / flu-like illness")
    if any(k in text for k in ["cough", "سعال", "كحة"]):
        possibilities.append("Respiratory infection / irritation")
    if any(k in text for k in ["headache", "صداع", "راس", "migraine", "شقيقة"]):
        possibilities.append("Headache (tension / migraine)")
    if any(k in text for k in ["stomach", "abdomen", "بطن", "معدة", "nausea", "غثيان"]):
        possibilities.append("Gastrointestinal issue (gastritis / food-related)")
    if any(k in text for k in ["rash", "طفح", "itch", "حكة"]):
        possibilities.append("Allergy / skin irritation")

    if not possibilities:
        possibilities = ["General symptom — needs more details"]

    if ar:
        names = {
            "Infection / flu-like illness": "عدوى / أعراض تشبه الإنفلونزا",
            "Respiratory infection / irritation": "التهاب أو تهيّج في الجهاز التنفسي",
            "Headache (tension / migraine)": "صداع (توتري / شقيقة)",
            "Gastrointestinal issue (gastritis / food-related)": "مشكلة هضمية (التهاب معدة / من الطعام)",
            "Allergy / skin irritation": "حساسية / تهيّج جلدي",
            "General symptom — needs more details": "عرض عام — يحتاج تفاصيل أكثر",
        }
        cats = "، ".join(names.get(p, p) for p in possibilities[:3])
        return (
            "إرشاد أولي:\n"
            f"- احتمالات عامة: {cats}\n\n"
            "أسئلة مفيدة لتجيب عنها للطبيب:\n"
            "- منذ متى بدأت الأعراض؟\n- هل لديك حرارة أو ضيق نفس أو ألم شديد؟\n- هل تتناول أدوية؟ هل لديك أمراض مزمنة؟\n\n"
            "✅ ملاحظة: هذا ليس تشخيصاً. إذا ساءت الأعراض أو شعرت أنها طارئة، راجع الطبيب."
        )

    questions = [
        "How long has this been happening?",
        "Do you have fever, shortness of breath, or severe pain?",
        "Any medications taken? Any chronic diseases?",
    ]
    return (
        "Initial guidance (demo):\n"
        f"- Possible categories: {', '.join(possibilities[:3])}\n\n"
        "Helpful questions to answer for a doctor:\n"
        f"- {questions[0]}\n- {questions[1]}\n- {questions[2]}\n\n"
        "✅ Note: This is not a diagnosis. If symptoms worsen or feel urgent, seek medical care."
    )


@app.post("/api/ask")
@api_user("patient")
def api_ask(user):
    payload = request.get_json(silent=True) or {}
    message = (payload.get("message") or "").strip()
    symptoms = (payload.get("symptoms") or "").strip()
    lang = "ar" if payload.get("lang") == "ar" else "en"

    if not message:
        return fail("Empty message.")

    if oa_client is None:
        return jsonify({"ok": True, "answer": fallback_answer(message, symptoms, lang)})

    system_instructions = (
        "You are a medical information assistant for a student demo app. "
        "Do NOT provide a definitive diagnosis. Provide general information, likely possibilities, "
        "and advise seeing a licensed clinician. Ask 2-4 clarifying questions. "
        "If symptoms suggest emergency (chest pain, severe shortness of breath, stroke signs, "
        "severe bleeding, suicidal intent), tell the user to seek emergency care immediately. "
        "Keep answers short, clear, and safe."
    )
    user_prompt = f"User question:\n{message}\n\nUser context/symptoms:\n{symptoms}\n"

    try:
        resp = oa_client.responses.create(
            model="gpt-4.1-mini",
            input=[
                {"role": "system", "content": system_instructions},
                {"role": "user", "content": user_prompt},
            ],
        )
        answer = getattr(resp, "output_text", None) or "No answer."
        return jsonify({"ok": True, "answer": answer})
    except Exception:
        app.logger.exception("AI request failed")
        return jsonify({"ok": True, "answer": fallback_answer(message, symptoms, lang)})


# ---------------- Health check (used by deploy.sh and monitoring) ----------------
@app.get("/healthz")
def healthz():
    try:
        db.get_db().execute("SELECT 1").fetchone()
        version = db.schema_version()
    except Exception:
        app.logger.exception("Health check failed")
        return jsonify({"ok": False, "db": "error"}), 503
    return jsonify({"ok": True, "db": "ok", "schema": version})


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
    app.run(host="127.0.0.1", port=5000, debug=True)
