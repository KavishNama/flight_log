import os
from pathlib import Path

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker


DATABASE_URL = os.getenv(
    "DATABASE_URL",
    f"sqlite:///{Path(__file__).resolve().parents[1] / 'flying_hours.db'}",
)
engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},
)
if DATABASE_URL.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def set_sqlite_safety_pragmas(connection, _):
        cursor = connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=FULL")
        cursor.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def migrate_legacy_sqlite() -> None:
    if not DATABASE_URL.startswith("sqlite"):
        return
    columns_to_add = {
        "users": {
            "is_active": "BOOLEAN NOT NULL DEFAULT 1",
            "display_name": "VARCHAR(100) NOT NULL DEFAULT ''",
            "personnel_id": "VARCHAR(80) NOT NULL DEFAULT ''",
            "rank": "VARCHAR(80) NOT NULL DEFAULT ''",
            "posting": "VARCHAR(150) NOT NULL DEFAULT ''",
            "unit": "VARCHAR(100) NOT NULL DEFAULT ''",
            "qualifications": "TEXT NOT NULL DEFAULT ''",
            "mfa_enabled": "BOOLEAN NOT NULL DEFAULT 0",
            "totp_secret": "VARCHAR(64)",
            "totp_pending_secret": "VARCHAR(64)",
        },
        "flight_entries": {
            "landings_day": "INTEGER NOT NULL DEFAULT 0",
            "landings_night": "INTEGER NOT NULL DEFAULT 0",
            "instrument_approaches": "INTEGER NOT NULL DEFAULT 0",
            "status": "VARCHAR(24) NOT NULL DEFAULT 'approved'",
            "review_comment": "TEXT NOT NULL DEFAULT ''",
            "submitted_at": "DATETIME",
            "reviewed_at": "DATETIME",
            "reviewed_by": "INTEGER",
            "deleted_at": "DATETIME",
        },
    }
    with engine.begin() as connection:
        for table_name, columns in columns_to_add.items():
            if not inspect(connection).has_table(table_name):
                continue
            existing = {column["name"] for column in inspect(connection).get_columns(table_name)}
            for name, declaration in columns.items():
                if name not in existing:
                    connection.execute(text(f'ALTER TABLE "{table_name}" ADD COLUMN "{name}" {declaration}'))
