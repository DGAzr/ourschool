# OurSchool - Homeschool Management System
# Copyright (C) 2025 Dustan Ashley
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

"""User schemas."""

from datetime import date, datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

from app.enums import UserRole

# Minimum password length enforced across create/change/reset flows.
MIN_PASSWORD_LENGTH = 10


def validate_password_strength(password: str) -> str:
    """Enforce a consistent password policy. Raises ValueError if too weak."""
    if password is None or len(password) < MIN_PASSWORD_LENGTH:
        raise ValueError(
            f"Password must be at least {MIN_PASSWORD_LENGTH} characters long."
        )
    has_letter = any(c.isalpha() for c in password)
    has_digit = any(c.isdigit() for c in password)
    if not (has_letter and has_digit):
        raise ValueError("Password must contain both letters and numbers.")
    return password


class UserBase(BaseModel):
    """Base schema for users."""

    email: str
    username: str
    first_name: str
    last_name: str
    role: UserRole
    student_ui_mode: Literal["regular", "simple"] = "regular"
    show_points: bool = True
    show_effort_signals: bool = True
    celebrate_completion: bool = True
    # Student-specific fields (only required for student users)
    parent_id: Optional[int] = None
    date_of_birth: Optional[date] = None
    grade_level: Optional[int] = Field(None, ge=0, le=12)


class UserCreate(UserBase):
    """Schema for creating users."""

    password: str

    @field_validator("password")
    @classmethod
    def _validate_password(cls, v: str) -> str:
        return validate_password_strength(v)


class UserUpdate(BaseModel):
    """Schema for updating users."""

    email: Optional[str] = None
    username: Optional[str] = None
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    is_active: Optional[bool] = None
    theme_preference: Optional[Literal["light", "dark", "system"]] = None
    student_ui_mode: Optional[Literal["regular", "simple"]] = None
    show_points: Optional[bool] = None
    show_effort_signals: Optional[bool] = None
    celebrate_completion: Optional[bool] = None
    # Student-specific fields
    parent_id: Optional[int] = None
    date_of_birth: Optional[date] = None
    grade_level: Optional[int] = Field(None, ge=0, le=12)


class User(UserBase):
    """Schema for users."""

    id: int
    is_active: bool
    must_change_password: bool = False
    mfa_enabled: bool = False
    theme_preference: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        """Pydantic configuration."""

        from_attributes = True


class SessionState(BaseModel):
    user: User
    is_guided: bool
    return_account_name: Optional[str] = None
    generation: int
    expires_at: Optional[datetime] = None


class SwitchToStudent(BaseModel):
    student_id: int = Field(gt=0)
    pin: str = Field(min_length=6, max_length=6, pattern=r"^[0-9]{6}$")


class ReturnToAdmin(BaseModel):
    pin: str = Field(min_length=6, max_length=6, pattern=r"^[0-9]{6}$")


class Token(BaseModel):
    """Schema for tokens."""

    access_token: str
    token_type: str
    session: SessionState


class LoginResult(BaseModel):
    """Result of a password login: either a full session, or an MFA challenge.

    When the account has TOTP enabled the password step does not issue a
    session; it returns ``mfa_required`` with a short-lived ``mfa_token`` that
    the second step (``/auth/login/mfa``) exchanges for a session.
    """

    mfa_required: bool = False
    mfa_token: Optional[str] = None
    access_token: Optional[str] = None
    token_type: Optional[str] = None
    session: Optional[SessionState] = None


class MfaLoginRequest(BaseModel):
    """Second login step: the challenge token plus a TOTP or recovery code."""

    mfa_token: str
    code: str = Field(min_length=1, max_length=32)


class MfaSetupResponse(BaseModel):
    """Enrollment material returned when a user begins TOTP setup."""

    secret: str
    otpauth_uri: str
    qr_svg: str


class MfaActivateRequest(BaseModel):
    code: str = Field(min_length=6, max_length=10)


class MfaDisableRequest(BaseModel):
    """Disable/regenerate re-auth: a current password or a live TOTP code."""

    password: Optional[str] = None
    code: Optional[str] = None


class RecoveryCodesResponse(BaseModel):
    recovery_codes: list[str]


class MfaStatus(BaseModel):
    mfa_enabled: bool
    recovery_codes_remaining: int


class TokenData(BaseModel):
    """Schema for token data."""

    username: Optional[str] = None
