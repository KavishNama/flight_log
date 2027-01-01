from datetime import date, datetime
from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(256))
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    display_name: Mapped[str] = mapped_column(String(100), default="", server_default="")
    personnel_id: Mapped[str] = mapped_column(String(80), default="", server_default="")
    rank: Mapped[str] = mapped_column(String(80), default="", server_default="")
    posting: Mapped[str] = mapped_column(String(150), default="", server_default="")
    unit: Mapped[str] = mapped_column(String(100), default="", server_default="")
    qualifications: Mapped[str] = mapped_column(Text, default="", server_default="")
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    totp_secret: Mapped[str | None] = mapped_column(String(64), nullable=True)
    totp_pending_secret: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    entries: Mapped[list["FlightEntry"]] = relationship(
        back_populates="pilot_account", cascade="all, delete-orphan"
    )


class AuthSession(Base):
    __tablename__ = "auth_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    expires_at: Mapped[datetime] = mapped_column(DateTime, index=True)


class LoginThrottle(Base):
    __tablename__ = "login_throttles"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    failures: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class FlightEntry(Base):
    __tablename__ = "flight_entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    flight_date: Mapped[date] = mapped_column(Date)
    aircraft_type: Mapped[str] = mapped_column(String(80))
    aircraft_number: Mapped[str] = mapped_column(String(40), default="")
    pilot_name: Mapped[str] = mapped_column(String(100))
    co_pilot: Mapped[str] = mapped_column(String(100), default="")
    mission: Mapped[str] = mapped_column(String(120), default="")
    total_hours: Mapped[float] = mapped_column(Float, default=0)
    single_day: Mapped[float] = mapped_column(Float, default=0)
    single_night: Mapped[float] = mapped_column(Float, default=0)
    multi_day: Mapped[float] = mapped_column(Float, default=0)
    multi_night: Mapped[float] = mapped_column(Float, default=0)
    deck_landing_day: Mapped[float] = mapped_column(Float, default=0)
    deck_landing_night: Mapped[float] = mapped_column(Float, default=0)
    instrument_simulated: Mapped[float] = mapped_column(Float, default=0)
    instrument_actual: Mapped[float] = mapped_column(Float, default=0)
    landings_day: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    landings_night: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    instrument_approaches: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    status: Mapped[str] = mapped_column(String(24), default="approved", server_default="approved")
    review_comment: Mapped[str] = mapped_column(Text, default="", server_default="")
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    reviewed_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    pilot_account: Mapped[User] = relationship(back_populates="entries")


class AppSettings(Base):
    __tablename__ = "app_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    registration_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    approval_required: Mapped[bool] = mapped_column(Boolean, default=True)
    currency_window_days: Mapped[int] = mapped_column(Integer, default=90)
    min_total_hours: Mapped[float] = mapped_column(Float, default=0)
    min_night_hours: Mapped[float] = mapped_column(Float, default=0)
    min_instrument_hours: Mapped[float] = mapped_column(Float, default=0)
    min_landings: Mapped[int] = mapped_column(Integer, default=0)
    backup_retention_days: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_by: Mapped[int | None] = mapped_column(Integer, nullable=True)


class AuditEvent(Base):
    __tablename__ = "audit_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    actor_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    actor_username: Mapped[str] = mapped_column(String(40), default="system")
    action: Mapped[str] = mapped_column(String(40), index=True)
    entity_type: Mapped[str] = mapped_column(String(40), index=True)
    entity_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    details: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, index=True)


class FlightRevision(Base):
    __tablename__ = "flight_revisions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    entry_id: Mapped[int] = mapped_column(Integer, index=True)
    actor_id: Mapped[int] = mapped_column(Integer, index=True)
    actor_username: Mapped[str] = mapped_column(String(40))
    action: Mapped[str] = mapped_column(String(40))
    snapshot: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
