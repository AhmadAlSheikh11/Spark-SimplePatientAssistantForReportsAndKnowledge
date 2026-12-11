# manage.py: server-side admin commands (never exposed on the website).
#
# On the server:
#   docker exec -it spark python /app/manage.py create-admin
#   docker exec -it spark python /app/manage.py list-admins
#   docker exec -it spark python /app/manage.py ai-budget              (show budget and spending)
#   docker exec -it spark python /app/manage.py ai-budget add 5        (after buying $5 of credit)
#   docker exec -it spark python /app/manage.py ai-budget set 5
#   docker exec -it spark python /app/manage.py grant-plus <account-id> <days>
#   docker exec -it spark python /app/manage.py revoke-plus <account-id>
import getpass
from datetime import datetime, timedelta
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


def ai_budget(action="show", amount=None):
    """The AI budget is money the owner chose to spend. It never refills by itself."""
    con = connect()
    row = con.execute("SELECT value FROM app_settings WHERE key = 'ai_budget_usd'").fetchone()
    budget = float(row[0]) if row else 0.0
    spent = con.execute("SELECT COALESCE(SUM(cost_usd), 0) FROM ai_usage").fetchone()[0]
    if action in ("set", "add"):
        try:
            value = float(amount)
        except (TypeError, ValueError):
            sys.exit("Give an amount in US dollars, for example: ai-budget add 5")
        if value < 0 or value > 1000:
            sys.exit("Amount must be between 0 and 1000.")
        budget = value if action == "set" else budget + value
        con.execute("INSERT INTO app_settings (key, value) VALUES ('ai_budget_usd', ?) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value", (str(round(budget, 4)),))
        con.execute("INSERT INTO audit_log (at, actor_id, action, target_id, ip, detail) VALUES (?, NULL, 'ai_budget_changed', NULL, 'server', ?)",
                    (now_iso(), f"{action} {value} -> {budget}"))
        con.commit()
    elif action != "show":
        sys.exit("Usage: ai-budget [show | set <usd> | add <usd>]")
    left = max(0.0, budget - spent)
    print(f"AI budget: ${budget:.2f}   spent: ${spent:.4f}   left: ${left:.4f}")
    if budget and spent >= budget:
        print("The budget is used up: patients get the fallback answer until you add more.")


def find_patient(con, account_id):
    row = con.execute("SELECT id, name, role FROM users WHERE patient_id = ?", (account_id,)).fetchone()
    if not row or row[2] != "patient":
        sys.exit("No patient has this account ID.")
    return row


def grant_plus(account_id=None, days=None):
    if not account_id or not (days or "").isdigit() or not 1 <= int(days) <= 400:
        sys.exit("Usage: grant-plus <account-id> <days 1-400>")
    con = connect()
    uid, name, _ = find_patient(con, account_id)
    current = con.execute("SELECT plus_until FROM users WHERE id = ?", (uid,)).fetchone()[0]
    start = max(datetime.now(), datetime.fromisoformat(current)) if current else datetime.now()
    until = (start + timedelta(days=int(days))).isoformat(timespec="seconds")
    con.execute("UPDATE users SET plus_until = ? WHERE id = ?", (until, uid))
    con.execute("INSERT INTO audit_log (at, actor_id, action, target_id, ip, detail) VALUES (?, NULL, 'plus_granted', ?, 'server', ?)",
                (now_iso(), uid, f"{days} days, until {until}"))
    con.commit()
    print(f"{name} ({account_id}) has Plus until {until}.")


def revoke_plus(account_id=None):
    if not account_id:
        sys.exit("Usage: revoke-plus <account-id>")
    con = connect()
    uid, name, _ = find_patient(con, account_id)
    con.execute("UPDATE users SET plus_until = NULL WHERE id = ?", (uid,))
    con.execute("INSERT INTO audit_log (at, actor_id, action, target_id, ip, detail) VALUES (?, NULL, 'plus_revoked', ?, 'server', NULL)",
                (now_iso(), uid))
    con.commit()
    print(f"{name} ({account_id}) is back on the free plan.")


COMMANDS = {"create-admin": create_admin, "list-admins": list_admins, "ai-budget": ai_budget,
            "grant-plus": grant_plus, "revoke-plus": revoke_plus}

if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in COMMANDS:
        sys.exit("Usage: python manage.py " + " | ".join(COMMANDS))
    try:
        COMMANDS[sys.argv[1]](*sys.argv[2:])
    except TypeError:
        sys.exit("Wrong arguments. See the usage at the top of manage.py.")
