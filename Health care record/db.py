# db.py: SQLite storage for SPARK, with numbered migrations.
#
# Each migration runs once, inside a transaction, in order. The database
# remembers the last one applied in PRAGMA user_version. To change the schema,
# append a new entry to MIGRATIONS; never edit one that has been deployed.
import sqlite3
from pathlib import Path

from flask import g

MIGRATIONS = [
    # 1: accounts, records, uploaded files (phase 1)
    """
    CREATE TABLE IF NOT EXISTS users (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id     TEXT NOT NULL UNIQUE,          -- 8-digit ID shown to the user
        name           TEXT NOT NULL,
        email          TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash  TEXT NOT NULL,
        plan           TEXT NOT NULL DEFAULT 'free',
        role           TEXT NOT NULL DEFAULT 'patient',
        failed_logins  INTEGER NOT NULL DEFAULT 0,
        locked_until   TEXT,
        created_at     TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS records (
        user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        symptoms    TEXT NOT NULL DEFAULT '',
        updated_at  TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS files (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        original     TEXT NOT NULL,
        stored_name  TEXT NOT NULL,
        size         INTEGER NOT NULL,
        mime         TEXT NOT NULL DEFAULT '',
        created_at   TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_files_user ON files(user_id)
    """,
    # 2: audit log (append-only), session versions, role index (phase 2 foundation)
    """
    CREATE TABLE audit_log (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        at          TEXT NOT NULL,
        actor_id    INTEGER,                 -- who did it (NULL = anonymous)
        action      TEXT NOT NULL,           -- e.g. login, login_failed, file_download
        target_id   INTEGER,                 -- whose data it touched
        ip          TEXT,
        detail      TEXT
    );
    CREATE INDEX idx_audit_actor ON audit_log(actor_id, at);
    CREATE INDEX idx_audit_target ON audit_log(target_id, at);
    CREATE INDEX idx_audit_ip_action ON audit_log(ip, action, at);
    CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log
        BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
    CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log
        BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
    ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1;
    CREATE INDEX idx_users_role ON users(role)
    """,
    # 3: doctor verification profiles (phase 2, step 2)
    """
    CREATE TABLE doctor_profiles (
        user_id        INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        phone          TEXT NOT NULL,
        license_no     TEXT NOT NULL,
        authority      TEXT NOT NULL,
        location       TEXT NOT NULL,
        specialty      TEXT NOT NULL,
        years          INTEGER NOT NULL,
        workplace      TEXT NOT NULL DEFAULT '',
        note           TEXT NOT NULL DEFAULT '',
        status         TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'approved', 'rejected')),
        reject_reason  TEXT NOT NULL DEFAULT '',
        submitted_at   TEXT NOT NULL,
        reviewed_by    INTEGER REFERENCES users(id),
        reviewed_at    TEXT
    );
    CREATE INDEX idx_doctor_status ON doctor_profiles(status, submitted_at)
    """,
    # 4: patient -> doctor access grants (phase 2, step 3). Rows are never deleted:
    # revoking sets revoked_at, so the history stays.
    """
    CREATE TABLE access_grants (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        doctor_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        granted_at  TEXT NOT NULL,
        expires_at  TEXT NOT NULL,
        revoked_at  TEXT
    );
    CREATE UNIQUE INDEX idx_grants_open ON access_grants(patient_id, doctor_id) WHERE revoked_at IS NULL;
    CREATE INDEX idx_grants_doctor ON access_grants(doctor_id, revoked_at, expires_at);
    CREATE INDEX idx_grants_patient ON access_grants(patient_id, granted_at)
    """,
    # 5: doctor notes on a patient's record (phase 2, step 4). Medical notes are
    # permanent: they can be added, never edited or deleted.
    """
    CREATE TABLE doctor_notes (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        doctor_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        text        TEXT NOT NULL,
        created_at  TEXT NOT NULL
    );
    CREATE INDEX idx_notes_patient ON doctor_notes(patient_id, id);
    CREATE TRIGGER notes_no_update BEFORE UPDATE ON doctor_notes
        BEGIN SELECT RAISE(ABORT, 'doctor_notes are permanent'); END
    """,
    # 6: institutions and their doctors (phase 2, step 5). A doctor joins only
    # by accepting an invitation; membership rows keep their history.
    """
    CREATE TABLE institutions (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id       INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        name           TEXT NOT NULL,
        kind           TEXT NOT NULL CHECK (kind IN ('hospital', 'clinic', 'lab', 'center')),
        location       TEXT NOT NULL,
        phone          TEXT NOT NULL,
        registration   TEXT NOT NULL,
        status         TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'approved', 'rejected')),
        reject_reason  TEXT NOT NULL DEFAULT '',
        submitted_at   TEXT NOT NULL,
        reviewed_by    INTEGER REFERENCES users(id),
        reviewed_at    TEXT
    );
    CREATE INDEX idx_inst_status ON institutions(status, submitted_at);
    CREATE TABLE institution_members (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        institution_id  INTEGER NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
        doctor_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status          TEXT NOT NULL CHECK (status IN ('invited', 'active', 'declined', 'removed')),
        invited_at      TEXT NOT NULL,
        responded_at    TEXT
    );
    CREATE UNIQUE INDEX idx_members_open ON institution_members(institution_id, doctor_id)
        WHERE status IN ('invited', 'active');
    CREATE INDEX idx_members_doctor ON institution_members(doctor_id, status)
    """,
    # 7: AI assistant (phase 3): conversations, token usage, paid plan, budget.
    # ai_usage has no foreign key on purpose: deleting a conversation (or later
    # an account) must not give back tokens or hide money already spent.
    """
    ALTER TABLE users ADD COLUMN plus_until TEXT;
    ALTER TABLE users ADD COLUMN ai_record_consent INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE ai_conversations (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title       TEXT NOT NULL,
        lang        TEXT NOT NULL DEFAULT 'en',
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
    );
    CREATE INDEX idx_aiconv_user ON ai_conversations(user_id, updated_at);
    CREATE TABLE ai_messages (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id  INTEGER NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
        role             TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
        content          TEXT NOT NULL,
        source           TEXT NOT NULL DEFAULT 'user'
                         CHECK (source IN ('user', 'ai', 'fallback', 'interrupted')),
        emergency        INTEGER NOT NULL DEFAULT 0,
        created_at       TEXT NOT NULL
    );
    CREATE INDEX idx_aimsg_conv ON ai_messages(conversation_id, id);
    CREATE TABLE ai_usage (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id        INTEGER NOT NULL,
        day            TEXT NOT NULL,
        input_tokens   INTEGER NOT NULL,
        output_tokens  INTEGER NOT NULL,
        cost_usd       REAL NOT NULL,
        model          TEXT NOT NULL,
        at             TEXT NOT NULL
    );
    CREATE INDEX idx_aiusage_user_day ON ai_usage(user_id, day);
    CREATE TABLE app_settings (
        key    TEXT PRIMARY KEY,
        value  TEXT NOT NULL
    )
    """,
    # 8: answers can be "offtopic" (the assistant only talks about health).
    # SQLite cannot change a CHECK rule, so the table is rebuilt with its rows.
    """
    CREATE TABLE ai_messages_new (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id  INTEGER NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
        role             TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
        content          TEXT NOT NULL,
        source           TEXT NOT NULL DEFAULT 'user'
                         CHECK (source IN ('user', 'ai', 'fallback', 'interrupted', 'offtopic')),
        emergency        INTEGER NOT NULL DEFAULT 0,
        created_at       TEXT NOT NULL
    );
    INSERT INTO ai_messages_new (id, conversation_id, role, content, source, emergency, created_at)
        SELECT id, conversation_id, role, content, source, emergency, created_at FROM ai_messages;
    DROP TABLE ai_messages;
    ALTER TABLE ai_messages_new RENAME TO ai_messages;
    CREATE INDEX idx_aimsg_conv ON ai_messages(conversation_id, id)
    """,
    # 9: fingerprint of each uploaded file, so the same file cannot be stored twice
    """
    ALTER TABLE files ADD COLUMN sha256 TEXT;
    CREATE INDEX idx_files_user_hash ON files(user_id, sha256)
    """,
]

_db_path: Path | None = None


def _statements(sql: str):
    """Split a migration into statements, keeping trigger bodies whole."""
    out, buf = [], []
    for line in sql.strip().splitlines():
        buf.append(line)
        joined = "\n".join(buf).strip()
        if joined.endswith(";") and sqlite3.complete_statement(joined):
            out.append(joined)
            buf = []
    rest = "\n".join(buf).strip()
    if rest:
        out.append(rest)
    return out


def migrate(db_path: Path) -> int:
    """Apply pending migrations. Safe to call from several workers at once."""
    con = sqlite3.connect(db_path, timeout=30, isolation_level=None)
    try:
        con.execute("PRAGMA journal_mode=WAL")
        while True:
            con.execute("BEGIN IMMEDIATE")  # one writer at a time
            version = con.execute("PRAGMA user_version").fetchone()[0]
            if version >= len(MIGRATIONS):
                con.execute("COMMIT")
                return version
            try:
                for stmt in _statements(MIGRATIONS[version]):
                    con.execute(stmt)
                con.execute(f"PRAGMA user_version = {version + 1}")
                con.execute("COMMIT")
            except Exception:
                con.execute("ROLLBACK")
                raise
    finally:
        con.close()


def schema_version() -> int:
    return get_db().execute("PRAGMA user_version").fetchone()[0]


def init_app(app, db_path: Path):
    """Create/upgrade the database, and close connections after each request."""
    global _db_path
    _db_path = db_path
    db_path.parent.mkdir(parents=True, exist_ok=True)
    migrate(db_path)
    app.teardown_appcontext(_close)


def get_db() -> sqlite3.Connection:
    if "db" not in g:
        con = sqlite3.connect(_db_path, timeout=10)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA foreign_keys=ON")
        g.db = con
    return g.db


def _close(_exc=None):
    con = g.pop("db", None)
    if con is not None:
        con.close()
