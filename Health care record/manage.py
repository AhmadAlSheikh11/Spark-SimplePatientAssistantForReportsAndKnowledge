# manage.py: server-side admin commands (never exposed on the website).
#
# On the server:
#   docker exec -it spark python /app/manage.py create-admin
#   docker exec -it spark python /app/manage.py list-admins
import getpass
import os
import sqlite3
import sys
from pathlib import Path

from werkzeug.security import generate_password_hash

sys.path.insert(0, str(Path(__file__).resolve().parent))
import db  # noqa: E402
from core import EMAIL_RE, now_iso  # noqa: E402
import secrets  # noqa: E402

DB_PATH = Path(os.getenv("SPARK_DATA_DIR", Path(__file__).resolve().parent.parent / "data")) / "spark.db"


def connect():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    db.migrate(DB_PATH)
    con = sqlite3.connect(DB_PATH)
    con.execute("PRAGMA foreign_keys=ON")
    return con


def new_account_id(con):
    while True:
        pid = str(secrets.randbelow(90_000_000) + 10_000_000)
        if not con.execute("SELECT 1 FROM users WHERE patient_id = ?", (pid,)).fetchone():
            return pid


def create_admin():
    con = connect()
    name = input("Admin name: ").strip()
    email = input("Admin email: ").strip().lower()
    if not name or not EMAIL_RE.match(email):
        sys.exit("Name and a valid email are required.")
    if con.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
        sys.exit("An account with this email already exists. Use a different email for the admin.")
    pw = getpass.getpass("Password (at least 12 characters, not shown): ")
    if len(pw) < 12:
        sys.exit("Password too short.")
    if getpass.getpass("Repeat password: ") != pw:
        sys.exit("Passwords do not match.")
    now = now_iso()
    cur = con.execute(
        "INSERT INTO users (patient_id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'admin', ?)",
        (new_account_id(con), name, email, generate_password_hash(pw), now),
    )
    con.execute("INSERT INTO audit_log (at, actor_id, action, target_id, ip, detail) VALUES (?, NULL, 'admin_created', ?, 'server', ?)",
                (now, cur.lastrowid, email))
    con.commit()
    print(f"Admin created: {email}. Sign in at /auth_patient?mode=login&next=/admin")


def list_admins():
    con = connect()
    for row in con.execute("SELECT patient_id, name, email, created_at FROM users WHERE role = 'admin'"):
        print(*row, sep="  |  ")


COMMANDS = {"create-admin": create_admin, "list-admins": list_admins}

if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in COMMANDS:
        sys.exit("Usage: python manage.py " + " | ".join(COMMANDS))
    COMMANDS[sys.argv[1]]()
