"""TOTP two-factor auth: enrollment, two-step login, recovery, admin reset.

The test database persists across the session, so these tests never enroll the
shared ``admin`` account (that would leave the ``admin_token`` fixture facing an
MFA challenge). Each MFA subject is a fresh student from ``student_factory``.
"""

import pyotp

from app.routers import auth as auth_module
from app.schemas.backup import UserBackup

STUDENT_PASSWORD = "studentpass123"


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


def _enroll(client, headers):
    """Run setup + activate; return (secret, recovery_codes)."""
    r = client.post("/api/auth/mfa/setup", headers=headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["otpauth_uri"].startswith("otpauth://totp/")
    assert body["qr_svg"].lstrip().startswith("<svg")
    secret = body["secret"]
    r = client.post(
        "/api/auth/mfa/activate",
        json={"code": pyotp.TOTP(secret).now()},
        headers=headers,
    )
    assert r.status_code == 200, r.text
    codes = r.json()["recovery_codes"]
    assert len(codes) == 10
    return secret, codes


def _password_login(client, username, password=STUDENT_PASSWORD):
    return client.post(
        "/api/auth/login", data={"username": username, "password": password}
    ).json()


def test_setup_activate_then_login_requires_a_code(client, student_factory):
    student, headers = student_factory()
    secret, _ = _enroll(client, headers)

    status = client.get("/api/auth/mfa/status", headers=headers).json()
    assert status == {"mfa_enabled": True, "recovery_codes_remaining": 10}

    # Password alone no longer yields a session.
    body = _password_login(client, student["username"])
    assert body["mfa_required"] is True
    assert body["access_token"] is None
    assert body["session"] is None

    # The challenge + a live code completes the login.
    r2 = client.post(
        "/api/auth/login/mfa",
        json={"mfa_token": body["mfa_token"], "code": pyotp.TOTP(secret).now()},
    )
    assert r2.status_code == 200, r2.text
    token = r2.json()["access_token"]
    assert client.get("/api/auth/session", headers=_auth(token)).status_code == 200


def test_wrong_code_is_rejected(client, student_factory):
    student, headers = student_factory()
    _enroll(client, headers)
    body = _password_login(client, student["username"])
    r = client.post(
        "/api/auth/login/mfa",
        json={"mfa_token": body["mfa_token"], "code": "000000"},
    )
    assert r.status_code == 401


def test_recovery_code_logs_in_once_only(client, student_factory):
    student, headers = student_factory()
    _, codes = _enroll(client, headers)
    code = codes[0]

    def challenge():
        return _password_login(client, student["username"])["mfa_token"]

    r = client.post("/api/auth/login/mfa", json={"mfa_token": challenge(), "code": code})
    assert r.status_code == 200, r.text

    # The same recovery code cannot be used again.
    r = client.post("/api/auth/login/mfa", json={"mfa_token": challenge(), "code": code})
    assert r.status_code == 401

    status = client.get("/api/auth/mfa/status", headers=headers).json()
    assert status["recovery_codes_remaining"] == 9


def test_disable_requires_reauth_and_restores_single_step_login(
    client, student_factory
):
    student, headers = student_factory()
    _enroll(client, headers)

    assert (
        client.post("/api/auth/mfa/disable", json={}, headers=headers).status_code
        == 400
    )
    r = client.post(
        "/api/auth/mfa/disable",
        json={"password": STUDENT_PASSWORD},
        headers=headers,
    )
    assert r.status_code == 204, r.text

    assert (
        client.get("/api/auth/mfa/status", headers=headers).json()["mfa_enabled"]
        is False
    )
    login = _password_login(client, student["username"])
    assert not login["mfa_required"]
    assert login["access_token"]


def test_regenerate_replaces_old_recovery_codes(client, student_factory):
    student, headers = student_factory()
    secret, old_codes = _enroll(client, headers)
    r = client.post(
        "/api/auth/mfa/recovery-codes",
        json={"code": pyotp.TOTP(secret).now()},
        headers=headers,
    )
    assert r.status_code == 200, r.text
    new_codes = r.json()["recovery_codes"]
    assert set(new_codes).isdisjoint(old_codes)

    # An old code no longer authenticates.
    login = _password_login(client, student["username"])
    r = client.post(
        "/api/auth/login/mfa",
        json={"mfa_token": login["mfa_token"], "code": old_codes[0]},
    )
    assert r.status_code == 401


def test_admin_can_reset_a_students_mfa(client, admin_headers, student_factory):
    student, headers = student_factory()
    _enroll(client, headers)

    r = client.post(f"/api/users/{student['id']}/mfa/reset", headers=admin_headers)
    assert r.status_code == 200, r.text
    assert r.json()["was_enabled"] is True

    # The student's existing session was revoked by the reset.
    assert client.get("/api/auth/session", headers=headers).status_code == 401
    # And password login no longer demands a code.
    login = _password_login(client, student["username"])
    assert not login["mfa_required"]
    assert login["access_token"]


def test_admin_cannot_reset_another_admins_mfa(client, admin_headers):
    r = client.post(
        "/api/users/",
        json={
            "email": "admin2@test.local",
            "username": "admin2",
            "first_name": "Ad",
            "last_name": "Two",
            "role": "admin",
            "password": "admin2pass123",
        },
        headers=admin_headers,
    )
    other = r.json()
    assert (
        client.post(
            f"/api/users/{other['id']}/mfa/reset", headers=admin_headers
        ).status_code
        == 403
    )


def test_mfa_login_attempts_are_rate_limited(client, student_factory):
    student, headers = student_factory()
    _enroll(client, headers)
    challenge = _password_login(client, student["username"])["mfa_token"]

    # The limiter is process-global and keyed on the (constant) test-client IP;
    # clear it around this test so deliberate failures don't leak either way.
    with auth_module._login_lock:
        auth_module._login_failures.clear()
    try:
        for _ in range(auth_module._LOGIN_MAX_ATTEMPTS):
            r = client.post(
                "/api/auth/login/mfa", json={"mfa_token": challenge, "code": "000000"}
            )
            assert r.status_code == 401, r.text
        # The next attempt is refused before the code is even checked.
        r = client.post(
            "/api/auth/login/mfa", json={"mfa_token": challenge, "code": "000000"}
        )
        assert r.status_code == 429
        assert "Retry-After" in r.headers
    finally:
        with auth_module._login_lock:
            auth_module._login_failures.clear()


def test_session_token_is_not_accepted_as_an_mfa_challenge(client, student_factory):
    student, headers = student_factory()
    secret, _ = _enroll(client, headers)
    # A full login yields a real session token...
    challenge = _password_login(client, student["username"])["mfa_token"]
    session_token = client.post(
        "/api/auth/login/mfa",
        json={"mfa_token": challenge, "code": pyotp.TOTP(secret).now()},
    ).json()["access_token"]

    # ...which must not double as a challenge (wrong purpose claim).
    assert (
        client.post(
            "/api/auth/login/mfa",
            json={"mfa_token": session_token, "code": pyotp.TOTP(secret).now()},
        ).status_code
        == 401
    )
    # A malformed token is rejected too.
    assert (
        client.post(
            "/api/auth/login/mfa", json={"mfa_token": "not.a.jwt", "code": "123456"}
        ).status_code
        == 401
    )


def test_backup_schema_excludes_mfa_credentials():
    """Storage policy: TOTP secrets/recovery codes never enter a JSON backup."""
    banned = ("totp", "secret", "mfa", "recovery")
    for field in UserBackup.model_fields:
        assert not any(word in field.lower() for word in banned), field


def test_guided_student_switch_needs_no_totp_and_blocks_mfa_settings(
    client, admin_headers, student_factory
):
    student, headers = student_factory()
    secret, _ = _enroll(client, headers)

    # A parent switching into the student uses the PIN path, not a password
    # login, so an enrolled student never triggers a TOTP challenge here.
    r = client.post(
        "/api/auth/switch-to-student",
        json={"student_id": student["id"], "pin": "123456"},
        headers=admin_headers,
    )
    assert r.status_code == 200, r.text
    guided = _auth(r.json()["access_token"])

    # MFA self-service is blocked inside a guided session.
    assert client.post("/api/auth/mfa/setup", headers=guided).status_code == 403
    assert (
        client.post(
            "/api/auth/mfa/disable",
            json={"code": pyotp.TOTP(secret).now()},
            headers=guided,
        ).status_code
        == 403
    )
