"""Security hardening: CSRF, headers, login lockout, session revocation, side-effect guards."""
from __future__ import annotations

from fastapi import HTTPException

from backend import config, db, security
from backend.engine import approvals as approval_engine


def _hdr(headers: dict, key: str) -> str:
    return next(v for k, v in headers.items() if k.lower() == key.lower())


def test_security_headers_and_health(client):
    code, _, headers = client.get("/")
    assert code == 200
    assert _hdr(headers, "X-Content-Type-Options") == "nosniff"
    assert _hdr(headers, "X-Frame-Options") == "DENY"
    assert _hdr(headers, "Referrer-Policy") == "no-referrer"
    assert "default-src 'self'" in _hdr(headers, "Content-Security-Policy")
    assert "script-src 'self'" in _hdr(headers, "Content-Security-Policy")
    assert _hdr(headers, "Cross-Origin-Opener-Policy") == "same-origin"
    assert _hdr(headers, "Cross-Origin-Resource-Policy") == "same-origin"

    code, health, headers = client.get("/api/health")
    assert code == 200 and health["status"] == "ok"
    assert "db" not in health  # never leak server filesystem paths
    assert _hdr(headers, "Cache-Control") == "no-store"

    anon = type(client)(client.app)
    code, _, headers = anon.post(
        "/api/auth/login", {"username": "ceo", "password": "StrongPass123!"},
        headers={"x-forwarded-proto": "https"},
    )
    assert code == 200
    assert "Secure" in _hdr(headers, "set-cookie")


def test_csrf_origin_enforcement(client):
    # Foreign Origin on a cookie-authenticated state change must be denied.
    code, body, _ = client.post("/api/auth/revoke-sessions", headers={"Origin": "https://evil.example"})
    assert code == 403 and "Cross-origin" in body["detail"]
    audit = db.rows("SELECT * FROM audit_logs WHERE action='csrf_blocked' ORDER BY id DESC LIMIT 1")
    assert audit and audit[0]["ip_address"] == "127.0.0.1"

    # Same-origin request succeeds.
    code, _, _ = client.post("/api/auth/revoke-sessions", headers={"Origin": "http://testserver"})
    assert code == 200

    # Bearer API clients are exempt from browser CSRF origin checks.
    anon = type(client)(client.app)
    code, login, _ = anon.post("/api/auth/login", {"username": "ceo", "password": "StrongPass123!"})
    assert code == 200
    code, _, _ = anon.post(
        "/api/auth/revoke-sessions",
        headers={"Origin": "https://evil.example", "Authorization": f"Bearer {login['token']}"},
    )
    assert code == 200


def test_login_lockout(client, monkeypatch):
    security._login_failures.clear()
    security._login_lockouts.clear()
    monkeypatch.setattr(config, "LOGIN_MAX_FAILURES", 3)
    monkeypatch.setattr(config, "LOGIN_LOCKOUT_SECONDS", 60)
    anon = type(client)(client.app)
    for _ in range(3):
        code, _, _ = anon.post("/api/auth/login", {"username": "ceo", "password": "wrong-password"})
        assert code == 401
    code, _, _ = anon.post("/api/auth/login", {"username": "ceo", "password": "StrongPass123!"})
    assert code == 429
    assert db.one("SELECT 1 FROM audit_logs WHERE action='login_lockout'")
    security._login_failures.clear()
    security._login_lockouts.clear()
    code, _, _ = anon.post("/api/auth/login", {"username": "ceo", "password": "StrongPass123!"})
    assert code == 200


def test_session_listing_and_revocation(client):
    anon = type(client)(client.app)
    code, login, _ = anon.post("/api/auth/login", {"username": "ceo", "password": "StrongPass123!"})
    assert code == 200
    other_token = login["token"]

    code, data, _ = client.get("/api/auth/sessions")
    assert code == 200 and len(data["sessions"]) >= 2
    assert any(s["current"] for s in data["sessions"])

    code, res, _ = client.post("/api/auth/revoke-sessions")
    assert code == 200 and res["revoked"] >= 1

    code, _, _ = anon.get("/api/auth/me", headers={"Authorization": f"Bearer {other_token}"})
    assert code == 401
    code, me, _ = client.get("/api/auth/me")
    assert code == 200 and me["role"] == "CEO"


def test_setup_password_policy():
    for username, password in (("ceo", "short"), ("ceo", "password1234"), ("bad user!", "LongEnoughPassword1!")):
        try:
            security.setup_ceo(username, password)
        except HTTPException as exc:
            assert exc.status_code == 400
        else:
            raise AssertionError("Weak setup credentials were accepted")
    try:
        security.setup_ceo("ceo", "ValidStrongPassword1!")
    except HTTPException as exc:
        assert exc.status_code == 409
    else:
        raise AssertionError("Setup allowed duplicate CEO credentials")


def test_audit_chain_tamper_detection(client):
    code, result, _ = client.get("/api/analytics/audit/verify")
    assert code == 200 and result["ok"] is True and result["checked"] > 0
    last = db.one("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 1")
    with db.transaction() as conn:
        conn.execute("UPDATE audit_logs SET action='forged_action' WHERE id=?", (last["id"],))
    code, result, _ = client.get("/api/analytics/audit/verify")
    assert code == 200 and result["ok"] is False and result["broken_at"] == last["id"]
    with db.transaction() as conn:
        conn.execute("UPDATE audit_logs SET action=? WHERE id=?", (last["action"], last["id"]))
    assert db.verify_audit_chain()["ok"] is True


def test_approved_external_api_cannot_ssrf(client, monkeypatch):
    """Even after CEO approval, arbitrary agent-supplied URLs are never contacted."""
    monkeypatch.setattr(config, "ACTION_WEBHOOK_URL", "")
    with db.transaction() as conn:
        cur = conn.execute(
            """INSERT INTO approvals (action_type, action_summary, action_details_json, status, decided_by)
               VALUES ('external_api', 'Test SSRF', ?, 'approved', 'CEO')""",
            ('{"url": "http://169.254.169.254/latest/meta-data/"}',),
        )
        aid = int(cur.lastrowid)
    row = db.one("SELECT * FROM approvals WHERE id=?", (aid,))
    result = approval_engine.execute_approved_action(row)
    assert "no side effect executed" in result
    assert "169.254.169.254" not in (db.one("SELECT execution_result FROM approvals WHERE id=?", (aid,)) or {})["execution_result"]
