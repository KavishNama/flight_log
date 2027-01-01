from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class Credentials(BaseModel):
    username: str = Field(min_length=3, max_length=40, pattern=r"^[a-zA-Z0-9_.-]+$")
    password: str = Field(min_length=1, max_length=128)


class LoginCredentials(Credentials):
    otp: str | None = Field(default=None, pattern=r"^\d{6}$")


class NewAccountCredentials(Credentials):
    password: str = Field(min_length=12, max_length=128)


class UserOut(BaseModel):
    id: int
    username: str
    is_admin: bool
    is_active: bool
    display_name: str
    personnel_id: str
    rank: str
    posting: str
    unit: str
    qualifications: str
    mfa_enabled: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class FlightEntryInput(BaseModel):
    flight_date: date
    aircraft_type: str = Field(min_length=1, max_length=80)
    aircraft_number: str = Field(default="", max_length=40)
    pilot_name: str = Field(min_length=1, max_length=100)
    co_pilot: str = Field(default="", max_length=100)
    mission: str = Field(default="", max_length=120)
    total_hours: float = Field(ge=0, le=24)
    single_day: float = Field(default=0, ge=0, le=24)
    single_night: float = Field(default=0, ge=0, le=24)
    multi_day: float = Field(default=0, ge=0, le=24)
    multi_night: float = Field(default=0, ge=0, le=24)
    deck_landing_day: float = Field(default=0, ge=0, le=24)
    deck_landing_night: float = Field(default=0, ge=0, le=24)
    instrument_simulated: float = Field(default=0, ge=0, le=24)
    instrument_actual: float = Field(default=0, ge=0, le=24)
    landings_day: int = Field(default=0, ge=0, le=100)
    landings_night: int = Field(default=0, ge=0, le=100)
    instrument_approaches: int = Field(default=0, ge=0, le=100)

    @field_validator(
        "single_day", "single_night", "multi_day", "multi_night",
        "deck_landing_day", "deck_landing_night",
        "instrument_simulated", "instrument_actual",
    )
    @classmethod
    def subcategory_cannot_exceed_total(cls, value: float, info):
        total = info.data.get("total_hours")
        if total is not None and value > total:
            raise ValueError("A category cannot exceed total flight hours")
        return value


class FlightEntryOut(FlightEntryInput):
    id: int
    user_id: int
    username: str
    unit: str
    status: str
    review_comment: str
    submitted_at: datetime | None
    reviewed_at: datetime | None
    reviewed_by: int | None
    created_at: datetime


class FlightEntryUpdate(FlightEntryInput):
    correction_reason: str | None = Field(default=None, max_length=1000)


class PilotCreate(NewAccountCredentials):
    unit: str = Field(default="", max_length=100)


class AdminSettingsInput(BaseModel):
    registration_enabled: bool
    approval_required: bool
    currency_window_days: int = Field(ge=1, le=3650)
    min_total_hours: float = Field(ge=0, le=10000)
    min_night_hours: float = Field(ge=0, le=10000)
    min_instrument_hours: float = Field(ge=0, le=10000)
    min_landings: int = Field(ge=0, le=100000)
    backup_retention_days: int = Field(ge=0, le=3650)


class PilotProfileInput(BaseModel):
    unit: str = Field(default="", max_length=100)
    qualifications: str = Field(default="", max_length=4000)


class PilotSelfProfileInput(BaseModel):
    display_name: str = Field(default="", max_length=100)
    personnel_id: str = Field(default="", max_length=80)
    rank: str = Field(default="", max_length=80)
    posting: str = Field(default="", max_length=150)


class ReviewAction(BaseModel):
    comment: str = Field(min_length=3, max_length=1000)


class MfaCode(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")


class MfaDisable(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    code: str = Field(pattern=r"^\d{6}$")
