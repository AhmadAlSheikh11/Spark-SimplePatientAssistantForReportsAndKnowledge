# sharing.py: a patient lets a verified doctor see their record, for a limited time.
#
# Rules (checked on the server, every time):
# - only verified (approved) doctors can be chosen;
# - a grant lasts 7, 30 or 90 days and the patient can revoke it at any moment;
# - if the admin revokes a doctor's verification, all their grants stop working;
# - every grant, revoke and record view is written to the audit log, and the
#   patient can read that history.
from datetime import datetime, timedelta

from flask import Blueprint, jsonify, request

import db
from core import api_user, audit, fail, now_iso, page, page_user

bp = Blueprint("sharing", __name__)

GRANT_DAYS = {7, 30, 90}
DEFAULT_DAYS = 30
PAGE_SIZE = 20

# Actions shown in a patient's "who touched my record" history.
PATIENT_LOG_ACTIONS = ("access_granted", "access_revoked", "record_viewed", "file_viewed", "note_added")


def has_access(doctor_id: int, patient_id: int) -> bool:
    """The one place that decides whether a doctor may read a patient's record."""
    row = db.get_db().execute(
        "SELECT 1 FROM access_grants g JOIN doctor_profiles d ON d.user_id = g.doctor_id "
        "WHERE g.doctor_id = ? AND g.patient_id = ? AND g.revoked_at IS NULL "
        "AND g.expires_at > ? AND d.status = 'approved'",
        (doctor_id, patient_id, now_iso()),
    ).fetchone()
    return row is not None


def page_number() -> int:
    try:
        return max(1, int(request.args.get("page", 1)))
    except ValueError:
        return 1


def like_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def doctor_card(r) -> dict:
    return {"id": r["id"], "account_id": r["patient_id"], "name": r["name"], "specialty": r["specialty"],
            "location": r["location"], "workplace": r["workplace"], "years": r["years"]}


# ---------------- Pages ----------------
@bp.get("/sharing")
@page_user("patient")
def sharing_page():
    return page("sharing.html")


@bp.get("/sharing_ar")
@page_user("patient")
def sharing_page_ar():
    return page("sharing_ar.html")


# ---------------- API ----------------
@bp.get("/api/patient/doctors")
@api_user("patient")
def list_doctors(user):
    """Verified doctors only. No email or phone: patients see professional details."""
    q = (request.args.get("q") or "").strip()[:60]
    pg = page_number()
    where = "d.status = 'approved'"
    args: list = []
    if q:
        where += " AND (u.name LIKE ? ESCAPE '\\' OR d.specialty LIKE ? ESCAPE '\\' OR d.location LIKE ? ESCAPE '\\')"
        args += [f"%{like_escape(q)}%"] * 3
    con = db.get_db()
    total = con.execute(f"SELECT COUNT(*) FROM doctor_profiles d JOIN users u ON u.id = d.user_id WHERE {where}", args).fetchone()[0]
    rows = con.execute(
        f"SELECT u.id, u.patient_id, u.name, d.specialty, d.location, d.workplace, d.years "
        f"FROM doctor_profiles d JOIN users u ON u.id = d.user_id WHERE {where} "
        f"ORDER BY u.name COLLATE NOCASE, u.id LIMIT ? OFFSET ?",
        args + [PAGE_SIZE, (pg - 1) * PAGE_SIZE],
    ).fetchall()
    from institutions import doctor_institutions
    items = [{**doctor_card(r), "institutions": doctor_institutions(r["id"])} for r in rows]
    return jsonify({"ok": True, "items": items, "page": pg,
                    "pages": max(1, -(-total // PAGE_SIZE)), "total": total})


@bp.get("/api/patient/grants")
@api_user("patient")
def list_grants(user):
    rows = db.get_db().execute(
        "SELECT g.id AS grant_id, g.granted_at, g.expires_at, u.id, u.patient_id, u.name, "
        "d.specialty, d.location, d.workplace, d.years, d.status "
        "FROM access_grants g JOIN users u ON u.id = g.doctor_id JOIN doctor_profiles d ON d.user_id = g.doctor_id "
        "WHERE g.patient_id = ? AND g.revoked_at IS NULL AND g.expires_at > ? ORDER BY g.expires_at",
        (user["id"], now_iso()),
    ).fetchall()
    items = [{**doctor_card(r), "granted_at": r["granted_at"], "expires_at": r["expires_at"],
              "doctor_verified": r["status"] == "approved"} for r in rows]
    return jsonify({"ok": True, "items": items})


@bp.post("/api/patient/grants")
@api_user("patient")
def grant(user):
    p = request.get_json(silent=True) or {}
    try:
        doctor_id = int(p.get("doctor_id"))
        days = int(p.get("days", DEFAULT_DAYS))
    except (TypeError, ValueError):
        return fail("Doctor not found.", 404)
    if days not in GRANT_DAYS:
        return fail("Choose 7, 30 or 90 days.")
    con = db.get_db()
    ok = con.execute(
        "SELECT 1 FROM doctor_profiles WHERE user_id = ? AND status = 'approved'", (doctor_id,)
    ).fetchone()
    if not ok:
        return fail("Doctor not found.", 404)

    now = datetime.now()
    expires = (now + timedelta(days=days)).isoformat(timespec="seconds")
    # Close any older grant for this pair (expired or not), then open a fresh one: one transaction.
    con.execute("UPDATE access_grants SET revoked_at = ? WHERE patient_id = ? AND doctor_id = ? AND revoked_at IS NULL",
                (now_iso(), user["id"], doctor_id))
    con.execute("INSERT INTO access_grants (patient_id, doctor_id, granted_at, expires_at) VALUES (?, ?, ?, ?)",
                (user["id"], doctor_id, now_iso(), expires))
    con.commit()
    audit("access_granted", user["id"], doctor_id, f"{days} days")
    return jsonify({"ok": True, "expires_at": expires})


@bp.post("/api/patient/grants/<int:doctor_id>/revoke")
@api_user("patient")
def revoke(user, doctor_id):
    con = db.get_db()
    cur = con.execute(
        "UPDATE access_grants SET revoked_at = ? WHERE patient_id = ? AND doctor_id = ? AND revoked_at IS NULL",
        (now_iso(), user["id"], doctor_id),
    )
    con.commit()
    if cur.rowcount == 0:
        return fail("Nothing to revoke.", 404)
    audit("access_revoked", user["id"], doctor_id)
    return jsonify({"ok": True})


@bp.get("/api/patient/access-log")
@api_user("patient")
def access_log(user):
    """What happened to this patient's record: grants, revokes, and (from step 4) doctor views."""
    pg = page_number()
    marks = ",".join("?" * len(PATIENT_LOG_ACTIONS))
    where = (f"a.action IN ({marks}) AND ((a.actor_id = ? AND a.action IN ('access_granted','access_revoked')) "
             f"OR (a.target_id = ? AND a.actor_id != ?))")
    args = [*PATIENT_LOG_ACTIONS, user["id"], user["id"], user["id"]]
    con = db.get_db()
    total = con.execute(f"SELECT COUNT(*) FROM audit_log a WHERE {where}", args).fetchone()[0]
    rows = con.execute(
        "SELECT a.at, a.action, a.detail, CASE WHEN a.actor_id = ? THEN t.name ELSE u.name END AS doctor "
        f"FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id LEFT JOIN users t ON t.id = a.target_id "
        f"WHERE {where} ORDER BY a.id DESC LIMIT ? OFFSET ?",
        [user["id"], *args, PAGE_SIZE, (pg - 1) * PAGE_SIZE],
    ).fetchall()
    return jsonify({"ok": True, "items": [dict(r) for r in rows], "page": pg,
                    "pages": max(1, -(-total // PAGE_SIZE)), "total": total})
