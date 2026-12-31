"""Central configuration. All secrets come from environment variables only."""
from __future__ import annotations

import os
import secrets
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
DB_PATH = Path(os.getenv("AIC_DB_PATH", str(DATA_DIR / "company.db")))
EXPORT_DIR = DATA_DIR / "exports"
LOG_DIR = DATA_DIR / "logs"
PROJECTS_DIR = DATA_DIR / "projects"

for d in (DATA_DIR, EXPORT_DIR, LOG_DIR, PROJECTS_DIR):
    d.mkdir(parents=True, exist_ok=True)

# CEO authentication
CEO_USERNAME = os.getenv("AIC_CEO_USERNAME", "ceo")
CEO_PASSWORD = os.getenv("AIC_CEO_PASSWORD", "")
CEO_SESSION_HOURS = int(os.getenv("AIC_SESSION_HOURS", "12"))
SECRET_KEY = os.getenv("AIC_SECRET_KEY", "")
# Fallback signing secret persisted outside version control when AIC_SECRET_KEY is unset.
SESSION_SECRET_FILE = DATA_DIR / ".session_secret"
COOKIE_SECURE = os.getenv("AIC_COOKIE_SECURE", "auto").strip().lower()
# Origins allowed to make credentialed browser requests (CSRF / CORS).
CORS_ORIGINS = [o.strip() for o in os.getenv(
    "AIC_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]
ALLOWED_ORIGINS = [o.strip() for o in os.getenv("AIC_ALLOWED_ORIGINS", "").split(",") if o.strip()]
LOGIN_MAX_FAILURES = int(os.getenv("AIC_LOGIN_MAX_FAILURES", "5"))
LOGIN_LOCKOUT_SECONDS = int(os.getenv("AIC_LOGIN_LOCKOUT_SECONDS", "120"))

_cached_session_secret: str = ""


def session_secret() -> str:
    """Strong signing secret: env var (32+ chars) or a persisted 256-bit random key."""
    global _cached_session_secret
    if _cached_session_secret:
        return _cached_session_secret
    if len(SECRET_KEY) >= 32:
        _cached_session_secret = SECRET_KEY
        return _cached_session_secret
    try:
        fd = os.open(str(SESSION_SECRET_FILE), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        with os.fdopen(fd, "w", encoding="ascii") as f:
            f.write(secrets.token_hex(32))
    except FileExistsError:
        pass
    _cached_session_secret = SESSION_SECRET_FILE.read_text(encoding="ascii").strip()
    if len(_cached_session_secret) < 32:
        raise RuntimeError("Invalid session secret file; remove data/.session_secret to regenerate.")
    return _cached_session_secret

# Execution limits (tuned for low-RAM Windows laptops)
MAX_WORKERS = int(os.getenv("AIC_MAX_WORKERS", "2"))
TASK_TIMEOUT_SECONDS = int(os.getenv("AIC_TASK_TIMEOUT", "120"))
MAX_RETRIES = int(os.getenv("AIC_MAX_RETRIES", "2"))
RATE_LIMIT_PER_MINUTE = int(os.getenv("AIC_RATE_LIMIT", "180"))
MAX_PROMPT_CHARS = int(os.getenv("AIC_MAX_PROMPT_CHARS", "24000"))

# Provider API keys - NEVER exposed to the frontend
def _split_keys(value: str) -> list[str]:
    # Supports comma/semicolon/newline-separated keys for simple load distribution.
    parts = []
    for chunk in (value or "").replace(";", ",").replace("\n", ",").split(","):
        k = chunk.strip().strip('"').strip("'")
        if k:
            parts.append(k)
    # de-dupe while preserving order
    seen = set(); out = []
    for k in parts:
        if k not in seen:
            seen.add(k); out.append(k)
    return out

GEMINI_API_KEYS = _split_keys(os.getenv("GEMINI_API_KEY", ""))
OPENROUTER_API_KEYS = _split_keys(os.getenv("OPENROUTER_API_KEY", ""))

PROVIDER_KEYS = {
    "openrouter": OPENROUTER_API_KEYS[0] if OPENROUTER_API_KEYS else os.getenv("OPENROUTER_API_KEY", ""),
    "gemini": GEMINI_API_KEYS[0] if GEMINI_API_KEYS else "",
    "openai_compatible": os.getenv("OPENAI_COMPAT_API_KEY", ""),
    "nvidia": os.getenv("NVIDIA_API_KEY", ""),  # NVIDIA NIM / NGC API key
    "ollama": os.getenv("OLLAMA_API_KEY", ""),  # optional
    "huggingface": os.getenv("HF_TOKEN") or os.getenv("HUGGINGFACEHUB_API_TOKEN", ""),
    "claude": os.getenv("ANTHROPIC_API_KEY", ""),
}

# OpenRouter multi-key pool for load balancing (4 keys max, assigned by department)
# Providers adapters can read OPENROUTER_API_KEYS directly for round-robin or department-based selection
PROVIDER_BASE_URLS = {
    "openrouter": os.getenv("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1"),
    "gemini": os.getenv("GEMINI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta"),
    "openai_compatible": os.getenv("OPENAI_COMPAT_BASE_URL", "https://api.openai.com/v1"),
    "nvidia": os.getenv("NVIDIA_BASE_URL", "https://integrate.api.nvidia.com/v1"),  # NVIDIA NIM OpenAI-compatible
    "ollama": os.getenv("OLLAMA_BASE_URL", ""),  # opt-in; requires a running local daemon
    "huggingface": os.getenv("HF_BASE_URL", "https://router.huggingface.co/v1"),
    "claude": os.getenv("ANTHROPIC_BASE_URL", "https://api.anthropic.com/v1"),
}
DEFAULT_FALLBACK_MODEL = os.getenv("AIC_FALLBACK_MODEL", "")
OPENROUTER_SITE_URL = os.getenv("OPENROUTER_SITE_URL", "")
OPENROUTER_APP_NAME = os.getenv("OPENROUTER_APP_NAME", "Atlas Global Technologies Console")

# Optional side-effect integrations (all still require CEO approval)
SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", "")
ACTION_WEBHOOK_URL = os.getenv("ACTION_WEBHOOK_URL", "")
