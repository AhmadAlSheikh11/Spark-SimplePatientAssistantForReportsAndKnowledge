# care.py: what a verified doctor can do with the records patients shared.
#
# Every endpoint checks sharing.has_access() for the exact patient, so a
# doctor cannot reach a record by guessing IDs. Doctors only read; the one
# thing they can write is a note, which is permanent and signed with their name.
from flask import Blueprint, jsonify, request

import db
from core import api_user, audit, clean, fail, now_iso
from sharing import has_access

bp = Blueprint("care", __name__)

PAGE_SIZE = 20
NOTE_MAX = 2000


def is_verified(doctor) -> bool:
    row = db.get_db().execute("SELECT status FROM doctor_profiles WHERE user_id = ?", (doctor["id"],)).fetchone()
    return bool(row) and row["status"] == "approved"


def notes_for(patient_id: int) -> list:
    rows = db.get_db().execute(
        "SELECT n.id, n.text, n.created_at, u.name AS doctor, d.specialty FROM doctor_notes n "
        "JOIN users u ON u.id = n.doctor_id LEFT JOIN doctor_profiles d ON d.user_id = n.doctor_id "
        "WHERE n.patient_id = ? ORDER BY n.id DESC",
        (patient_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def shared_patient(doctor, account_id: str):
    """The patient behind `account_id`, only if they granted this doctor access right now."""
    if not is_verified(doctor):
        return None
    pat = db.get_db().execute(
        "SELECT * FROM users WHERE patient_id = ? AND role = 'patient'", (account_id,)
    ).fetchone()
    if not pat or not has_access(doctor["id"], pat["id"]):
        return None
    return pat


@bp.get("/api/doctor/patients")
@api_user("doctor")
def my_patients(user):
    if not is_verified(user):
        return fail("Your account is not verified yet.", 403)
    try:
        pg = max(1, int(request.args.get("page", 1)))
    except ValueError:
        pg = 1
    con = db.get_db()
    now = now_iso()
    where = "g.doctor_id = ? AND g.revoked_at IS NULL AND g.expires_at > ?"
    total = con.execute(f"SELECT COUNT(*) FROM access_grants g WHERE {where}", (user["id"], now)).fetchone()[0]
    rows = con.execute(
        "SELECT u.patient_id AS account_id, u.name, g.granted_at, g.expires_at, r.updated_at, "
        "(SELECT COUNT(*) FROM files f WHERE f.user_id = u.id) AS files, "
        "(SELECT COUNT(*) FROM doctor_notes n WHERE n.patient_id = u.id) AS notes "
        f"FROM access_grants g JOIN users u ON u.id = g.patient_id LEFT JOIN records r ON r.user_id = u.id "
        f"WHERE {where} ORDER BY g.granted_at DESC LIMIT ? OFFSET ?",
        (user["id"], now, PAGE_SIZE, (pg - 1) * PAGE_SIZE),
    ).fetchall()
    return jsonify({"ok": True, "items": [dict(r) for r in rows], "page": pg,
                    "pages": max(1, -(-total // PAGE_SIZE)), "total": total})


@bp.get("/api/doctor/patients/<account_id>")
@api_user("doctor")
def patient_record(user, account_id):
    pat = shared_patient(user, account_id)
    if not pat:
        return fail("No access to this patient.", 404)  # same answer whether or not the patient exists
    con = db.get_db()
    rec = con.execute("SELECT symptoms, updated_at FROM records WHERE user_id = ?", (pat["id"],)).fetchone()
    files = con.execute("SELECT id, original, size, mime, created_at FROM files WHERE user_id = ? ORDER BY id",
                        (pat["id"],)).fetchall()
    grant = con.execute("SELECT expires_at FROM access_grants WHERE patient_id = ? AND doctor_id = ? AND revoked_at IS NULL",
                        (pat["id"], user["id"])).fetchone()
    audit("record_viewed", user["id"], pat["id"])
    return jsonify({"ok": True, "patient": {
        "account_id": pat["patient_id"], "name": pat["name"],
        "symptoms": rec["symptoms"] if rec else "", "updated_at": rec["updated_at"] if rec else "",
        "files": [{"id": f["id"], "original": f["original"], "size": f["size"], "type": f["mime"],
                   "created_at": f["created_at"], "url": f"/files/{f['id']}"} for f in files],
        "notes": notes_for(pat["id"]),
        "access_until": grant["expires_at"] if grant else "",
    }})


@bp.post("/api/doctor/patients/<account_id>/notes")
@api_user("doctor")
def add_note(user, account_id):
    pat = shared_patient(user, account_id)
    if not pat:
        return fail("No access to this patient.", 404)
    text = clean(request.get_json(silent=True) or {}, "text", NOTE_MAX + 1)
    if not text:
        return fail("Write the note first.")
    if len(text) > NOTE_MAX:
        return fail("Note is too long (max 2000 characters).")
    con = db.get_db()
    con.execute("INSERT INTO doctor_notes (patient_id, doctor_id, text, created_at) VALUES (?, ?, ?, ?)",
                (pat["id"], user["id"], text, now_iso()))
    con.commit()
    audit("note_added", user["id"], pat["id"])
    return jsonify({"ok": True, "notes": notes_for(pat["id"])})
