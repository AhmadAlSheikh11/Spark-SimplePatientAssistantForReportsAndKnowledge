# doctors.py: doctor sign-up and status, and the admin review panel.
#
# A doctor account starts as "pending" and can do nothing with patient data
# until an admin approves it. Admin accounts are created only on the server
# (manage.py create-admin), never through the website.
import re

from flask import Blueprint, jsonify, request
from werkzeug.security import generate_password_hash

import db
from core import (
    EMAIL_RE, api_user, audit, clean, fail, generate_account_id, now_iso,
    page, page_user, public_user, start_session, too_many,
)

bp = Blueprint("doctors", __name__)

PHONE_RE = re.compile(r"^\+?[0-9][0-9 \-]{6,19}$")
PAGE_SIZE = 20
IP_SIGNUPS = 5  # new accounts per IP per hour (shared with patient sign-up)


def doctor_profile(user_id: int):
    return db.get_db().execute("SELECT * FROM doctor_profiles WHERE user_id = ?", (user_id,)).fetchone()


def profile_json(row) -> dict:
    return {
        "phone": row["phone"],
        "license_no": row["license_no"],
        "authority": row["authority"],
        "location": row["location"],
        "specialty": row["specialty"],
        "years": row["years"],
        "workplace": row["workplace"],
        "note": row["note"],
        "status": row["status"],
        "reject_reason": row["reject_reason"],
        "submitted_at": row["submitted_at"],
        "reviewed_at": row["reviewed_at"],
    }


def page_number() -> int:
    try:
        return max(1, int(request.args.get("page", 1)))
    except ValueError:
        return 1


# ---------------- Pages ----------------
@bp.get("/doctor")
@page_user("doctor")
def doctor_home():
    return page("doctor.html")


@bp.get("/doctor_ar")
@page_user("doctor")
def doctor_home_ar():
    return page("doctor_ar.html")


@bp.get("/admin")
@page_user("admin")
def admin_home():
    return page("admin.html")


@bp.get("/admin_ar")
@page_user("admin")
def admin_home_ar():
    return page("admin_ar.html")


# ---------------- Doctor API ----------------
@bp.post("/api/doctor/signup")
def doctor_signup():
    if too_many("signup", IP_SIGNUPS, 60):
        return fail("Too many new accounts from this network. Try again later.", 429)
    p = request.get_json(silent=True) or {}
    name = clean(p, "name", 100)
    email = clean(p, "email", 200).lower()
    password = str(p.get("password") or "")
    phone = clean(p, "phone", 20)
    f = {k: clean(p, k, n) for k, n in [
        ("license_no", 60), ("authority", 120), ("location", 120),
        ("specialty", 80), ("workplace", 120), ("note", 1000)]}

    if not name:
        return fail("Please enter your name.")
    if not EMAIL_RE.match(email):
        return fail("Please enter a valid email.")
    if len(password) < 8:
        return fail("Password must be at least 8 characters.")
    if not PHONE_RE.match(phone):
        return fail("Please enter a valid phone number.")
    if not all(f[k] for k in ("license_no", "authority", "location", "specialty")):
        return fail("Please fill in all required fields.")
    try:
        years = int(str(p.get("years", "")).strip())
    except ValueError:
        years = -1
    if not 0 <= years <= 70:
        return fail("Years of experience must be a number from 0 to 70.")
    if p.get("agree") is not True:
        return fail("Please confirm that the information is correct.")

    con = db.get_db()
    if con.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
        return fail("An account with this email already exists.", 409)

    now = now_iso()
    cur = con.execute(
        "INSERT INTO users (patient_id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'doctor', ?)",
        (generate_account_id(), name, email, generate_password_hash(password), now),
    )
    uid = cur.lastrowid
    con.execute(
        "INSERT INTO doctor_profiles (user_id, phone, license_no, authority, location, specialty, years, workplace, note, submitted_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (uid, phone, f["license_no"], f["authority"], f["location"], f["specialty"], years, f["workplace"], f["note"], now),
    )
    con.commit()  # user + profile are saved together or not at all

    user = con.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
    audit("signup", uid, uid, "doctor")
    start_session(user)
    return jsonify({"ok": True, "user": public_user(user)})


@bp.get("/api/doctor/me")
@api_user("doctor")
def doctor_me(user):
    prof = doctor_profile(user["id"])
    return jsonify({"ok": True, "user": public_user(user), "profile": profile_json(prof) if prof else None})


# ---------------- Admin API ----------------
@bp.get("/api/admin/summary")
@api_user("admin")
def admin_summary(user):
    con = db.get_db()
    roles = dict(con.execute("SELECT role, COUNT(*) FROM users GROUP BY role").fetchall())
    doctors = dict(con.execute("SELECT status, COUNT(*) FROM doctor_profiles GROUP BY status").fetchall())
    insts = dict(con.execute("SELECT status, COUNT(*) FROM institutions GROUP BY status").fetchall())
    import assistant  # here to avoid an import cycle
    today = con.execute("SELECT COUNT(*), COUNT(DISTINCT user_id) FROM ai_usage WHERE day = ?",
                        (assistant.utc_day(),)).fetchone()
    ai_info = {"service": assistant.service_state(), "budget": round(assistant.get_budget(), 2),
               "spent": round(assistant.total_spent(), 4), "questions_today": today[0], "patients_today": today[1]}
    return jsonify({"ok": True, "users": roles, "doctors": doctors, "institutions": insts, "ai": ai_info})


@bp.get("/api/admin/doctors")
@api_user("admin")
def admin_doctors(user):
    status = request.args.get("status", "pending")
    if status not in ("pending", "approved", "rejected"):
        return fail("Unknown status.")
    pg = page_number()
    con = db.get_db()
    total = con.execute("SELECT COUNT(*) FROM doctor_profiles WHERE status = ?", (status,)).fetchone()[0]
    rows = con.execute(
        "SELECT u.id, u.patient_id, u.name, u.email, d.* FROM doctor_profiles d JOIN users u ON u.id = d.user_id "
        "WHERE d.status = ? ORDER BY d.submitted_at, u.id LIMIT ? OFFSET ?",
        (status, PAGE_SIZE, (pg - 1) * PAGE_SIZE),
    ).fetchall()
    items = [{"id": r["id"], "account_id": r["patient_id"], "name": r["name"], "email": r["email"], **profile_json(r)}
             for r in rows]
    return jsonify({"ok": True, "items": items, "page": pg, "pages": max(1, -(-total // PAGE_SIZE)), "total": total})


@bp.post("/api/admin/doctors/<int:doctor_id>/decision")
@api_user("admin")
def admin_decide(user, doctor_id):
    p = request.get_json(silent=True) or {}
    decision = p.get("decision")
    reason = clean(p, "reason", 500)
    if decision not in ("approve", "reject"):
        return fail("Unknown decision.")
    if decision == "reject" and not reason:
        return fail("Please give a reason for rejecting.")
    if not doctor_profile(doctor_id):
        return fail("Doctor not found.", 404)

    status = "approved" if decision == "approve" else "rejected"
    con = db.get_db()
    con.execute(
        "UPDATE doctor_profiles SET status = ?, reject_reason = ?, reviewed_by = ?, reviewed_at = ? WHERE user_id = ?",
        (status, reason if status == "rejected" else "", user["id"], now_iso(), doctor_id),
    )
    con.commit()
    audit(f"doctor_{status}", user["id"], doctor_id, reason or None)
    return jsonify({"ok": True, "status": status})


@bp.get("/api/admin/audit")
@api_user("admin")
def admin_audit(user):
    pg = page_number()
    con = db.get_db()
    total = con.execute("SELECT COUNT(*) FROM audit_log").fetchone()[0]
    rows = con.execute(
        "SELECT a.at, a.action, a.ip, a.detail, ua.patient_id AS actor, ut.patient_id AS target "
        "FROM audit_log a LEFT JOIN users ua ON ua.id = a.actor_id LEFT JOIN users ut ON ut.id = a.target_id "
        "ORDER BY a.id DESC LIMIT ? OFFSET ?",
        (PAGE_SIZE, (pg - 1) * PAGE_SIZE),
    ).fetchall()
    return jsonify({"ok": True, "items": [dict(r) for r in rows], "page": pg,
                    "pages": max(1, -(-total // PAGE_SIZE)), "total": total})
