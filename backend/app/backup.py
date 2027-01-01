import json
import os
import sqlite3
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy.engine import make_url

from .database import DATABASE_URL


DATABASE_PATH = Path(make_url(DATABASE_URL).database or "").expanduser()
if not DATABASE_PATH.is_absolute():
    DATABASE_PATH = Path.cwd() / DATABASE_PATH
BACKUP_DIR = Path(os.getenv("FLIGHT_LEDGER_BACKUP_DIR", Path(__file__).resolve().parents[1] / "backups"))
REQUIRED_TABLES = {
    "users", "auth_sessions", "login_throttles", "flight_entries", "app_settings",
    "audit_events", "flight_revisions",
}


def _ensure_sqlite_file() -> Path:
    if not DATABASE_URL.startswith("sqlite") or str(DATABASE_PATH) in {"", ":memory:"}:
        raise RuntimeError("Local database backups require a file-backed SQLite database")
    if not DATABASE_PATH.is_file():
        raise FileNotFoundError(f"Local database does not exist: {DATABASE_PATH}")
    BACKUP_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(BACKUP_DIR, 0o700)
    return DATABASE_PATH


def create_backup(kind: str) -> dict:
    database_path = _ensure_sqlite_file()
    now = datetime.now(timezone.utc)
    name = f"flight-ledger-{now.strftime('%Y%m%dT%H%M%S%fZ')}-{kind}.sqlite3"
    destination = BACKUP_DIR / name
    with tempfile.NamedTemporaryFile(dir=BACKUP_DIR, suffix=".tmp", delete=False) as temp:
        temp_path = Path(temp.name)
    try:
        with sqlite3.connect(database_path) as source, sqlite3.connect(temp_path) as target:
            source.backup(target)
            result = target.execute("PRAGMA integrity_check").fetchone()
            if not result or result[0] != "ok":
                raise RuntimeError("SQLite integrity check failed for the generated backup")
        os.chmod(temp_path, 0o600)
        os.replace(temp_path, destination)
    finally:
        temp_path.unlink(missing_ok=True)
    return {
        "name": name,
        "created_at": now.isoformat(),
        "size_bytes": destination.stat().st_size,
        "kind": kind,
    }


def list_backups() -> list[dict]:
    if not BACKUP_DIR.exists():
        return []
    results = []
    for path in sorted(BACKUP_DIR.glob("flight-ledger-*.sqlite3"), reverse=True):
        stat = path.stat()
        results.append({
            "name": path.name,
            "created_at": datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat(),
            "size_bytes": stat.st_size,
            "kind": "scheduled" if "-scheduled." in path.name else "manual",
        })
    return results


def prune_backups(retention_days: int) -> int:
    if retention_days <= 0 or not BACKUP_DIR.exists():
        return 0
    cutoff = datetime.now(timezone.utc).timestamp() - retention_days * 86400
    deleted = 0
    for path in BACKUP_DIR.glob("flight-ledger-*.sqlite3"):
        if path.stat().st_mtime < cutoff:
            path.unlink()
            deleted += 1
    return deleted


def restore_database(payload: bytes, actor_id: int, actor_username: str) -> dict:
    database_path = _ensure_sqlite_file()
    with tempfile.NamedTemporaryFile(dir=database_path.parent, suffix=".sqlite3", delete=False) as temp:
        temp_path = Path(temp.name)
        temp.write(payload)
        temp.flush()
        os.fsync(temp.fileno())
    try:
        try:
            with sqlite3.connect(f"file:{temp_path}?mode=ro", uri=True) as candidate:
                candidate.execute("PRAGMA trusted_schema=OFF")
                integrity = candidate.execute("PRAGMA integrity_check").fetchone()
                table_names = {
                    row[0] for row in candidate.execute(
                        "SELECT name FROM sqlite_master WHERE type='table'"
                    )
                }
                if not integrity or integrity[0] != "ok":
                    raise ValueError("The uploaded SQLite file failed its integrity check")
                if not REQUIRED_TABLES.issubset(table_names):
                    raise ValueError("The uploaded file is not a Flight Hours Ledger backup")
        except sqlite3.DatabaseError as exc:
            raise ValueError("The uploaded file is not a valid SQLite database") from exc

        safety_backup = create_backup("pre-restore")
        with sqlite3.connect(temp_path) as restored:
            restored.execute("DELETE FROM auth_sessions")
            restored.execute(
                "INSERT INTO audit_events "
                "(actor_id, actor_username, action, entity_type, entity_id, details, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                (
                    actor_id,
                    actor_username,
                    "backup_restored",
                    "database",
                    None,
                    json.dumps({"safety_backup": safety_backup["name"]}),
                    datetime.utcnow().isoformat(),
                ),
            )
            restored.commit()
        os.chmod(temp_path, 0o600)
        with sqlite3.connect(temp_path) as restored, sqlite3.connect(database_path) as live:
            restored.backup(live)
            live.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        return {"safety_backup": safety_backup["name"]}
    finally:
        temp_path.unlink(missing_ok=True)
