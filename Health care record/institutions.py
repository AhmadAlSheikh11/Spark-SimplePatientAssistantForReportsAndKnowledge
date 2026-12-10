# institutions.py: hospitals and clinics, their review by the admin, and their doctors.
#
# - An institution account starts "pending"; until the admin approves it, it can
#   only see its own status.
# - It invites verified doctors by their account ID. A doctor joins only by
#   accepting, and either side can end the membership.
# - An institution never sees patient records: being on a team gives a doctor
#   no extra access. Patients still choose each doctor themselves.
import re
from datetime import datetime, timedelta

from flask import Blueprint, jsonify, request
from werkzeug.security import generate_password_hash

import db
from core import (
    EMAIL_RE, api_user, audit, clean, fail, generate_account_id, now_iso,
    page, page_user, public_user, start_session, too_many,
)

bp = Blueprint("institutions", __name__)

PHONE_RE = re.compile(r"^\+?[0-9][0-9 \-]{6,19}$")
KINDS = ("hospital", "clinic", "lab", "center")
PAGE_SIZE = 20
IP_SIGNUPS = 5
INVITES_PER_DAY = 50


def institution_of(user_id: int):
    return db.get_db().execute("SELECT * FROM institutions WHERE owner_id = ?", (user_id,)).fetchone()


def inst_json(r) -> dict:
    return {"id": r["id"], "name": r["name"], "kind": r["kind"], "location": r["location"], "phone": r["phone"],
            "registration": r["registration"], "status": r["status"], "reject_reason": r["reject_reason"],
            "submitted_at": r["submitted_at"], "reviewed_at": r["reviewed_at"]}


def approved_institution(user):
    inst = institution_of(user["id"])
    return inst if inst and inst["status"] == "approved" else None


def page_number() -> int:
    try:
        return max(1, int(request.args.get("page", 1)))
    except ValueError:
        return 1


def doctor_institutions(doctor_id: int) -> list:
    """Approved institutions a doctor actively belongs to (shown to patients)."""
    rows = db.get_db().execute(
        "SELECT i.name FROM institution_members m JOIN institutions i ON i.id = m.institution_id "
        "WHERE m.doctor_id = ? AND m.status = 'active' AND i.status = 'approved' ORDER BY i.name",
        (doctor_id,),
    ).fetchall()
    return [r["name"] for r in rows]


# ---------------- Pages ----------------
@bp.get("/institution")
@page_user("institution")
def institution_home():
    return page("institution.html")


@bp.get("/institution_ar")
@page_user("institution")
def institution_home_ar():
    return page("institution_ar.html")


# ---------------- Institution API ----------------
@bp.post("/api/institution/signup")
def signup():
    if too_many("signup", IP_SIGNUPS, 60):
        return fail("Too many new accounts from this network. Try again later.", 429)
    p = request.get_json(silent=True) or {}
    contact = clean(p, "contact", 100)
    email = clean(p, "email", 200).lower()
    password = str(p.get("password") or "")
    name = clean(p, "name", 150)
    kind = clean(p, "kind", 20)
    location = clean(p, "location", 150)
    phone = clean(p, "phone", 20)
    registration = clean(p, "registration", 80)

    if not contact:
        return fail("Please enter your name.")
    if not EMAIL_RE.match(email):
        return fail("Please enter a valid email.")
    if len(password) < 8:
        return fail("Password must be at least 8 characters.")
    if not PHONE_RE.match(phone):
        return fail("Please enter a valid phone number.")
    if not (name and location and registration) or kind not in KINDS:
        return fail("Please fill in all required fields.")
    if p.get("agree") is not True:
        return fail("Please confirm that the information is correct.")

    con = db.get_db()
    if con.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
        return fail("An account with this email already exists.", 409)
    now = now_iso()
    cur = con.execute(
        "INSERT INTO users (patient_id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'institution', ?)",
        (generate_account_id(), contact, email, generate_password_hash(password), now),
    )
    uid = cur.lastrowid
    con.execute(
        "INSERT INTO institutions (owner_id, name, kind, location, phone, registration, submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (uid, name, kind, location, phone, registration, now),
    )
    con.commit()
    user = con.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
    audit("signup", uid, uid, "institution")
    start_session(user)
    return jsonify({"ok": True, "user": public_user(user)})


@bp.get("/api/institution/me")
@api_user("institution")
def me(user):
    inst = institution_of(user["id"])
    return jsonify({"ok": True, "user": public_user(user), "institution": inst_json(inst) if inst else None})


@bp.get("/api/institution/members")
@api_user("institution")
def members(user):
    inst = approved_institution(user)
    if not inst:
        return fail("Your institution is not approved yet.", 403)
    rows = db.get_db().execute(
        "SELECT u.id, u.patient_id AS account_id, u.name, d.specialty, d.status AS verified, m.status, m.invited_at, m.responded_at "
        "FROM institution_members m JOIN users u ON u.id = m.doctor_id JOIN doctor_profiles d ON d.user_id = m.doctor_id "
        "WHERE m.institution_id = ? AND m.status IN ('invited', 'active') ORDER BY m.status, u.name",
        (inst["id"],),
    ).fetchall()
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


@bp.post("/api/institution/members")
@api_user("institution")
def invite(user):
    inst = approved_institution(user)
    if not inst:
        return fail("Your institution is not approved yet.", 403)
    account_id = clean(request.get_json(silent=True) or {}, "account_id", 12)
    con = db.get_db()
    doc = con.execute(
        "SELECT u.id FROM users u JOIN doctor_profiles d ON d.user_id = u.id "
        "WHERE u.patient_id = ? AND u.role = 'doctor' AND d.status = 'approved'", (account_id,)
    ).fetchone()
    if not doc:
        return fail("No verified doctor has this account ID.", 404)
    since = (datetime.now() - timedelta(days=1)).isoformat(timespec="seconds")
    sent_today = con.execute(
        "SELECT COUNT(*) FROM audit_log WHERE actor_id = ? AND action = 'member_invited' AND at > ?",
        (user["id"], since),
    ).fetchone()[0]
    if sent_today >= INVITES_PER_DAY:
        return fail("Too many invitations today. Try again tomorrow.", 429)
    if con.execute("SELECT 1 FROM institution_members WHERE institution_id = ? AND doctor_id = ? AND status IN ('invited','active')",
                   (inst["id"], doc["id"])).fetchone():
        return fail("This doctor is already invited or on your team.", 409)
    con.execute("INSERT INTO institution_members (institution_id, doctor_id, status, invited_at) VALUES (?, ?, 'invited', ?)",
                (inst["id"], doc["id"], now_iso()))
    con.commit()
    audit("member_invited", user["id"], doc["id"], inst["name"])
    return jsonify({"ok": True})


@bp.post("/api/institution/members/<int:doctor_id>/remove")
@api_user("institution")
def remove(user, doctor_id):
    inst = approved_institution(user)
    if not inst:
        return fail("Your institution is not approved yet.", 403)
    con = db.get_db()
    cur = con.execute(
        "UPDATE institution_members SET status = 'removed', responded_at = ? "
        "WHERE institution_id = ? AND doctor_id = ? AND status IN ('invited', 'active')",
        (now_iso(), inst["id"], doctor_id),
    )
    con.commit()
    if cur.rowcount == 0:
        return fail("Not found.", 404)
    audit("member_removed", user["id"], doctor_id, inst["name"])
    return jsonify({"ok": True})


# ---------------- Doctor side: invitations and teams ----------------
@bp.get("/api/doctor/institutions")
@api_user("doctor")
def doctor_teams(user):
    rows = db.get_db().execute(
        "SELECT i.id, i.name, i.kind, i.location, m.status, m.invited_at FROM institution_members m "
        "JOIN institutions i ON i.id = m.institution_id "
        "WHERE m.doctor_id = ? AND m.status IN ('invited', 'active') AND i.status = 'approved' ORDER BY m.status DESC, i.name",
        (user["id"],),
    ).fetchall()
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


@bp.post("/api/doctor/institutions/<int:inst_id>/<action>")
@api_user("doctor")
def doctor_respond(user, inst_id, action):
    moves = {"accept": ("invited", "active", "member_joined"),
             "decline": ("invited", "declined", "member_declined"),
             "leave": ("active", "removed", "member_left")}
    if action not in moves:
        return fail("Not found.", 404)
    before, after, event = moves[action]
    con = db.get_db()
    inst = con.execute("SELECT owner_id, name FROM institutions WHERE id = ? AND status = 'approved'", (inst_id,)).fetchone()
    if not inst:
        return fail("Not found.", 404)
    cur = con.execute(
        "UPDATE institution_members SET status = ?, responded_at = ? WHERE institution_id = ? AND doctor_id = ? AND status = ?",
        (after, now_iso(), inst_id, user["id"], before),
    )
    con.commit()
    if cur.rowcount == 0:
        return fail("Not found.", 404)
    audit(event, user["id"], inst["owner_id"], inst["name"])
    return jsonify({"ok": True})


# ---------------- Admin review ----------------
@bp.get("/api/admin/institutions")
@api_user("admin")
def admin_list(user):
    status = request.args.get("status", "pending")
    if status not in ("pending", "approved", "rejected"):
        return fail("Unknown status.")
    pg = page_number()
    con = db.get_db()
    total = con.execute("SELECT COUNT(*) FROM institutions WHERE status = ?", (status,)).fetchone()[0]
    rows = con.execute(
        "SELECT i.*, u.name AS contact, u.email, u.patient_id AS account_id, "
        "(SELECT COUNT(*) FROM institution_members m WHERE m.institution_id = i.id AND m.status = 'active') AS doctors "
        "FROM institutions i JOIN users u ON u.id = i.owner_id WHERE i.status = ? ORDER BY i.submitted_at, i.id LIMIT ? OFFSET ?",
        (status, PAGE_SIZE, (pg - 1) * PAGE_SIZE),
    ).fetchall()
    items = [{**inst_json(r), "contact": r["contact"], "email": r["email"], "account_id": r["account_id"], "doctors": r["doctors"]}
             for r in rows]
    return jsonify({"ok": True, "items": items, "page": pg, "pages": max(1, -(-total // PAGE_SIZE)), "total": total})


@bp.post("/api/admin/institutions/<int:inst_id>/decision")
@api_user("admin")
def admin_decide(user, inst_id):
    p = request.get_json(silent=True) or {}
    decision = p.get("decision")
    reason = clean(p, "reason", 500)
    if decision not in ("approve", "reject"):
        return fail("Unknown decision.")
    if decision == "reject" and not reason:
        return fail("Please give a reason for rejecting.")
    con = db.get_db()
    inst = con.execute("SELECT owner_id FROM institutions WHERE id = ?", (inst_id,)).fetchone()
    if not inst:
        return fail("Institution not found.", 404)
    status = "approved" if decision == "approve" else "rejected"
    con.execute("UPDATE institutions SET status = ?, reject_reason = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?",
                (status, reason if status == "rejected" else "", user["id"], now_iso(), inst_id))
    con.commit()
    audit(f"institution_{status}", user["id"], inst["owner_id"], reason or None)
    return jsonify({"ok": True, "status": status})
