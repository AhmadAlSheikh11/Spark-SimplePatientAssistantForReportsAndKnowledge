"""End-to-end checks for accounts and private records.

Run from the repo root:
    .venv\\Scripts\\python.exe tests\\test_app.py
Uses a temporary data folder, so it never touches real data.
"""
import io
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
os.environ["SPARK_DATA_DIR"] = tempfile.mkdtemp(prefix="spark-test-")
os.environ.setdefault("FLASK_SECRET_KEY", "test-secret")
sys.path.insert(0, str(ROOT / "Health care record"))

from server import app  # noqa: E402

results = []


def check(name, cond):
    results.append((bool(cond), name))


def main():
    a, b, anon = app.test_client(), app.test_client(), app.test_client()

    # Pages and API need login
    r = anon.get("/record")
    check("record page redirects anon to login", r.status_code == 302 and "/auth_patient?mode=login" in r.location)
    check("API needs login", anon.get("/api/record").status_code == 401)
    check("home page public", anon.get("/").status_code == 200)

    # Sign up
    check("short password rejected", a.post("/api/auth/signup", json={"name": "A", "email": "a@x.com", "password": "short"}).status_code == 400)
    check("bad email rejected", a.post("/api/auth/signup", json={"name": "A", "email": "nope", "password": "longpassword"}).status_code == 400)
    r = a.post("/api/auth/signup", json={"name": "Alice", "email": "Alice@X.com", "password": "alicepass123"})
    ua = r.get_json()["user"]
    check("signup works + 8-digit id", r.status_code == 200 and len(ua["patient_id"]) == 8)
    check("duplicate email rejected (any case)", b.post("/api/auth/signup", json={"name": "X", "email": "alice@x.com", "password": "whatever123"}).status_code == 409)
    ub = b.post("/api/auth/signup", json={"name": "Bob", "email": "bob@x.com", "password": "bobpass1234"}).get_json()["user"]
    check("second user gets a different id", ua["patient_id"] != ub["patient_id"])
    check("record page loads when signed in", a.get("/record").status_code == 200)

    # Records are private
    a.post("/api/record/symptoms", json={"symptoms": "alice headache"})
    b.post("/api/record/symptoms", json={"symptoms": "bob cough"})
    check("alice sees her symptoms", a.get("/api/record").get_json()["record"]["symptoms"] == "alice headache")
    check("bob sees his symptoms", b.get("/api/record").get_json()["record"]["symptoms"] == "bob cough")

    # Uploads are private
    r = a.post("/api/record/upload", data={"files": (io.BytesIO(b"PDFDATA"), "report.pdf")}, content_type="multipart/form-data")
    files = r.get_json()["record"]["files"]
    fid = files[0]["id"]
    check("upload saved", r.status_code == 200 and files[0]["original"] == "report.pdf")
    check("owner can download file", a.get(f"/files/{fid}").data == b"PDFDATA")
    check("other user cannot download file", b.get(f"/files/{fid}").status_code == 404)
    check("anon cannot download file", anon.get(f"/files/{fid}").status_code in (302, 401))
    check("bad file type rejected", a.post("/api/record/upload", data={"files": (io.BytesIO(b"x"), "evil.exe")}, content_type="multipart/form-data").status_code == 400)
    check("old id-based API gone", anon.get(f"/api/record/{ua['patient_id']}").status_code in (404, 405))
    check("old /uploads route gone", anon.get(f"/uploads/{ua['patient_id']}/record.json").status_code == 404)

    # AI
    check("AI answers when signed in", "Initial guidance" in a.post("/api/ask", json={"message": "headache"}).get_json()["answer"])
    check("AI answers in Arabic when asked", "إرشاد أولي" in a.post("/api/ask", json={"message": "صداع", "lang": "ar"}).get_json()["answer"])
    check("AI needs login", anon.post("/api/ask", json={"message": "hi"}).status_code == 401)

    # Login, logout, lockout
    a.post("/api/auth/logout")
    check("logged out -> 401", a.get("/api/record").status_code == 401)
    check("wrong password rejected", a.post("/api/auth/login", json={"email": "alice@x.com", "password": "wrong"}).status_code == 401)
    check("login works (any email case)", a.post("/api/auth/login", json={"email": "ALICE@x.com", "password": "alicepass123"}).status_code == 200)
    check("data still there after login", a.get("/api/record").get_json()["record"]["symptoms"] == "alice headache")
    for _ in range(5):
        anon.post("/api/auth/login", json={"email": "bob@x.com", "password": "bad"})
    check("locked after 5 failures", anon.post("/api/auth/login", json={"email": "bob@x.com", "password": "bobpass1234"}).status_code == 429)
    check("me endpoint", a.get("/api/auth/me").get_json()["user"]["email"] == "alice@x.com")
    public = ["/", "/ar", "/auth_patient", "/auth_doctor", "/auth_institution", "/auth_patient_ar",
              "/auth_doctor_ar", "/auth_institution_ar", "/pain_3d", "/pain_3d_ar", "/Style/main.js", "/Style/main.css"]
    check("public pages load (EN + AR)", all(anon.get(u).status_code == 200 for u in public))
    r = anon.get("/record_ar")
    check("Arabic record page sends anon to Arabic login", r.status_code == 302 and r.location.startswith("/auth_patient_ar?mode=login"))
    check("Arabic AI page needs login", anon.get("/med_search_ar").status_code == 302)
    check("record_ar loads when signed in", a.get("/record_ar").status_code == 200)

    # ---- Phase 2 foundation: health, headers, CSRF, audit, sessions, roles, migrations ----
    import sqlite3
    import db as dbmod
    dbfile = Path(os.environ["SPARK_DATA_DIR"]) / "spark.db"
    sql = sqlite3.connect(dbfile)

    h = anon.get("/healthz").get_json()
    check("healthz ok + latest schema", h["ok"] and h["schema"] == len(dbmod.MIGRATIONS))
    hd = anon.get("/").headers
    check("security headers set", "frame-ancestors 'none'" in hd.get("Content-Security-Policy", "")
          and hd.get("X-Frame-Options") == "DENY" and hd.get("X-Content-Type-Options") == "nosniff")
    check("private API responses not cached", a.get("/api/record").headers.get("Cache-Control") == "no-store")
    r = a.post("/api/record/symptoms", json={"symptoms": "evil"}, headers={"Origin": "https://evil.example"})
    check("cross-site POST blocked (CSRF)", r.status_code == 403)
    check("cross-site POST did not change data", a.get("/api/record").get_json()["record"]["symptoms"] == "alice headache")
    r = a.post("/api/record/symptoms", json={"symptoms": "alice headache"}, headers={"Origin": "http://localhost"})
    check("same-site POST allowed", r.status_code == 200)

    actions = {row[0] for row in sql.execute("SELECT action FROM audit_log")}
    check("audit log records sign-ups, logins, failures, files",
          {"signup", "login", "login_failed", "account_locked", "logout", "file_upload", "file_download"} <= actions)
    try:
        sql.execute("UPDATE audit_log SET action = 'x'"); sql.commit(); ok = False
    except sqlite3.DatabaseError:
        ok = True
    try:
        sql.execute("DELETE FROM audit_log"); sql.commit()
    except sqlite3.DatabaseError:
        ok = ok and True
    else:
        ok = False
    check("audit log cannot be edited or deleted", ok)

    sql.execute("UPDATE users SET session_version = session_version + 1 WHERE email = 'alice@x.com'"); sql.commit()
    check("bumping session_version signs the user out everywhere", a.get("/api/record").status_code == 401)

    c = app.test_client()
    c.post("/api/auth/signup", json={"name": "Dr C", "email": "c@x.com", "password": "cpassword12"})
    sql.execute("UPDATE users SET role = 'doctor' WHERE email = 'c@x.com'"); sql.commit()
    c.post("/api/auth/login", json={"email": "c@x.com", "password": "cpassword12"})
    check("non-patient role denied patient API (403)", c.get("/api/record").status_code == 403)
    check("non-patient role sent away from patient page", c.get("/record").status_code == 302 and c.get("/record").location == "/")

    check("migrations are idempotent", dbmod.migrate(dbfile) == len(dbmod.MIGRATIONS))
    old = Path(tempfile.mkdtemp()) / "old.db"
    o = sqlite3.connect(old)
    o.executescript(dbmod.MIGRATIONS[0] + ";")
    o.execute("INSERT INTO users (patient_id, name, email, password_hash, created_at) VALUES ('12345678','Old','old@x.com','h','2026-01-01')")
    o.commit(); o.close()
    dbmod.migrate(old)
    o = sqlite3.connect(old)
    row = o.execute("SELECT name, session_version FROM users").fetchone()
    check("phase-1 database upgrades and keeps its data", row == ("Old", 1) and o.execute("PRAGMA user_version").fetchone()[0] == len(dbmod.MIGRATIONS))
    o.close()

    # Per-IP limits (last: they block this test IP)
    for i in range(5):
        app.test_client().post("/api/auth/signup", json={"name": "S", "email": f"s{i}@x.com", "password": "spassword12"})
    check("too many sign-ups from one IP -> 429",
          app.test_client().post("/api/auth/signup", json={"name": "S", "email": "s9@x.com", "password": "spassword12"}).status_code == 429)
    for i in range(20):
        anon.post("/api/auth/login", json={"email": f"nobody{i}@x.com", "password": "bad"})
    check("too many failed logins from one IP -> 429 for any account",
          app.test_client().post("/api/auth/login", json={"email": "c@x.com", "password": "cpassword12"}).status_code == 429)

    for ok, name in results:
        print(("PASS  " if ok else "FAIL  ") + name)
    passed = sum(ok for ok, _ in results)
    print(f"{passed} / {len(results)} passed")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
