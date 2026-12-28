"""CEO authentication, session management, RBAC, rate limiting and approval enforcement."""
from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets
import sqlite3
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import Depends, HTTPException, Request, status

from . import config, db

COOKIE_NAME = "aic_session"
PBKDF2_ITERATIONS = 210_000

# Sensitive action types that ALWAYS require explicit CEO approval on the backend.
SENSITIVE_ACTIONS = frozenset({
    "send_email",
    "spend_money",
    "publish_content",
    "delete_file",
    "external_api",
    "business_commitment",
    "modify_production",
})

# Rate limiters: sliding windows per client key (in-memory, lightweight)
_buckets: dict[str, deque[float]] = defaultdict(deque)
_login_failures: dict[str, deque[float]] = defaultdict(deque)
_login_lockouts: dict[str, float] = {}
_last_cleanup = 0.0
_username_re = re.compile(r"^[a-z0-9_.-]{2,40}$")
_COMMON_PASSWORDS = frozenset({
    "password", "password123", "12345678", "123456789", "qwerty123",
    "admin1234", "letmein123", "welcome123", "changeme123", "iloveyou123",
})
_WEAK_PASSWORD_BASE = re.compile(
    r"^(?:password|qwerty|admin|letmein|welcome|changeme|iloveyou|123456)[0-9!@#$%^&]*$",
    re.IGNORECASE,
)



def rate_limit(request: Request, max_requests: int | None = None) -> None:
    global _last_cleanup
    now = time.monotonic()
    if now - _last_cleanup > 120:
        for store in (_buckets, _login_failures):
            for k in list(store):
                while store[k] and store[k][0] < now - 300:
                    store[k].popleft()
                if not store[k]:
                    del store[k]
        for k in list(_login_lockouts):
            if _login_lockouts[k] < now:
                del _login_lockouts[k]
        _last_cleanup = now
    ip = request.client.host if request.client else "unknown"
    key = f"{ip}:{request.url.path}"
    limit = max_requests or config.RATE_LIMIT_PER_MINUTE
    bucket = _buckets[key]
    while bucket and bucket[0] < now - 60:
        bucket.popleft()
    if len(bucket) >= limit:
        raise HTTPException(status_code=429, detail="Rate limit exceeded. Try again shortly.")
    bucket.append(now)


def _hash_password(password: str, salt: bytes, iterations: int = PBKDF2_ITERATIONS) -> str:
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations).hex()


def _token_hash(token: str) -> str:
    return hmac.new(config.session_secret().encode(), token.encode(), hashlib.sha256).hexdigest()


def check_login_throttle(username: str, ip_address: str) -> None:
    """Block brute-force login attempts after repeated failures."""
    now = time.monotonic()
    key = f"{ip_address}:{username.strip().lower()}"
    until = _login_lockouts.get(key, 0)
    if until > now:
        db.audit(username.strip().lower(), "login_throttled", "security",
                 details={"ip": ip_address, "retry_after_seconds": int(until - now)},
                 ip_address=ip_address)
        raise HTTPException(status_code=429, detail="Too many failed sign-ins. Try again shortly.")


def record_login_failure(username: str, ip_address: str) -> None:
    now = time.monotonic()
    key = f"{ip_address}:{username.strip().lower()}"
    bucket = _login_failures[key]
    while bucket and bucket[0] < now - 300:
        bucket.popleft()
    bucket.append(now)
    if len(bucket) >= config.LOGIN_MAX_FAILURES:
        _login_lockouts[key] = now + config.LOGIN_LOCKOUT_SECONDS
        bucket.clear()
        db.audit(username.strip().lower(), "login_lockout", "security",
                 details={"ip": ip_address, "seconds": config.LOGIN_LOCKOUT_SECONDS},
                 ip_address=ip_address)
        db.activity("security", "Login lockout triggered",
                    {"username": username.strip().lower(), "ip": ip_address},
                    severity="warn", actor="Security")


def clear_login_failures(username: str, ip_address: str) -> None:
    key = f"{ip_address}:{username.strip().lower()}"
    _login_failures.pop(key, None)
    _login_lockouts.pop(key, None)


def has_ceo_credentials() -> bool:
    return db.one("SELECT 1 FROM auth_credentials") is not None


def setup_ceo(username: str, password: str) -> dict[str, Any]:
    username = username.strip().lower()
    if not _username_re.match(username):
        raise HTTPException(status_code=400, detail="Username must be 2-40 chars (letters, digits, . _ -).")
    if len(password) < 12:
        raise HTTPException(status_code=400, detail="Password must be at least 12 characters.")
    if password.strip().lower() in _COMMON_PASSWORDS or _WEAK_PASSWORD_BASE.match(password.strip()):
        raise HTTPException(status_code=400, detail="Password is too common. Choose a stronger one.")
    if has_ceo_credentials():
        raise HTTPException(status_code=409, detail="CEO credentials already configured.")
    salt = secrets.token_bytes(16)
    try:
        db.execute("INSERT INTO auth_credentials (username, password_hash, salt, iterations) VALUES (?,?,?,?)",
                   (username.strip().lower(), _hash_password(password, salt), salt.hex(), PBKDF2_ITERATIONS))
    except sqlite3.IntegrityError:
        # Another concurrent request completed setup first.
        raise HTTPException(status_code=409, detail="CEO credentials already configured.")
    db.audit(username.strip().lower(), "ceo_setup", "auth")
    db.activity("security", "CEO credentials initialised", {"username": username.strip().lower()},
                severity="success", actor="System")
    return {"username": username.strip().lower(), "configured": True}


def sync_env_ceo_credentials() -> None:
    """If AIC_CEO_PASSWORD is set in env, use it as the authoritative credential."""
    if not config.CEO_PASSWORD:
        return
    row = db.one("SELECT * FROM auth_credentials WHERE username=?", (config.CEO_USERNAME.lower(),))
    salt = bytes.fromhex(row["salt"]) if row else secrets.token_bytes(16)
    expected = _hash_password(config.CEO_PASSWORD, salt, PBKDF2_ITERATIONS)
    if row is None:
        db.execute("INSERT INTO auth_credentials (username, password_hash, salt, iterations) VALUES (?,?,?,?)",
                   (config.CEO_USERNAME.lower(), expected, salt.hex(), PBKDF2_ITERATIONS))
    elif not hmac.compare_digest(row["password_hash"], expected):
        db.execute("UPDATE auth_credentials SET password_hash=?, salt=?, iterations=? WHERE username=?",
                   (expected, salt.hex(), PBKDF2_ITERATIONS, config.CEO_USERNAME.lower()))


_DUMMY_SALT = bytes.fromhex("4b9e8f37a1c60d2e5a7b3c9d0e1f2a34")


def authenticate(username: str, password: str, ip_address: str = "") -> str:
    check_login_throttle(username, ip_address)
    row = db.one("SELECT * FROM auth_credentials WHERE username=?", (username.strip().lower(),))
    if row is None:
        # Equalise timing against existing-user checks to reduce username enumeration.
        _hash_password(password, _DUMMY_SALT, PBKDF2_ITERATIONS)
        record_login_failure(username, ip_address)
        raise HTTPException(status_code=401, detail="Invalid credentials.")
    salt = bytes.fromhex(row["salt"])
    candidate = _hash_password(password, salt, int(row["iterations"]))
    if not hmac.compare_digest(candidate, row["password_hash"]):
        record_login_failure(username, ip_address)
        raise HTTPException(status_code=401, detail="Invalid credentials.")
    clear_login_failures(username, ip_address)
    return create_session(row["username"], ip_address)


def create_session(username: str, ip_address: str = "") -> str:
    token = secrets.token_urlsafe(40)
    expires = (datetime.now(timezone.utc) + timedelta(hours=config.CEO_SESSION_HOURS)).strftime("%Y-%m-%d %H:%M:%S")
    db.execute("INSERT INTO sessions (token_hash, username, role, expires_at, ip_address) VALUES (?,?,?,?,?)",
               (_token_hash(token), username, "CEO", expires, ip_address))
    db.audit(username, "login", "session", details={"ip": ip_address}, ip_address=ip_address)
    return token


def revoke_session(token: str) -> None:
    db.execute("UPDATE sessions SET revoked=1 WHERE token_hash=?", (_token_hash(token),))


def list_sessions(current_session_id: int) -> list[dict[str, Any]]:
    rows = db.rows(
        "SELECT id, username, role, expires_at, last_seen_at, ip_address "
        "FROM sessions WHERE revoked=0 AND expires_at>=? ORDER BY last_seen_at DESC",
        (db.utcnow(),),
    )
    return [{**r, "current": r["id"] == current_session_id} for r in rows]


def revoke_other_sessions(username: str, current_session_id: int) -> int:
    cur = db.execute(
        "UPDATE sessions SET revoked=1 WHERE username=? AND revoked=0 AND id!=?",
        (username, current_session_id),
    )
    return cur.rowcount


def resolve_token(request: Request) -> str | None:
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return request.cookies.get(COOKIE_NAME)


def current_ceo(request: Request) -> dict[str, Any]:
    rate_limit(request)
    token = resolve_token(request)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="CEO authentication required.")
    row = db.one("SELECT * FROM sessions WHERE token_hash=? AND revoked=0", (_token_hash(token),))
    if row is None:
        raise HTTPException(status_code=401, detail="Invalid or revoked session.")
    if row["expires_at"] < db.utcnow():
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    db.execute("UPDATE sessions SET last_seen_at=? WHERE id=?", (db.utcnow(), row["id"]))
    return {"username": row["username"], "role": row["role"], "session_id": row["id"]}


CEO = Depends(current_ceo)


def require_role(ceo: dict[str, Any], allowed: tuple[str, ...] = ("CEO",)) -> None:
    if ceo.get("role") not in allowed:
        raise HTTPException(status_code=403, detail="Insufficient permissions.")


def assert_approval_not_bypassed(action_type: str | None, approved: bool,
                                 approval_required: bool) -> None:
    """Server-side guard invoked before any sensitive side effect."""
    if action_type in SENSITIVE_ACTIONS and not approved:
        raise HTTPException(status_code=403, detail=f"CEO approval required before {action_type}.")
    if approval_required and not approved:
        raise HTTPException(status_code=403, detail="CEO approval required for this action.")


def check_agent_permission(employee: dict[str, Any], permission: str) -> bool:
    perms = db.json_loads(employee.get("action_permissions_json"), [])
    return permission in perms


def safe_json(value: Any) -> str:
    import json
    return json.dumps(value, default=str)
