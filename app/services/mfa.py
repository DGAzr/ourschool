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

"""TOTP two-factor auth: enrollment, verification and recovery codes.

Secrets live encrypted at rest (``app/core/crypto.py``); recovery codes are
stored only as bcrypt hashes. This module owns the RFC 6238 details and the
small amount of database work they imply, so the routers stay thin.
"""

import secrets
from datetime import datetime, timezone

import pyotp
import segno
from sqlalchemy.orm import Session

from app.core import crypto
from app.core.security import get_password_hash, verify_password
from app.models.user import User, UserRecoveryCode

ISSUER = "OurSchool"
RECOVERY_CODE_COUNT = 10
# ±1 step (30s) tolerance for clock drift between the server and the phone.
TOTP_VALID_WINDOW = 1


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


# --- Enrollment primitives --------------------------------------------------


def generate_secret() -> str:
    """A fresh base32 TOTP seed."""
    return pyotp.random_base32()


def provisioning_uri(secret: str, username: str) -> str:
    """The ``otpauth://`` URI an authenticator app scans."""
    return pyotp.TOTP(secret).provisioning_uri(name=username, issuer_name=ISSUER)


def qr_svg(uri: str) -> str:
    """Inline SVG for the provisioning URI (no external request, no raster).

    segno hard-codes width/height in module units and omits a viewBox, so the
    raw markup can't scale to its container. Swap in a viewBox and responsive
    sizing so the frontend can render it at any box size.
    """
    qr = segno.make(uri, error="m")
    width, height = qr.symbol_size(border=2)
    svg = qr.svg_inline(scale=1, border=2)
    return svg.replace(
        f'<svg width="{width}" height="{height}"',
        f'<svg viewBox="0 0 {width} {height}" width="100%" height="100%" '
        'preserveAspectRatio="xMidYMid meet"',
        1,
    )


def verify_totp(secret: str, code: str) -> bool:
    """True if *code* is valid for *secret* within the drift window."""
    code = (code or "").strip().replace(" ", "")
    if not code.isdigit():
        return False
    return pyotp.TOTP(secret).verify(code, valid_window=TOTP_VALID_WINDOW)


# --- Recovery codes ---------------------------------------------------------


def _new_recovery_code() -> str:
    """A human-transcribable single-use code, e.g. ``3f9a2-7c1b4``."""
    raw = secrets.token_hex(5)  # 10 hex chars
    return f"{raw[:5]}-{raw[5:]}"


def _normalize_recovery(code: str) -> str:
    return (code or "").strip().lower().replace(" ", "")


def replace_recovery_codes(db: Session, user: User) -> list[str]:
    """Delete any existing codes and issue a fresh batch (returned in clear)."""
    db.query(UserRecoveryCode).filter(UserRecoveryCode.user_id == user.id).delete(
        synchronize_session=False
    )
    plaintext = [_new_recovery_code() for _ in range(RECOVERY_CODE_COUNT)]
    for code in plaintext:
        db.add(
            UserRecoveryCode(
                user_id=user.id, code_hash=get_password_hash(_normalize_recovery(code))
            )
        )
    return plaintext


def consume_recovery_code(db: Session, user: User, code: str) -> bool:
    """Spend an unused recovery code; returns True and stamps it when matched."""
    candidate = _normalize_recovery(code)
    if not candidate:
        return False
    for row in (
        db.query(UserRecoveryCode)
        .filter(UserRecoveryCode.user_id == user.id, UserRecoveryCode.used_at.is_(None))
        .all()
    ):
        if verify_password(candidate, row.code_hash):
            row.used_at = _utcnow()
            return True
    return False


def unused_recovery_code_count(db: Session, user: User) -> int:
    return (
        db.query(UserRecoveryCode)
        .filter(UserRecoveryCode.user_id == user.id, UserRecoveryCode.used_at.is_(None))
        .count()
    )


# --- Lifecycle --------------------------------------------------------------


def begin_setup(db: Session, user: User) -> dict:
    """Stash a fresh (not-yet-active) secret and return enrollment material.

    ``mfa_enabled`` stays False until :func:`activate`, so an abandoned setup
    never gates the user's next login.
    """
    secret = generate_secret()
    user.totp_secret_encrypted = crypto.encrypt_secret(secret)
    uri = provisioning_uri(secret, user.username)
    return {"secret": secret, "otpauth_uri": uri, "qr_svg": qr_svg(uri)}


def activate(db: Session, user: User, code: str) -> list[str] | None:
    """Confirm the pending secret with *code*; on success enable MFA.

    Returns the fresh recovery codes, or None when the code is wrong or no
    setup is pending.
    """
    if not user.totp_secret_encrypted or user.mfa_enabled:
        return None
    try:
        secret = crypto.decrypt_secret(user.totp_secret_encrypted)
    except crypto.SecretDecryptError:
        return None
    if not verify_totp(secret, code):
        return None
    user.mfa_enabled = True
    user.mfa_enrolled_at = _utcnow()
    return replace_recovery_codes(db, user)


def disable(db: Session, user: User) -> None:
    """Turn MFA off and erase every secret and recovery code for the user."""
    user.mfa_enabled = False
    user.totp_secret_encrypted = None
    user.mfa_enrolled_at = None
    db.query(UserRecoveryCode).filter(UserRecoveryCode.user_id == user.id).delete(
        synchronize_session=False
    )


def verify_totp_only(user: User, code: str) -> bool:
    """Check a live TOTP code against the user's stored secret (no recovery).

    Used for re-authenticating a settings change (disable/regenerate) so those
    actions never consume a single-use recovery code.
    """
    if not user.totp_secret_encrypted:
        return False
    try:
        secret = crypto.decrypt_secret(user.totp_secret_encrypted)
    except crypto.SecretDecryptError:
        return False
    return verify_totp(secret, code)


def verify_login(db: Session, user: User, code: str) -> bool:
    """Check a login challenge: a live TOTP code, else a recovery code."""
    if not user.mfa_enabled or not user.totp_secret_encrypted:
        return False
    try:
        secret = crypto.decrypt_secret(user.totp_secret_encrypted)
    except crypto.SecretDecryptError:
        return False
    if verify_totp(secret, code):
        return True
    return consume_recovery_code(db, user, code)
