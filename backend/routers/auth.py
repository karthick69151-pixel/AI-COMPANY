"""CEO authentication endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Request, Response

from .. import config, db, models, security
from ..config import CEO_SESSION_HOURS
from ..security import COOKIE_NAME

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.get("/status")
def status() -> dict:
    return {"configured": security.has_ceo_credentials(), "authenticated": False}


@router.post("/setup")
def setup(payload: models.SetupRequest, request: Request, response: Response) -> dict:
    security.rate_limit(request, 10)
    created = security.setup_ceo(payload.username, payload.password)
    token = security.authenticate(payload.username, payload.password,
                                  request.client.host if request.client else "")
    _set_cookie(response, token, request)
    return {"setup": created, "token": token, "username": created["username"], "role": "CEO"}


@router.post("/login")
def login(payload: models.LoginRequest, request: Request, response: Response) -> dict:
    security.rate_limit(request, 12)
    ip = request.client.host if request.client else ""
    token = security.authenticate(payload.username, payload.password, ip)
    _set_cookie(response, token, request)
    return {"token": token, "username": payload.username.strip().lower(), "role": "CEO"}


@router.post("/logout")
def logout(request: Request, response: Response, ceo=security.CEO) -> dict:
    token = security.resolve_token(request)
    if token:
        security.revoke_session(token)
    response.delete_cookie(COOKIE_NAME)
    return {"ok": True}


@router.get("/me")
def me(ceo=security.CEO) -> dict:
    return {"username": ceo["username"], "role": ceo["role"],
            "session_id": ceo["session_id"], "emergency_pause": db.get_setting("emergency_pause") == "1"}


@router.get("/sessions")
def sessions(request: Request, ceo=security.CEO) -> dict:
    return {"sessions": security.list_sessions(ceo["session_id"])}


@router.post("/revoke-sessions")
def revoke_sessions(request: Request, ceo=security.CEO) -> dict:
    ip = request.client.host if request.client else ""
    revoked = security.revoke_other_sessions(ceo["username"], ceo["session_id"])
    db.audit(ceo["username"], "revoke_other_sessions", "session",
             details={"revoked": revoked}, ip_address=ip)
    return {"revoked": revoked}


def _cookie_secure(request: Request) -> bool:
    mode = config.COOKIE_SECURE
    if mode in ("1", "true", "yes"):
        return True
    if mode == "auto":
        return (request.url.scheme == "https"
                or request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower() == "https")
    return False


def _set_cookie(response: Response, token: str, request: Request) -> None:
    response.set_cookie(COOKIE_NAME, token, httponly=True, samesite="lax",
                        secure=_cookie_secure(request), max_age=CEO_SESSION_HOURS * 3600, path="/")
