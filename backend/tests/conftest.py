"""Zero-dependency ASGI test client so pytest needs no httpx."""
from __future__ import annotations

import json
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

# Use an isolated database for tests
os.environ["AIC_DB_PATH"] = str(ROOT / "data" / "test_company.db")
os.environ.pop("AIC_CEO_PASSWORD", None)
os.environ.pop("OPENROUTER_API_KEY", None)
os.environ.pop("GEMINI_API_KEY", None)
os.environ.pop("OPENAI_COMPAT_API_KEY", None)

from backend.main import app  # noqa: E402
from backend import db  # noqa: E402


class ASGIClient:
    def __init__(self, app):
        self.app = app
        self.cookies: dict[str, str] = {}

    def request(self, method: str, path: str, json_body: Any = None,
                headers: dict[str, str] | None = None) -> tuple[int, Any, dict[str, str]]:
        import asyncio
        return asyncio.run(self._request(method, path, json_body, headers or {}))

    async def _request(self, method: str, path: str, body: Any, headers: dict[str, str]):
        raw = json.dumps(body).encode() if body is not None else b""
        h = [(k.lower().encode(), v.encode()) for k, v in headers.items()]
        if body is not None:
            h.append((b"content-type", b"application/json"))
        if self.cookies:
            h.append((b"cookie", "; ".join(f"{k}={v}" for k, v in self.cookies.items()).encode()))
        scope = {
            "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1",
            "method": method.upper(), "scheme": "http", "path": path.split("?")[0],
            "raw_path": path.split("?")[0].encode(), "query_string": path.split("?")[1].encode() if "?" in path else b"",
            "headers": h, "client": ("127.0.0.1", 12345), "server": ("testserver", 80),
        }
        sent = []
        body_sent = False

        async def receive():
            nonlocal body_sent
            if not body_sent:
                body_sent = True
                return {"type": "http.request", "body": raw, "more_body": False}
            return {"type": "http.disconnect"}

        async def send(message):
            sent.append(message)

        await self.app(scope, receive, send)
        status_code = next((m["status"] for m in sent if m["type"] == "http.response.start"), 500)
        resp_headers = {k.decode(): v.decode() for m in sent if m["type"] == "http.response.start"
                        for k, v in m.get("headers", [])}
        data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
        for key, value in resp_headers.items():
            if key.lower() == "set-cookie" and "aic_session=" in value:
                token = value.split("aic_session=")[1].split(";")[0]
                self.cookies["aic_session"] = token
        try:
            parsed = json.loads(data) if data else None
        except json.JSONDecodeError:
            parsed = data.decode(errors="replace")
        return status_code, parsed, resp_headers

    def get(self, path, **kw): return self.request("GET", path, **kw)
    def post(self, path, body=None, **kw): return self.request("POST", path, body, **kw)
    def patch(self, path, body=None, **kw): return self.request("PATCH", path, body, **kw)
    def delete(self, path, **kw): return self.request("DELETE", path, **kw)


@pytest.fixture(scope="session")
def asgi_lifespan():
    """Run the app lifespan (including background workers) on a real background loop."""
    import asyncio
    import threading
    loop = asyncio.new_event_loop()
    ready = threading.Event()
    stop = threading.Event()
    cm = app.router.lifespan_context(app)

    async def wait_stop():
        while not stop.is_set():
            await asyncio.sleep(0.05)

    def run_loop():
        asyncio.set_event_loop(loop)
        loop.run_until_complete(cm.__aenter__())
        ready.set()
        loop.run_until_complete(wait_stop())
        loop.run_until_complete(cm.__aexit__(None, None, None))
        loop.close()

    t = threading.Thread(target=run_loop, daemon=True)
    t.start()
    ready.wait(timeout=10)
    yield
    stop.set()
    t.join(timeout=10)


@pytest.fixture
def client(asgi_lifespan):
    tables = [r["name"] for r in db.rows("SELECT name FROM sqlite_master WHERE type='table'")]
    with db.transaction() as conn:
        for t in tables:
            if t != "sqlite_sequence":
                conn.execute(f"DELETE FROM {t}")
        conn.execute("DELETE FROM sqlite_sequence")
    from backend import security
    security._buckets.clear()
    db.init_db()
    c = ASGIClient(app)
    code, _, _ = c.post("/api/auth/setup", {"username": "ceo", "password": "StrongPass123!"})
    assert code == 200
    return c
