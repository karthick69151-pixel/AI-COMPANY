"""In-process event bus powering Server-Sent Events and live UI updates."""
from __future__ import annotations

import asyncio
import json
from typing import Any

_subscribers: set[asyncio.Queue] = set()
_loop: asyncio.AbstractEventLoop | None = None


def bind_loop(loop: asyncio.AbstractEventLoop) -> None:
    global _loop
    _loop = loop


def publish(event_type: str, data: dict[str, Any]) -> None:
    payload = {"type": event_type, "data": data}
    queued = [(q, payload) for q in list(_subscribers)]
    if not queued:
        return
    loop = _loop or asyncio.get_running_loop()

    def _deliver() -> None:
        for q, p in queued:
            try:
                q.put_nowait(p)
            except asyncio.QueueFull:
                pass

    try:
        running = asyncio.get_running_loop()
    except RuntimeError:
        running = None
    if running is loop:
        _deliver()
    else:
        loop.call_soon_threadsafe(_deliver)


def subscribe() -> asyncio.Queue:
    q: asyncio.Queue = asyncio.Queue(maxsize=200)
    _subscribers.add(q)
    return q


def unsubscribe(q: asyncio.Queue) -> None:
    _subscribers.discard(q)


def sse_frame(event: dict[str, Any]) -> str:
    return f"data: {json.dumps(event, default=str)}\n\n"
