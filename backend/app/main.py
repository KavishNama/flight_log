import asyncio
import json
from contextlib import asynccontextmanager, suppress
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from .backup import BACKUP_DIR, create_backup, list_backups, prune_backups, restore_database
from .database import Base, SessionLocal, engine, migrate_legacy_sqlite
from .models import AppSettings, AuditEvent, AuthSession, FlightEntry, FlightRevision, LoginThrottle, User
from .schemas import (
    AdminSettingsInput,
    FlightEntryInput,
    FlightEntryOut,
    FlightEntryUpdate,
    LoginCredentials,
    MfaCode,
    MfaDisable,
    NewAccountCredentials,
    PilotCreate,
    PilotProfileInput,
    PilotSelfProfileInput,
    ReviewAction,
    UserOut,
)
from .security import (
    hash_password,
    new_totp_secret,
    new_session_token,
    token_digest,
    totp_uri,
    valid_password,
    verify_totp,
    verify_password,
)


def initialize_database() -> None:
    Base.metadata.create_all(bind=engine)
    migrate_legacy_sqlite()
    with SessionLocal() as db:
        if not db.get(AppSettings, 1):
            db.add(AppSettings(id=1))
            db.commit()


def audit(
    db: Session,
    actor: User | None,
    action: str,
    entity_type: str,
    entity_id: int | None,
    details: dict | None = None,
) -> None:
    db.add(
        AuditEvent(
            actor_id=actor.id if actor else None,
            actor_username=actor.username if actor else "system",
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details=json.dumps(details or {}, sort_keys=True),
        )
    )


def entry_snapshot(entry: FlightEntry) -> str:
    values = {}
    for column in FlightEntry.__table__.columns:
        value = getattr(entry, column.name)
        values[column.name] = value.isoformat() if hasattr(value, "isoformat") else value
    return json.dumps(values, sort_keys=True)


def revise(db: Session, entry: FlightEntry, actor: User, action: str) -> None:
    db.add(
        FlightRevision(
            entry_id=entry.id,
            actor_id=actor.id,
            actor_username=actor.username,
            action=action,
            snapshot=entry_snapshot(entry),
        )
    )


def app_settings(db: Session) -> AppSettings:
    settings = db.get(AppSettings, 1)
    if not settings:
        settings = AppSettings(id=1)
        db.add(settings)
        db.commit()
        db.refresh(settings)
    return settings


def settings_output(settings: AppSettings) -> dict:
    return {
        "registration_enabled": settings.registration_enabled,
        "approval_required": settings.approval_required,
        "currency_window_days": settings.currency_window_days,
        "min_total_hours": settings.min_total_hours,
        "min_night_hours": settings.min_night_hours,
        "min_instrument_hours": settings.min_instrument_hours,
        "min_landings": settings.min_landings,
        "backup_retention_days": settings.backup_retention_days,
        "updated_at": settings.updated_at,
    }


def entry_output(entry: FlightEntry) -> FlightEntryOut:
    return FlightEntryOut(
        **{field: getattr(entry, field) for field in FlightEntryInput.model_fields},
        id=entry.id,
        user_id=entry.user_id,
        username=entry.pilot_account.username,
        unit=entry.pilot_account.unit,
        status=entry.status,
        review_comment=entry.review_comment,
        submitted_at=entry.submitted_at,
        reviewed_at=entry.reviewed_at,
        reviewed_by=entry.reviewed_by,
        created_at=entry.created_at,
    )


async def scheduled_backups() -> None:
    while True:
        try:
            await asyncio.to_thread(create_backup, "scheduled")
            with SessionLocal() as db:
                retention_days = app_settings(db).backup_retention_days
            await asyncio.to_thread(prune_backups, retention_days)
        except Exception:
            # Keep the API available; backup failures are visible in the backup endpoint logs.
            import logging

            logging.getLogger(__name__).exception("Scheduled local database backup failed")
        await asyncio.sleep(24 * 60 * 60)


@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize_database()
    backup_task = asyncio.create_task(scheduled_backups())
    try:
        yield
    finally:
        backup_task.cancel()
        with suppress(asyncio.CancelledError):
            await backup_task


app = FastAPI(
    title="Flight Hours Ledger",
    version="1.0.0",
    lifespan=lifespan,
    max_body_size=2_000_000_000,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


DbSession = Annotated[Session, Depends(get_db)]


def current_user(
    authorization: Annotated[str | None, Header()] = None,
    db: Session = Depends(get_db),
) -> User:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Please sign in")
    token = authorization.removeprefix("Bearer ").strip()
    auth_session = db.scalar(
        select(AuthSession).where(
            AuthSession.token_hash == token_digest(token),
            AuthSession.expires_at > datetime.utcnow(),
        )
    )
    user = db.get(User, auth_session.user_id) if auth_session else None
    if not user or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired. Please sign in again.")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def require_admin(user: User) -> None:
    if not user.is_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Administrator access required")


def create_session(user: User, db: Session) -> str:
    token = new_session_token()
    db.add(
        AuthSession(
            token_hash=token_digest(token),
            user_id=user.id,
            expires_at=datetime.utcnow() + timedelta(hours=12),
        )
    )
    db.commit()
    return token


def active_entry(db: Session, entry_id: int) -> FlightEntry:
    entry = db.get(FlightEntry, entry_id)
    if not entry or entry.deleted_at is not None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Flight entry not found")
    return entry


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/auth/policy")
def auth_policy(db: DbSession):
    settings = app_settings(db)
    return {"registration_enabled": settings.registration_enabled}


@app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register(credentials: NewAccountCredentials, db: DbSession):
    settings = app_settings(db)
    if not settings.registration_enabled:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Pilot self-registration is currently disabled")
    if not valid_password(credentials.password):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Password must be at least 12 characters and include uppercase, lowercase, a number, and a special character.",
        )
    username = credentials.username.strip().lower()
    if db.scalar(select(User).where(User.username == username)):
        raise HTTPException(status.HTTP_409_CONFLICT, "That username is already taken")
    user = User(username=username, password_hash=hash_password(credentials.password))
    db.add(user)
    db.flush()
    audit(db, user, "account_created", "pilot", user.id)
    db.commit()
    db.refresh(user)
    return {"token": create_session(user, db), "user": UserOut.model_validate(user)}


@app.post("/api/auth/login")
def login(credentials: LoginCredentials, request: Request, db: DbSession):
    throttle_key = token_digest(
        f"{credentials.username.strip().lower()}:{request.client.host if request.client else 'unknown'}"
    )
    now = datetime.utcnow()
    throttle = db.get(LoginThrottle, throttle_key)
    if throttle and throttle.locked_until and throttle.locked_until > now:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect username or password")
    user = db.scalar(select(User).where(User.username == credentials.username.strip().lower()))
    if not user or not user.is_active or not verify_password(credentials.password, user.password_hash):
        if throttle is None:
            throttle = LoginThrottle(key=throttle_key, failures=0)
            db.add(throttle)
        throttle.failures += 1
        if throttle.failures >= 5:
            throttle.locked_until = now + timedelta(minutes=15)
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect username or password")
    if user.mfa_enabled:
        if not credentials.otp:
            raise HTTPException(status.HTTP_428_PRECONDITION_REQUIRED, "Authenticator code required")
        if not user.totp_secret or not verify_totp(user.totp_secret, credentials.otp):
            if throttle is None:
                throttle = LoginThrottle(key=throttle_key, failures=0)
                db.add(throttle)
            throttle.failures += 1
            if throttle.failures >= 5:
                throttle.locked_until = now + timedelta(minutes=15)
            db.commit()
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect username or password")
    if throttle:
        db.delete(throttle)
    audit(db, user, "sign_in", "account", user.id)
    db.commit()
    return {"token": create_session(user, db), "user": UserOut.model_validate(user)}


@app.post("/api/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(user: CurrentUser, db: DbSession, authorization: Annotated[str, Header()]):
    token = authorization.removeprefix("Bearer ").strip()
    auth_session = db.scalar(select(AuthSession).where(AuthSession.token_hash == token_digest(token)))
    if auth_session:
        db.delete(auth_session)
    audit(db, user, "sign_out", "account", user.id)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/api/auth/me", response_model=UserOut)
def me(user: CurrentUser):
    return user


@app.put("/api/account/profile", response_model=UserOut)
def update_account_profile(profile: PilotSelfProfileInput, user: CurrentUser, db: DbSession):
    values = {
        "display_name": profile.display_name.strip(),
        "personnel_id": profile.personnel_id.strip(),
        "rank": profile.rank.strip(),
        "posting": profile.posting.strip(),
    }
    changed_fields = [
        name for name, value in values.items() if getattr(user, name) != value
    ]
    for name, value in values.items():
        setattr(user, name, value)
    if changed_fields:
        audit(
            db, user, "account_profile_updated", "account", user.id,
            {"changed_fields": changed_fields},
        )
        db.commit()
        db.refresh(user)
    return user


@app.get("/api/auth/mfa/status")
def mfa_status(user: CurrentUser):
    return {"enabled": user.mfa_enabled}


@app.post("/api/auth/mfa/setup")
def mfa_setup(user: CurrentUser, db: DbSession):
    secret = new_totp_secret()
    user.totp_pending_secret = secret
    audit(db, user, "mfa_setup_started", "account", user.id)
    db.commit()
    return {"secret": secret, "otpauth_uri": totp_uri(secret, user.username)}


@app.post("/api/auth/mfa/enable")
def mfa_enable(code: MfaCode, user: CurrentUser, db: DbSession):
    if not user.totp_pending_secret or not verify_totp(user.totp_pending_secret, code.code):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Authenticator code did not match")
    user.totp_secret = user.totp_pending_secret
    user.totp_pending_secret = None
    user.mfa_enabled = True
    audit(db, user, "mfa_enabled", "account", user.id)
    db.commit()
    return {"enabled": True}


@app.post("/api/auth/mfa/disable")
def mfa_disable(data: MfaDisable, user: CurrentUser, db: DbSession):
    if not verify_password(data.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect password or authenticator code")
    if not user.totp_secret or not verify_totp(user.totp_secret, data.code):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect password or authenticator code")
    user.totp_secret = None
    user.totp_pending_secret = None
    user.mfa_enabled = False
    audit(db, user, "mfa_disabled", "account", user.id)
    db.commit()
    return {"enabled": False}


@app.get("/api/pilots/me/currency")
def pilot_currency(user: CurrentUser, db: DbSession):
    settings = app_settings(db)
    cutoff = date.today() - timedelta(days=settings.currency_window_days)
    entries = db.scalars(
        select(FlightEntry).where(
            FlightEntry.user_id == user.id,
            FlightEntry.status == "approved",
            FlightEntry.deleted_at.is_(None),
            FlightEntry.flight_date >= cutoff,
        )
    ).all()
    totals = {
        "total_hours": round(sum(item.total_hours for item in entries), 1),
        "night_hours": round(
            sum(item.single_night + item.multi_night for item in entries), 1
        ),
        "instrument_hours": round(
            sum(item.instrument_simulated + item.instrument_actual for item in entries), 1
        ),
        "landings": sum(item.landings_day + item.landings_night for item in entries),
    }
    criteria = [
        ("Flight hours", totals["total_hours"], settings.min_total_hours),
        ("Night hours", totals["night_hours"], settings.min_night_hours),
        ("Instrument hours", totals["instrument_hours"], settings.min_instrument_hours),
        ("Landings", totals["landings"], settings.min_landings),
    ]
    return {
        "window_days": settings.currency_window_days,
        "from_date": cutoff,
        "to_date": date.today(),
        "totals": totals,
        "checks": [
            {"label": label, "actual": actual, "minimum": required,
             "configured": required > 0, "met": required == 0 or actual >= required}
            for label, actual, required in criteria
        ],
    }


@app.get("/api/entries", response_model=list[FlightEntryOut])
def list_entries(user: CurrentUser, db: DbSession):
    query = select(FlightEntry).where(FlightEntry.deleted_at.is_(None)).order_by(
        FlightEntry.flight_date.desc(), FlightEntry.id.desc()
    )
    if not user.is_admin:
        query = query.where(FlightEntry.user_id == user.id)
    return [entry_output(entry) for entry in db.scalars(query).all()]


@app.post("/api/entries", response_model=FlightEntryOut, status_code=status.HTTP_201_CREATED)
def create_entry(data: FlightEntryInput, user: CurrentUser, db: DbSession):
    if user.is_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Administrators cannot create pilot flight entries")
    entry = FlightEntry(**data.model_dump(), user_id=user.id, status="draft")
    db.add(entry)
    db.flush()
    revise(db, entry, user, "created")
    audit(db, user, "flight_created", "flight_entry", entry.id, {"status": entry.status})
    db.commit()
    db.refresh(entry)
    return entry_output(entry)


@app.put("/api/entries/{entry_id}", response_model=FlightEntryOut)
def update_entry(entry_id: int, data: FlightEntryUpdate, user: CurrentUser, db: DbSession):
    entry = active_entry(db, entry_id)
    if not user.is_admin and entry.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Flight entry not found")
    was_approved = entry.status == "approved"
    if was_approved and len((data.correction_reason or "").strip()) < 3:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "A correction reason of at least 3 characters is required for an approved record.",
        )
    old_status = entry.status
    revise(db, entry, user, "correction_requested" if was_approved else "updated")
    for field, value in data.model_dump(exclude={"correction_reason"}).items():
        setattr(entry, field, value)
    if was_approved:
        entry.status = "correction_pending"
        entry.review_comment = data.correction_reason.strip()
        entry.submitted_at = datetime.utcnow()
        entry.reviewed_at = None
        entry.reviewed_by = None
    elif not user.is_admin:
        entry.status = "draft"
        entry.review_comment = ""
        entry.submitted_at = None
        entry.reviewed_at = None
        entry.reviewed_by = None
    audit(
        db, user, "flight_updated", "flight_entry", entry.id,
        {"from_status": old_status, "to_status": entry.status,
         "reason": data.correction_reason or ""},
    )
    db.commit()
    db.refresh(entry)
    return entry_output(entry)


@app.post("/api/entries/{entry_id}/submit", response_model=FlightEntryOut)
def submit_entry(entry_id: int, user: CurrentUser, db: DbSession):
    entry = active_entry(db, entry_id)
    if user.is_admin or entry.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Flight entry not found")
    if entry.status not in {"draft", "needs_changes"}:
        raise HTTPException(status.HTTP_409_CONFLICT, "This record is not ready for submission")
    settings = app_settings(db)
    entry.status = "submitted" if settings.approval_required else "approved"
    entry.submitted_at = datetime.utcnow()
    entry.review_comment = ""
    if not settings.approval_required:
        entry.reviewed_at = datetime.utcnow()
        entry.reviewed_by = None
    audit(db, user, "flight_submitted", "flight_entry", entry.id, {"status": entry.status})
    db.commit()
    db.refresh(entry)
    return entry_output(entry)


@app.delete("/api/entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry(entry_id: int, user: CurrentUser, db: DbSession):
    entry = active_entry(db, entry_id)
    if not user.is_admin and entry.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Flight entry not found")
    revise(db, entry, user, "archived")
    entry.deleted_at = datetime.utcnow()
    entry.status = "archived"
    audit(db, user, "flight_archived", "flight_entry", entry.id)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/api/admin/summary")
def admin_summary(user: CurrentUser, db: DbSession):
    require_admin(user)
    pilots = db.scalars(
        select(User).where(User.is_admin.is_(False)).order_by(User.username)
    ).all()
    entries = db.scalars(
        select(FlightEntry).where(FlightEntry.deleted_at.is_(None))
    ).all()
    approved = [entry for entry in entries if entry.status == "approved"]
    today = date.today()
    return {
        "pilots": [UserOut.model_validate(pilot) for pilot in pilots],
        "pilot_count": len([pilot for pilot in pilots if pilot.is_active]),
        "entry_count": len(entries),
        "pending_count": sum(entry.status in {"submitted", "correction_pending"} for entry in entries),
        "approved_count": len(approved),
        "total_hours": round(sum(entry.total_hours for entry in approved), 1),
        "month_hours": round(
            sum(entry.total_hours for entry in approved
                if entry.flight_date.year == today.year and entry.flight_date.month == today.month),
            1,
        ),
    }


@app.get("/api/admin/review", response_model=list[FlightEntryOut])
def review_queue(user: CurrentUser, db: DbSession):
    require_admin(user)
    entries = db.scalars(
        select(FlightEntry).where(
            FlightEntry.deleted_at.is_(None),
            FlightEntry.status.in_(("submitted", "correction_pending")),
        ).order_by(FlightEntry.submitted_at, FlightEntry.id)
    ).all()
    return [entry_output(entry) for entry in entries]


def review_entry(entry_id: int, decision: str, action: ReviewAction, user: User, db: Session):
    require_admin(user)
    comment = action.comment.strip()
    if len(comment) < 3:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "A review comment of at least 3 non-space characters is required.",
        )
    entry = active_entry(db, entry_id)
    if entry.status not in {"submitted", "correction_pending"}:
        raise HTTPException(status.HTTP_409_CONFLICT, "Flight entry is not awaiting review")
    previous = entry.status
    revise(db, entry, user, f"review_{decision}")
    entry.status = "approved" if decision == "approve" else "needs_changes"
    entry.review_comment = comment
    entry.reviewed_at = datetime.utcnow()
    entry.reviewed_by = user.id
    audit(
        db, user, f"flight_{decision}d" if decision == "approve" else "flight_returned",
        "flight_entry", entry.id,         {"from_status": previous, "comment": comment},
    )
    db.commit()
    db.refresh(entry)
    return entry_output(entry)


@app.post("/api/admin/entries/{entry_id}/approve", response_model=FlightEntryOut)
def approve_entry(entry_id: int, action: ReviewAction, user: CurrentUser, db: DbSession):
    return review_entry(entry_id, "approve", action, user, db)


@app.post("/api/admin/entries/{entry_id}/return", response_model=FlightEntryOut)
def return_entry(entry_id: int, action: ReviewAction, user: CurrentUser, db: DbSession):
    return review_entry(entry_id, "return", action, user, db)


@app.get("/api/admin/settings")
def get_admin_settings(user: CurrentUser, db: DbSession):
    require_admin(user)
    return settings_output(app_settings(db))


@app.put("/api/admin/settings")
def update_admin_settings(data: AdminSettingsInput, user: CurrentUser, db: DbSession):
    require_admin(user)
    settings = app_settings(db)
    for name, value in data.model_dump().items():
        setattr(settings, name, value)
    settings.updated_at = datetime.utcnow()
    settings.updated_by = user.id
    audit(db, user, "settings_updated", "app_settings", settings.id, data.model_dump())
    db.commit()
    return settings_output(settings)


@app.get("/api/admin/pilots/{pilot_id}/revisions")
def pilot_revisions(pilot_id: int, user: CurrentUser, db: DbSession):
    require_admin(user)
    pilot = db.get(User, pilot_id)
    if not pilot or pilot.is_admin:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pilot not found")
    rows = db.execute(
        select(FlightRevision, FlightEntry.flight_date, FlightEntry.aircraft_type)
        .join(FlightEntry, FlightRevision.entry_id == FlightEntry.id)
        .where(FlightEntry.user_id == pilot_id)
        .order_by(FlightRevision.created_at.desc())
        .limit(500)
    ).all()
    return [
        {
            "id": revision.id, "entry_id": revision.entry_id,
            "actor_username": revision.actor_username, "action": revision.action,
            "snapshot": json.loads(revision.snapshot),
            "flight_date": flight_date, "aircraft_type": aircraft_type,
            "created_at": revision.created_at,
        }
        for revision, flight_date, aircraft_type in rows
    ]


@app.get("/api/admin/audit")
def audit_log(
    user: CurrentUser,
    db: DbSession,
    limit: int = 100,
    offset: int = 0,
):
    require_admin(user)
    if not 1 <= limit <= 500 or offset < 0:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Invalid audit pagination")
    events = db.scalars(
        select(AuditEvent).order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc())
        .offset(offset).limit(limit)
    ).all()
    return [
        {
            "id": item.id, "actor": item.actor_username, "action": item.action,
            "entity_type": item.entity_type, "entity_id": item.entity_id,
            "details": json.loads(item.details), "created_at": item.created_at,
        }
        for item in events
    ]


@app.post("/api/admin/pilots", status_code=status.HTTP_201_CREATED, response_model=UserOut)
def admin_create_pilot(credentials: PilotCreate, user: CurrentUser, db: DbSession):
    require_admin(user)
    if not valid_password(credentials.password):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Password must be at least 12 characters and include uppercase, lowercase, a number, and a special character.",
        )
    username = credentials.username.strip().lower()
    if db.scalar(select(User).where(User.username == username)):
        raise HTTPException(status.HTTP_409_CONFLICT, "That username is already taken")
    pilot = User(
        username=username,
        password_hash=hash_password(credentials.password),
        unit=credentials.unit.strip(),
    )
    db.add(pilot)
    db.flush()
    audit(db, user, "pilot_created", "pilot", pilot.id, {"username": username, "unit": pilot.unit})
    db.commit()
    db.refresh(pilot)
    return pilot


@app.put("/api/admin/pilots/{pilot_id}", response_model=UserOut)
def admin_update_pilot(pilot_id: int, profile: PilotProfileInput, user: CurrentUser, db: DbSession):
    require_admin(user)
    pilot = db.get(User, pilot_id)
    if not pilot or pilot.is_admin:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pilot not found")
    before = {"unit": pilot.unit, "qualifications": pilot.qualifications}
    pilot.unit = profile.unit.strip()
    pilot.qualifications = profile.qualifications.strip()
    audit(db, user, "pilot_profile_updated", "pilot", pilot.id, {"before": before})
    db.commit()
    db.refresh(pilot)
    return pilot


@app.patch("/api/admin/pilots/{pilot_id}/active", response_model=UserOut)
def admin_set_pilot_active(pilot_id: int, active: bool, user: CurrentUser, db: DbSession):
    require_admin(user)
    pilot = db.get(User, pilot_id)
    if not pilot or pilot.is_admin:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pilot not found")
    pilot.is_active = active
    if not active:
        db.query(AuthSession).filter(AuthSession.user_id == pilot.id).delete()
    audit(db, user, "pilot_activated" if active else "pilot_deactivated", "pilot", pilot.id)
    db.commit()
    db.refresh(pilot)
    return pilot


@app.delete("/api/admin/pilots/{pilot_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_pilot(pilot_id: int, user: CurrentUser, db: DbSession):
    admin_set_pilot_active(pilot_id, False, user, db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/api/admin/backups")
def get_backups(user: CurrentUser):
    require_admin(user)
    return list_backups()


@app.post("/api/admin/backups")
def make_backup(user: CurrentUser, db: DbSession):
    require_admin(user)
    backup = create_backup("manual")
    audit(db, user, "backup_created", "backup", None, {"name": backup["name"]})
    db.commit()
    return backup


@app.get("/api/admin/backups/{name}")
def download_backup(name: str, user: CurrentUser):
    require_admin(user)
    if Path(name).name != name or not name.endswith(".sqlite3"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Backup not found")
    path = BACKUP_DIR / name
    if not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Backup not found")
    return FileResponse(path, filename=name, media_type="application/octet-stream")


@app.post("/api/admin/backups/restore")
async def restore_backup(request: Request, user: CurrentUser, db: DbSession):
    require_admin(user)
    payload = await request.body()
    if not payload or len(payload) > 2_000_000_000:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Backup file is empty or too large")
    actor_id = user.id
    actor_username = user.username
    db.rollback()
    db.close()
    engine.dispose()
    try:
        restored = restore_database(payload, actor_id, actor_username)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    return {"status": "restored", "safety_backup": restored["safety_backup"]}
