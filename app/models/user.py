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

"""User models."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    Column,
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    String,
)
from sqlalchemy.orm import relationship

from app.core.database import Base
from app.enums import UserRole


class User(Base):
    """User model."""

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "student_ui_mode IN ('regular', 'simple')", name="ck_student_ui_mode"
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    external_id = Column(
        String(36), unique=True, nullable=False, default=lambda: str(uuid.uuid4())
    )
    email = Column(String, unique=True, index=True, nullable=False)
    username = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=False)
    first_name = Column(String, nullable=False)
    last_name = Column(String, nullable=False)
    role = Column(
        Enum(UserRole, values_callable=lambda obj: [e.value for e in obj]),
        nullable=False,
    )
    is_active = Column(Boolean, default=True)

    # Student-specific fields (only populated for student users)
    parent_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    date_of_birth = Column(Date, nullable=True)
    grade_level = Column(Integer, nullable=True)

    # Forces a password change on next login (seeded default credentials,
    # admin-issued temporary passwords).
    must_change_password = Column(Boolean, default=False, nullable=False)

    # TOTP two-factor auth. ``totp_secret_encrypted`` holds the Fernet-encrypted
    # base32 seed (app/core/crypto.py); it is written during setup while
    # ``mfa_enabled`` is still False, then confirmed. Once enabled, a password
    # login yields only a short-lived challenge until a valid code is supplied.
    # Like ``hashed_password`` these are credentials: they are never exported in
    # the JSON backup, so a restored user re-enrolls (same as password reset).
    mfa_enabled = Column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    totp_secret_encrypted = Column(String, nullable=True)
    mfa_enrolled_at = Column(DateTime(timezone=True), nullable=True)

    # UI theme preference ("light" | "dark" | "system"); NULL means the
    # client falls back to its locally stored preference.
    theme_preference = Column(String(10), nullable=True)
    student_ui_mode = Column(
        String(10), nullable=False, default="regular", server_default="regular"
    )
    show_points = Column(Boolean, nullable=False, default=True, server_default="true")
    show_effort_signals = Column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    celebrate_completion = Column(
        Boolean, nullable=False, default=True, server_default="true"
    )

    created_at = Column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    # Relationships for parent role (when this user is an admin managing students)
    # This user manages students (one-to-many: one parent manages many students)
    managed_students = relationship(
        "User",
        back_populates="parent",
        foreign_keys="User.parent_id",
        cascade="all, delete-orphan",
    )
    # This user has a parent (many-to-one: many students have one parent)
    parent = relationship(
        "User",
        back_populates="managed_students",
        foreign_keys=[parent_id],
        remote_side=[id],
    )

    # Direct relationships to academic records (for student users)
    attendance_records = relationship(
        "AttendanceRecord", back_populates="student", cascade="all, delete-orphan"
    )
    assigned_assignments = relationship(
        "StudentAssignment",
        foreign_keys="StudentAssignment.student_id",
        back_populates="student",
        cascade="all, delete-orphan",
    )

    # Journal entries (for student users)
    journal_entries = relationship(
        "JournalEntry",
        back_populates="student",
        foreign_keys="JournalEntry.student_id",
        cascade="all, delete-orphan",
    )

    # Lesson planning relationships removed - using direct assignment system

    # Points system relationships (for student users)
    student_points = relationship(
        "StudentPoints",
        back_populates="student",
        uselist=False,
        cascade="all, delete-orphan",
    )
    point_transactions = relationship(
        "PointTransaction",
        foreign_keys="PointTransaction.student_id",
        back_populates="student",
        cascade="all, delete-orphan",
    )

    # Single-use TOTP recovery codes (hashed); deleted with the user.
    recovery_codes = relationship(
        "UserRecoveryCode",
        back_populates="user",
        cascade="all, delete-orphan",
    )


class UserRecoveryCode(Base):
    """A single-use MFA recovery code, stored only as a bcrypt hash.

    Issued in a batch when TOTP is activated (and on regenerate); ``used_at``
    is stamped the first time a code authenticates a login, after which it can
    never be reused. Like other credentials these are excluded from the JSON
    backup.
    """

    __tablename__ = "user_recovery_codes"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    code_hash = Column(String, nullable=False)
    used_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    user = relationship("User", back_populates="recovery_codes")
