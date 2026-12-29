"""Atlas Global Technologies — FastAPI application entrypoint."""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlparse

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import config, db, security
from .engine import events
from .engine.executor import runner
from .routers import (analytics, approvals, auth, dashboard, delivery, departments, employees,
                      finance, providers, system, tasks, tower3d, workflows, workplace, workplace2)

DIST = config.ROOT / "frontend" / "dist"


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    security.sync_env_ceo_credentials()
    events.bind_loop(asyncio.get_running_loop())
    await runner.start()
    db.activity("system_started", "Atlas Global Technologies platform started",
                {"providers": len(providers_cfg())}, severity="info", actor="System")
    try:
        yield
    finally:
        await runner.stop()


def providers_cfg() -> list[str]:
    from .providers.registry import configured_providers
    return configured_providers()


app = FastAPI(
    title="Atlas Global Technologies — Executive Command Console API",
    version="1.0.0",
    description="CEO-controlled MNC-style autonomous delivery platform. "
                "All sensitive actions require explicit backend-enforced CEO approval.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)

_UNSAFE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
_CSP = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    "font-src 'self' https://fonts.gstatic.com; "
    "img-src 'self' data: blob:; "
    "connect-src 'self'; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "frame-ancestors 'none'; "
    "form-action 'self'"
)


def _is_https(request: Request) -> bool:
    return (request.url.scheme == "https"
            or request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower() == "https")


def _csrf_violation(request: Request) -> str | None:
    """Reject cross-origin cookie-authenticated state changes (Bearer API clients exempt)."""
    if request.method not in _UNSAFE_METHODS:
        return None
    if security.COOKIE_NAME not in request.cookies:
        return None
    if request.headers.get("authorization", "").lower().startswith("bearer "):
        return None
    scheme = "https" if _is_https(request) else "http"
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    allowed = {f"{scheme}://{host}", *config.CORS_ORIGINS, *config.ALLOWED_ORIGINS}
    origin = request.headers.get("origin", "").strip()
    if origin:
        return None if origin in allowed else origin
    referer = request.headers.get("referer", "").strip()
    if referer:
        parsed = urlparse(referer)
        ref_origin = f"{parsed.scheme}://{parsed.netloc}"
        return None if ref_origin in allowed else ref_origin
    return None


@app.middleware("http")
async def security_middleware(request: Request, call_next):
    denied_origin = _csrf_violation(request)
    if denied_origin:
        try:
            db.audit("anonymous", "csrf_blocked", "security",
                     details={"origin": denied_origin, "path": request.url.path},
                     ip_address=request.client.host if request.client else "")
        except Exception:  # noqa: BLE001 — never turn security logging into a 500
            pass
        response = JSONResponse(status_code=403, content={"detail": "Cross-origin request blocked."})
    else:
        response = await call_next(request)
    https = _is_https(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    if https:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    else:
        response.headers["Content-Security-Policy"] = _CSP
    return response


@app.exception_handler(PermissionError)
async def permission_handler(request: Request, exc: PermissionError):
    return JSONResponse(status_code=403, content={"detail": str(exc)})


for r in (auth, dashboard, departments, employees, tasks, approvals,
          workflows, providers, finance, analytics, system, workplace, workplace2, tower3d, delivery):
    app.include_router(r.router)


@app.get("/api/health", tags=["system"])
def health() -> dict:
    return {"status": "ok", "demo_mode": db.get_setting("demo_mode") == "1",
            "emergency_pause": db.get_setting("emergency_pause") == "1",
            "configured_providers": providers_cfg()}


if DIST.is_dir():
    DIST_ROOT = DIST.resolve()
    app.mount("/assets", StaticFiles(directory=str(DIST_ROOT / "assets")), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        # Never mask API 404s as HTML; clients and monitors rely on real status codes.
        if full_path == "api" or full_path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "Not found"})
        if full_path:
            candidate = (DIST_ROOT / full_path).resolve()
            if candidate.is_file() and candidate.is_relative_to(DIST_ROOT):
                return FileResponse(candidate)
        return FileResponse(DIST_ROOT / "index.html")
