"""Emergency pause, announcements, settings, demo dataset and real-time SSE."""
from __future__ import annotations

import asyncio
import json

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

from .. import db, models, security
from ..engine import events
from ..engine.executor import runner

router = APIRouter(tags=["system"])


@router.get("/api/events")
async def event_stream(request: Request, ceo=security.CEO):
    q = events.subscribe()

    async def gen():
        try:
            yield events.sse_frame({"type": "connected", "data": {"ts": db.utcnow()}})
            while True:
                if await request.is_disconnected():
                    break
                try:
                    ev = await asyncio.wait_for(q.get(), timeout=15)
                    yield events.sse_frame(ev)
                except asyncio.TimeoutError:
                    yield ": heartbeat\n\n"
        finally:
            events.unsubscribe(q)

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/api/system/emergency-pause")
def emergency_pause(request: Request, ceo=security.CEO) -> dict:
    db.set_setting("emergency_pause", "1")
    db.audit(ceo["username"], "emergency_pause", "system", ip_address=request.client.host if request.client else "")
    db.activity("emergency_pause", "EMERGENCY PAUSE ACTIVATED by CEO — all AI execution halted",
                severity="critical", actor=ceo["username"])
    events.publish("system_pause", {"paused": True})
    return {"emergency_pause": True}


@router.post("/api/system/resume")
def resume(request: Request, ceo=security.CEO) -> dict:
    db.set_setting("emergency_pause", "0")
    db.audit(ceo["username"], "resume", "system", ip_address=request.client.host if request.client else "")
    db.activity("system_resumed", "CEO resumed AI operations", severity="success", actor=ceo["username"])
    runner.kick()
    events.publish("system_pause", {"paused": False})
    return {"emergency_pause": False}


@router.get("/api/settings")
def get_settings(ceo=security.CEO) -> dict:
    return {r["key"]: r["value"] for r in db.rows("SELECT key, value FROM settings")}


@router.patch("/api/settings/{key}")
def update_setting(key: str, payload: models.SettingUpdate, ceo=security.CEO) -> dict:
    allowed = {"company_name"}
    if key not in allowed:
        raise HTTPException(status_code=400, detail="Setting is read-only or managed via dedicated endpoint.")
    db.set_setting(key, payload.value)
    db.audit(ceo["username"], "update_setting", "settings", details={"key": key})
    return {key: payload.value}


@router.get("/api/announcements")
def list_announcements(ceo=security.CEO) -> list[dict]:
    return db.rows("SELECT * FROM announcements ORDER BY pinned DESC, id DESC LIMIT 50")


@router.post("/api/announcements", status_code=201)
def create_announcement(payload: models.AnnouncementCreate, ceo=security.CEO) -> dict:
    db.execute("INSERT INTO announcements (title, body, created_by, pinned) VALUES (?,?,?,?)",
               (payload.title, payload.body, ceo["username"], 1 if payload.pinned else 0))
    aid = db.one("SELECT MAX(id) AS id FROM announcements")["id"]
    db.audit(ceo["username"], "create_announcement", "announcement", aid)
    db.activity("announcement", f"CEO announcement: {payload.title[:100]}",
                {"announcement_id": aid}, actor=ceo["username"], entity_type="announcement", entity_id=aid)
    events.publish("announcement_created", {"id": aid})
    return db.one("SELECT * FROM announcements WHERE id=?", (aid,))


@router.delete("/api/announcements/{announcement_id}")
def delete_announcement(announcement_id: int, ceo=security.CEO) -> dict:
    db.execute("DELETE FROM announcements WHERE id=?", (announcement_id,))
    db.audit(ceo["username"], "delete_announcement", "announcement", announcement_id)
    return {"ok": True}


@router.post("/api/demo/load")
def load_demo(ceo=security.CEO) -> dict:
    """Explicitly labelled synthetic dataset for exploring the UI. Never executes AI models."""
    if db.get_setting("demo_mode") == "1":
        return {"loaded": False, "reason": "Demo data already loaded."}
    with db.transaction() as conn:
        emp = conn.execute("SELECT id, department_id FROM employees WHERE employee_id='AIC-0016'").fetchone()
        research = conn.execute("SELECT id FROM departments WHERE code='RES'").fetchone()
        fin = conn.execute("SELECT id FROM departments WHERE code='FIN'").fetchone()
        for dept, title, result in [
            (research["id"], "[DEMO] EV market sizing methodology",
             "[DEMO DATA — synthetic example, not real research] Segment the market by vehicle class, "
             "region and price band; validate figures against primary sources before executive use."),
            (fin["id"], "[DEMO] Unit economics template",
             "[DEMO DATA — synthetic example, not real financial advice] Model gross margin per unit "
             "with explicit assumptions on CAC, delivery cost and warranty reserve."),
        ]:
            cur = conn.execute(
                """INSERT INTO tasks (title, description, instructions, department_id, assigned_employee_id,
                   status, progress, sensitivity, result_text, is_demo, completed_at)
                   VALUES (?,?,?,?,?,'completed',100,'internal',?,1,?)""",
                (title, "Synthetic demo task for interface evaluation.",
                 "No AI model was called for this demo record.", dept, emp["id"], result, db.utcnow()))
            conn.execute("INSERT INTO task_logs (task_id, level, message) VALUES (?,'info',?)",
                         (cur.lastrowid, "[DEMO DATA] Synthetic completed example."))
        for kind, cat, desc, amount in [
            ("revenue", "Demo Subscriptions", "[DEMO DATA] Example subscription revenue", 12500.00),
            ("expense", "Demo Infrastructure", "[DEMO DATA] Example infrastructure cost", 2400.00),
            ("revenue", "Demo Services", "[DEMO DATA] Example services revenue", 6800.00),
            ("expense", "Demo Operations", "[DEMO DATA] Example operations cost", 1900.00),
        ]:
            conn.execute("INSERT INTO finance_entries (kind, category, description, amount, source) "
                         "VALUES (?,?,?,?,'demo')", (kind, cat, desc, amount))
        conn.execute("INSERT INTO announcements (title, body, created_by, pinned) VALUES (?,?,?,1)",
                     ("[DEMO DATA] Sample workspace dataset loaded",
                      "This dataset is synthetic and clearly labelled DEMO. Use 'Purge demo data' "
                      "to remove it. Configure a real AI provider in .env before running AI tasks.",
                      "System"))
        conn.execute("UPDATE settings SET value='1' WHERE key='demo_mode'")
        db.activity("demo_loaded", "[DEMO DATA] Synthetic sample dataset loaded",
                    severity="info", actor=ceo["username"])
    events.publish("demo_changed", {"demo_mode": True})
    return {"loaded": True, "demo_mode": True}


@router.post("/api/demo/purge")
def purge_demo(ceo=security.CEO) -> dict:
    with db.transaction() as conn:
        conn.execute("DELETE FROM task_logs WHERE task_id IN (SELECT id FROM tasks WHERE is_demo=1)")
        conn.execute("DELETE FROM tasks WHERE is_demo=1")
        conn.execute("DELETE FROM finance_entries WHERE source='demo'")
        conn.execute("DELETE FROM announcements WHERE title LIKE '[DEMO DATA]%'")
        conn.execute("UPDATE settings SET value='0' WHERE key='demo_mode'")
        db.activity("demo_purged", "Synthetic demo dataset removed", actor=ceo["username"])
    events.publish("demo_changed", {"demo_mode": False})
    return {"demo_mode": False}
