"""Enterprise workplace: org hierarchy, PA desk, meeting hall, rooms, access control and security."""
from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, HTTPException, Query

from .. import db, models, security
from ..engine import approvals, events
from ..engine.executor import runner
from ..providers.base import ChatMessage, ProviderError
from ..providers.registry import call_for_employee

router = APIRouter(prefix="/api/workplace", tags=["workplace"])


def _dt(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00").replace(" ", "T"))


def _norm(value: str) -> str:
    return value.replace("T", " ")[:19]


def _room(r: dict) -> dict:
    r["amenities"] = db.json_loads(r.get("amenities_json"), [])
    return r


def _meeting(m: dict) -> dict:
    m["attendee_ids"] = db.json_loads(m.get("attendee_ids_json"), [])
    m["decisions"] = db.json_loads(m.get("decisions_json"), [])
    m["action_items"] = db.json_loads(m.get("action_items_json"), [])
    m["attendees"] = []
    if m["attendee_ids"]:
        ids = m["attendee_ids"]
        m["attendees"] = db.rows(
            f"SELECT id, employee_id, name, designation FROM employees WHERE id IN ({','.join('?' for _ in ids)})",
            tuple(ids))
    m["room_name"] = None
    if m.get("room_id"):
        room = db.one("SELECT name, code, floor FROM workplace_rooms WHERE id=?", (m["room_id"],))
        if room:
            m["room_name"] = room["name"]
            m["room_code"] = room["code"]
            m["room_floor"] = room["floor"]
    return m


def _find_pa() -> dict | None:
    return db.one("SELECT * FROM employees WHERE employee_id='AIC-0097' AND status='active'")


# ---------------------------------------------------------------------------
# Overview & organization chart
# ---------------------------------------------------------------------------

@router.get("/overview")
def overview(ceo=security.CEO) -> dict:
    emp_stats = db.one("SELECT COUNT(*) AS total, SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS active FROM employees")
    dept_count = db.one("SELECT COUNT(*) AS total FROM departments")["total"]
    task_stats = db.rows("SELECT status, COUNT(*) AS n FROM tasks GROUP BY status")
    approvals_pending = db.one("SELECT COUNT(*) AS n FROM approvals WHERE status='pending'")["n"]
    incidents_open = db.one("SELECT COUNT(*) AS n FROM security_incidents WHERE status IN ('open','investigating')")["n"]
    access_today = db.one("SELECT COUNT(*) AS n FROM access_logs WHERE date(created_at)=date('now')")["n"]
    rooms_available = db.one("SELECT COUNT(*) AS n FROM workplace_rooms WHERE status='available'")["n"]
    upcoming = db.rows(
        """SELECT m.id, m.title, m.scheduled_at, m.duration_min, m.status, r.name AS room_name, r.floor
           FROM meetings m LEFT JOIN workplace_rooms r ON r.id=m.room_id
           WHERE m.status IN ('scheduled','in_progress') ORDER BY m.scheduled_at LIMIT 5""")
    floors = db.rows(
        """SELECT d.code, d.name, COUNT(e.id) AS employees
           FROM departments d LEFT JOIN employees e ON e.department_id=d.id
           GROUP BY d.id ORDER BY d.id""")
    return {
        "employees": emp_stats,
        "departments": dept_count,
        "tasks_by_status": {r["status"]: r["n"] for r in task_stats},
        "pending_approvals": approvals_pending,
        "open_incidents": incidents_open,
        "access_events_today": access_today,
        "rooms": {"total": db.one("SELECT COUNT(*) AS n FROM workplace_rooms")["n"], "available": rooms_available},
        "upcoming_meetings": upcoming,
        "floors": floors,
        "pa": (lambda p: {"id": p["id"], "name": p["name"], "employee_id": p["employee_id"],
                          "designation": p["designation"]} if p else None)(_find_pa()),
    }


@router.get("/org")
def org_chart(ceo=security.CEO) -> dict:
    employees = db.rows(
        """SELECT e.id, e.employee_id, e.name, e.designation, e.job_level, e.manager_id,
                  e.office, e.badge_no, e.status, e.is_coo, e.department_id,
                  d.code AS department_code, d.name AS department_name
           FROM employees e LEFT JOIN departments d ON d.id=e.department_id
           ORDER BY e.id""")
    children: dict[int | None, list[dict]] = {}
    by_id = {}
    for e in employees:
        e["direct_reports"] = []
        by_id[e["id"]] = e
        children.setdefault(e.get("manager_id"), []).append(e)
    # CEO is the human root; COO and PA report directly to CEO
    roots = [e for e in employees if e.get("manager_id") is None]
    def attach(node: dict) -> dict:
        node["direct_reports"] = [attach(c) for c in children.get(node["id"], [])]
        node["report_count"] = len(node["direct_reports"])
        return node
    return {
        "ceo": {"name": "CEO", "title": "Chief Executive Officer", "direct_reports": [attach(r) for r in roots]},
        "employees": employees,
        "managers": [e for e in employees if children.get(e["id"])],
    }


# ---------------------------------------------------------------------------
# Rooms & Meeting Hall
# ---------------------------------------------------------------------------

@router.get("/rooms")
def list_rooms(ceo=security.CEO) -> list[dict]:
    rooms = [_room(r) for r in db.rows("SELECT * FROM workplace_rooms ORDER BY id")]
    for r in rooms:
        r["active_bookings"] = db.one(
            "SELECT COUNT(*) AS n FROM room_bookings WHERE room_id=? AND status='confirmed' AND end_at>=?",
            (r["id"], db.utcnow()))["n"]
    return rooms


@router.post("/rooms", status_code=201)
def create_room(payload: models.RoomCreate, ceo=security.CEO) -> dict:
    if db.one("SELECT 1 FROM workplace_rooms WHERE code=?", (payload.code,)):
        raise HTTPException(status_code=409, detail="Room code already exists.")
    with db.transaction() as conn:
        cur = conn.execute(
            """INSERT INTO workplace_rooms (code, name, floor, wing, room_type, capacity, amenities_json)
               VALUES (?,?,?,?,?,?,?)""",
            (payload.code, payload.name, payload.floor, payload.wing, payload.room_type,
             payload.capacity, json.dumps(payload.amenities)))
        rid = int(cur.lastrowid)
        db.audit(ceo["username"], "create_room", "room", rid, {"code": payload.code})
        db.activity("room_created", f"Room added: {payload.name}", {"room_id": rid},
                    actor=ceo["username"], entity_type="room", entity_id=rid, conn=conn)
    events.publish("workplace_updated", {"kind": "room", "id": rid})
    return _room(db.one("SELECT * FROM workplace_rooms WHERE id=?", (rid,)))


@router.patch("/rooms/{room_id}")
def update_room(room_id: int, payload: dict, ceo=security.CEO) -> dict:
    r = db.one("SELECT * FROM workplace_rooms WHERE id=?", (room_id,))
    if not r:
        raise HTTPException(status_code=404, detail="Room not found.")
    sets, vals = [], []
    for key in ("name", "floor", "wing", "room_type", "capacity", "status"):
        if key in payload and payload[key] is not None:
            if key == "status" and payload[key] not in ("available", "maintenance", "locked"):
                raise HTTPException(status_code=400, detail="Invalid room status.")
            sets.append(f"{key}=?")
            vals.append(payload[key])
    if "amenities" in payload and isinstance(payload["amenities"], list):
        sets.append("amenities_json=?")
        vals.append(json.dumps(payload["amenities"]))
    if not sets:
        return _room(r)
    vals.append(room_id)
    db.execute(f"UPDATE workplace_rooms SET {', '.join(sets)} WHERE id=?", tuple(vals))
    db.audit(ceo["username"], "update_room", "room", room_id, {"fields": list(payload.keys())})
    events.publish("workplace_updated", {"kind": "room", "id": room_id})
    return _room(db.one("SELECT * FROM workplace_rooms WHERE id=?", (room_id,)))


@router.get("/bookings")
def list_bookings(limit: int = Query(200, le=500), ceo=security.CEO) -> list[dict]:
    return db.rows(
        """SELECT b.*, r.name AS room_name, r.code AS room_code, r.floor,
                  e.name AS organizer_name
           FROM room_bookings b JOIN workplace_rooms r ON r.id=b.room_id
           LEFT JOIN employees e ON e.id=b.organizer_employee_id
           ORDER BY b.start_at DESC LIMIT ?""", (limit,))


def _check_conflict(room_id: int, start: str, end: str, exclude_id: int | None = None) -> None:
    conflict = db.one(
        """SELECT id, title, start_at, end_at FROM room_bookings
           WHERE room_id=? AND status='confirmed' AND start_at < ? AND end_at > ?
             AND (? IS NULL OR id != ?)""",
        (room_id, _norm(end), _norm(start), exclude_id, exclude_id))
    if conflict:
        raise HTTPException(status_code=409, detail=f"Room already booked: {conflict['title']} ({conflict['start_at']}–{conflict['end_at']}).")


@router.post("/bookings", status_code=201)
def create_booking(payload: models.BookingCreate, ceo=security.CEO) -> dict:
    start, end = _norm(payload.start_at), _norm(payload.end_at)
    if _dt(end) <= _dt(start):
        raise HTTPException(status_code=400, detail="end_at must be after start_at.")
    room = db.one("SELECT * FROM workplace_rooms WHERE id=?", (payload.room_id,))
    if not room:
        raise HTTPException(status_code=404, detail="Room not found.")
    if room["status"] != "available":
        raise HTTPException(status_code=409, detail=f"Room is {room['status']}.")
    _check_conflict(payload.room_id, start, end)
    with db.transaction() as conn:
        cur = conn.execute(
            """INSERT INTO room_bookings (room_id, title, organizer_employee_id, start_at, end_at)
               VALUES (?,?,?,?,?)""",
            (payload.room_id, payload.title, payload.organizer_employee_id, start, end))
        bid = int(cur.lastrowid)
        db.audit(ceo["username"], "create_booking", "booking", bid, {"room_id": payload.room_id})
        db.activity("room_booked", f"Booked {room['name']}: {payload.title}",
                    {"booking_id": bid, "room_id": payload.room_id}, actor=ceo["username"],
                    entity_type="booking", entity_id=bid, conn=conn)
    events.publish("workplace_updated", {"kind": "booking", "id": bid})
    return db.one("SELECT * FROM room_bookings WHERE id=?", (bid,))


@router.delete("/bookings/{booking_id}")
def cancel_booking(booking_id: int, ceo=security.CEO) -> dict:
    b = db.one("SELECT * FROM room_bookings WHERE id=?", (booking_id,))
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found.")
    db.execute("UPDATE room_bookings SET status='cancelled' WHERE id=?", (booking_id,))
    db.audit(ceo["username"], "cancel_booking", "booking", booking_id)
    events.publish("workplace_updated", {"kind": "booking", "id": booking_id})
    return {"ok": True}


@router.get("/meetings")
def list_meetings(limit: int = Query(200, le=500), ceo=security.CEO) -> list[dict]:
    return [_meeting(m) for m in db.rows("SELECT * FROM meetings ORDER BY scheduled_at DESC, id DESC LIMIT ?", (limit,))]


@router.post("/meetings", status_code=201)
def create_meeting(payload: models.MeetingCreate, ceo=security.CEO) -> dict:
    start = _norm(payload.scheduled_at)
    end = _norm((_dt(start) + timedelta(minutes=payload.duration_min)).isoformat())
    if payload.room_id:
        room = db.one("SELECT * FROM workplace_rooms WHERE id=?", (payload.room_id,))
        if not room or room["status"] != "available":
            raise HTTPException(status_code=400, detail="Selected room is unavailable.")
        _check_conflict(payload.room_id, start, end)
    if payload.host_employee_id and not db.one("SELECT 1 FROM employees WHERE id=?", (payload.host_employee_id,)):
        raise HTTPException(status_code=400, detail="Host employee not found.")
    attendees = list(dict.fromkeys(payload.attendee_ids))
    if attendees:
        found = {r["id"] for r in db.rows(f"SELECT id FROM employees WHERE id IN ({','.join('?' for _ in attendees)})", tuple(attendees))}
        if len(found) != len(attendees):
            raise HTTPException(status_code=400, detail="One or more attendees were not found.")
    with db.transaction() as conn:
        cur = conn.execute(
            """INSERT INTO meetings (title, room_id, host_employee_id, scheduled_at, duration_min,
               attendee_ids_json, agenda, status, created_by) VALUES (?,?,?,?,?,?,?,'scheduled',?)""",
            (payload.title, payload.room_id, payload.host_employee_id, start, payload.duration_min,
             json.dumps(attendees), payload.agenda, ceo["username"]))
        mid = int(cur.lastrowid)
        if payload.room_id:
            conn.execute(
                """INSERT INTO room_bookings (room_id, meeting_id, title, organizer_employee_id, start_at, end_at)
                   VALUES (?,?,?,?,?,?)""",
                (payload.room_id, mid, payload.title, payload.host_employee_id, start, end))
        db.audit(ceo["username"], "create_meeting", "meeting", mid, {"title": payload.title})
        db.activity("meeting_scheduled", f"Meeting scheduled: {payload.title}", {"meeting_id": mid},
                    actor=ceo["username"], entity_type="meeting", entity_id=mid, conn=conn)
    events.publish("workplace_updated", {"kind": "meeting", "id": mid})
    return _meeting(db.one("SELECT * FROM meetings WHERE id=?", (mid,)))


@router.patch("/meetings/{meeting_id}")
def update_meeting(meeting_id: int, payload: dict, ceo=security.CEO) -> dict:
    m = db.one("SELECT * FROM meetings WHERE id=?", (meeting_id,))
    if not m:
        raise HTTPException(status_code=404, detail="Meeting not found.")
    status = payload.get("status")
    if status not in (None, "scheduled", "in_progress", "completed", "cancelled"):
        raise HTTPException(status_code=400, detail="Invalid meeting status.")
    sets, vals = [], []
    for k in ("title", "agenda", "scheduled_at", "duration_min", "room_id", "host_employee_id"):
        if k in payload and payload[k] is not None:
            sets.append(f"{k}=?")
            vals.append(_norm(payload[k]) if k == "scheduled_at" else payload[k])
    if "attendee_ids" in payload and isinstance(payload["attendee_ids"], list):
        sets.append("attendee_ids_json=?")
        vals.append(json.dumps(list(dict.fromkeys(payload["attendee_ids"]))))
    if status:
        sets.append("status=?")
        vals.append(status)
    if not sets:
        return _meeting(m)
    sets.append("updated_at=?")
    vals.extend([db.utcnow(), meeting_id])
    db.execute(f"UPDATE meetings SET {', '.join(sets)} WHERE id=?", tuple(vals))
    if status == "cancelled":
        db.execute("UPDATE room_bookings SET status='cancelled' WHERE meeting_id=?", (meeting_id,))
    db.audit(ceo["username"], "update_meeting", "meeting", meeting_id, {"fields": list(payload.keys())})
    events.publish("workplace_updated", {"kind": "meeting", "id": meeting_id})
    return _meeting(db.one("SELECT * FROM meetings WHERE id=?", (meeting_id,)))


@router.post("/meetings/{meeting_id}/complete")
def complete_meeting(meeting_id: int, payload: models.MeetingComplete, ceo=security.CEO) -> dict:
    """Record real minutes/decisions and convert action items into auto-routed CEO tasks."""
    m = db.one("SELECT * FROM meetings WHERE id=?", (meeting_id,))
    if not m:
        raise HTTPException(status_code=404, detail="Meeting not found.")
    created_tasks = []
    with db.transaction() as conn:
        conn.execute(
            """UPDATE meetings SET status='completed', minutes=?, decisions_json=?, action_items_json=?,
               updated_at=? WHERE id=?""",
            (payload.minutes, json.dumps(payload.decisions), json.dumps(payload.action_items),
             db.utcnow(), meeting_id))
        conn.execute("UPDATE room_bookings SET status='cancelled' WHERE meeting_id=? AND end_at>?",
                     (meeting_id, db.utcnow()))
        db.audit(ceo["username"], "complete_meeting", "meeting", meeting_id,
                 {"decisions": len(payload.decisions), "action_items": len(payload.action_items)})
        db.activity("meeting_completed", f"Meeting concluded: {m['title']}",
                    {"meeting_id": meeting_id, "action_items": len(payload.action_items)},
                    actor=ceo["username"], entity_type="meeting", entity_id=meeting_id, conn=conn)
    for item in payload.action_items:
        if not str(item).strip():
            continue
        from .tasks import suggest_assignee
        emp = suggest_assignee(str(item))
        host = db.one("SELECT department_id FROM employees WHERE id=?", (m.get("host_employee_id"),)) if m.get("host_employee_id") else None
        dept_id = (emp["department_id"] if emp else None) or (host["department_id"] if host else None) \
            or (db.one("SELECT id FROM departments WHERE code='EXEC'") or {}).get("id")
        status = "assigned" if emp else "pending"
        with db.transaction() as conn:
            cur = conn.execute(
                """INSERT INTO tasks (title, description, department_id, assigned_employee_id, created_by,
                   priority, status, sensitivity) VALUES (?,?,?,?,'CEO','medium',?,'internal')""",
                (str(item).strip()[:200], f"Action item from meeting #{meeting_id}: {m['title']}",
                 dept_id, emp["id"] if emp else None, status))
            tid = int(cur.lastrowid)
            db.task_log(tid, f"Created from meeting #{meeting_id} action items"
                        + (f"; auto-routed to {emp['name']}" if emp else ""), "info",
                        emp["id"] if emp else None, conn=conn)
        created_tasks.append(tid)
        runner.kick()
    events.publish("workplace_updated", {"kind": "meeting", "id": meeting_id})
    return _meeting(db.one("SELECT * FROM meetings WHERE id=?", (meeting_id,))) | {"created_task_ids": created_tasks}


# ---------------------------------------------------------------------------
# Security desk: access logs & incidents
# ---------------------------------------------------------------------------

@router.get("/access")
def list_access(limit: int = Query(200, le=500), ceo=security.CEO) -> list[dict]:
    return db.rows(
        """SELECT a.*, e.name AS employee_name, h.name AS host_name
           FROM access_logs a LEFT JOIN employees e ON e.id=a.employee_id
           LEFT JOIN employees h ON h.id=a.host_employee_id
           ORDER BY a.id DESC LIMIT ?""", (limit,))


@router.post("/access/check-in", status_code=201)
def access_check_in(payload: models.AccessCheckIn, ceo=security.CEO) -> dict:
    emp_id = payload.employee_id
    badge = payload.badge_no.strip()
    person_name = payload.person_name.strip()
    if payload.person_type == "employee":
        emp = db.one("SELECT * FROM employees WHERE id=?", (emp_id,)) if emp_id else None
        if not emp and badge:
            emp = db.one("SELECT * FROM employees WHERE badge_no=?", (badge,))
        if not emp:
            raise HTTPException(status_code=400, detail="Employee not found by ID or badge number.")
        emp_id = emp["id"]
        person_name, badge = emp["name"], emp["badge_no"]
    if payload.host_employee_id and not db.one("SELECT 1 FROM employees WHERE id=?", (payload.host_employee_id,)):
        raise HTTPException(status_code=400, detail="Host employee not found.")
    with db.transaction() as conn:
        cur = conn.execute(
            """INSERT INTO access_logs (person_type, person_name, badge_no, employee_id, host_employee_id,
               gate, purpose, status, recorded_by) VALUES (?,?,?,?,?,?,?,'checked_in',?)""",
            (payload.person_type, person_name, badge, emp_id, payload.host_employee_id,
             payload.gate, payload.purpose, ceo["username"]))
        aid = int(cur.lastrowid)
        db.audit(ceo["username"], "access_check_in", "access_log", aid,
                 {"person": person_name, "type": payload.person_type, "gate": payload.gate})
        db.activity("access_check_in", f"Checked in: {person_name} ({payload.person_type})",
                    {"access_id": aid, "gate": payload.gate}, actor=ceo["username"],
                    entity_type="access", entity_id=aid, conn=conn)
    events.publish("workplace_updated", {"kind": "access", "id": aid})
    return db.one("SELECT * FROM access_logs WHERE id=?", (aid,))


@router.post("/access/check-out")
def access_check_out(payload: models.AccessCheckOut, ceo=security.CEO) -> dict:
    row = None
    if payload.log_id:
        row = db.one("SELECT * FROM access_logs WHERE id=? AND status='checked_in'", (payload.log_id,))
    elif payload.badge_no:
        row = db.one("SELECT * FROM access_logs WHERE badge_no=? AND status='checked_in' ORDER BY id DESC LIMIT 1",
                     (payload.badge_no.strip(),))
    elif payload.person_name:
        row = db.one("SELECT * FROM access_logs WHERE person_name=? AND status='checked_in' ORDER BY id DESC LIMIT 1",
                     (payload.person_name.strip(),))
    if not row:
        raise HTTPException(status_code=404, detail="Active check-in record not found.")
    now = db.utcnow()
    db.execute("UPDATE access_logs SET status='checked_out', checked_out_at=? WHERE id=?", (now, row["id"]))
    db.audit(ceo["username"], "access_check_out", "access_log", row["id"], {"person": row["person_name"]})
    events.publish("workplace_updated", {"kind": "access", "id": row["id"]})
    return db.one("SELECT * FROM access_logs WHERE id=?", (row["id"],))


@router.get("/incidents")
def list_incidents(limit: int = Query(200, le=500), ceo=security.CEO) -> list[dict]:
    return db.rows(
        """SELECT i.*, e.name AS assigned_employee_name
           FROM security_incidents i LEFT JOIN employees e ON e.id=i.assigned_employee_id
           ORDER BY CASE i.status WHEN 'open' THEN 0 WHEN 'investigating' THEN 1 ELSE 2 END, i.id DESC LIMIT ?""",
        (limit,))


@router.post("/incidents", status_code=201)
def create_incident(payload: models.IncidentCreate, ceo=security.CEO) -> dict:
    if payload.assigned_employee_id and not db.one("SELECT 1 FROM employees WHERE id=?", (payload.assigned_employee_id,)):
        raise HTTPException(status_code=400, detail="Assigned employee not found.")
    with db.transaction() as conn:
        cur = conn.execute(
            """INSERT INTO security_incidents (title, description, severity, status, reported_by, assigned_employee_id)
               VALUES (?,?,?,'open',?,?)""",
            (payload.title, payload.description, payload.severity, ceo["username"], payload.assigned_employee_id))
        iid = int(cur.lastrowid)
        db.audit(ceo["username"], "create_incident", "incident", iid, {"severity": payload.severity})
        db.activity("security_incident", f"Security incident opened ({payload.severity}): {payload.title}",
                    {"incident_id": iid, "severity": payload.severity},
                    severity="critical" if payload.severity == "critical" else "warn",
                    actor=ceo["username"], entity_type="incident", entity_id=iid, conn=conn)
    events.publish("workplace_updated", {"kind": "incident", "id": iid})
    return db.one("SELECT * FROM security_incidents WHERE id=?", (iid,))


@router.patch("/incidents/{incident_id}")
def update_incident(incident_id: int, payload: models.IncidentUpdate, ceo=security.CEO) -> dict:
    inc = db.one("SELECT * FROM security_incidents WHERE id=?", (incident_id,))
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found.")
    sets, vals = [], []
    if payload.status:
        sets.append("status=?")
        vals.append(payload.status)
    if payload.resolution is not None:
        sets.append("resolution=?")
        vals.append(payload.resolution)
    if payload.status == "resolved":
        sets.append("resolved_at=?")
        vals.append(db.utcnow())
    if sets:
        vals.append(incident_id)
        db.execute(f"UPDATE security_incidents SET {', '.join(sets)} WHERE id=?", tuple(vals))
    db.audit(ceo["username"], "update_incident", "incident", incident_id, payload.model_dump(exclude_unset=True))
    events.publish("workplace_updated", {"kind": "incident", "id": incident_id})
    return db.one("SELECT * FROM security_incidents WHERE id=?", (incident_id,))


# ---------------------------------------------------------------------------
# Company announcements & PA desk
# ---------------------------------------------------------------------------

@router.get("/announcements")
def list_announcements(ceo=security.CEO) -> list[dict]:
    return db.rows("SELECT * FROM announcements ORDER BY pinned DESC, id DESC LIMIT 100")


@router.post("/announcements", status_code=201)
def create_announcement(payload: models.AnnouncementCreate, ceo=security.CEO) -> dict:
    with db.transaction() as conn:
        cur = conn.execute("INSERT INTO announcements (title, body, created_by, pinned) VALUES (?,?,?,?)",
                           (payload.title, payload.body, ceo["username"], 1 if payload.pinned else 0))
        aid = int(cur.lastrowid)
        db.audit(ceo["username"], "create_announcement", "announcement", aid)
        db.activity("announcement", f"Company notice: {payload.title}", {"announcement_id": aid},
                    actor=ceo["username"], entity_type="announcement", entity_id=aid, conn=conn)
    events.publish("workplace_updated", {"kind": "announcement", "id": aid})
    return db.one("SELECT * FROM announcements WHERE id=?", (aid,))


@router.delete("/announcements/{announcement_id}")
def delete_announcement(announcement_id: int, ceo=security.CEO) -> dict:
    db.execute("DELETE FROM announcements WHERE id=?", (announcement_id,))
    db.audit(ceo["username"], "delete_announcement", "announcement", announcement_id)
    events.publish("workplace_updated", {"kind": "announcement", "id": announcement_id})
    return {"ok": True}


def _company_context() -> str:
    """Ground the PA in verified platform records only — no invented data."""
    o = overview({"username": "CEO"})
    lines = [
        f"Company: {db.get_setting('company_name', 'Atlas Global Technologies')} (MNC-style IT & AI delivery).",
        "Delivery lifecycle: G0 Discovery -> G1 Architecture -> G2 Implementation (real local files in data/projects/) "
        "-> G3 QA & Assurance -> G4 Release & Handover (CEO approval required for publish/deploy).",
        "VERIFIED COMPANY STATE (from platform database; do not invent anything not listed here):",
        f"Active employees: {o['employees']['active']} / {o['employees']['total']}; departments: {o['departments']}.",
        f"Pending CEO approvals: {o['pending_approvals']}; open security incidents: {o['open_incidents']}.",
        f"Access events today: {o['access_events_today']}; available rooms: {o['rooms']['available']} / {o['rooms']['total']}.",
        "Task counts: " + ", ".join(f"{k}={v}" for k, v in o["tasks_by_status"].items()),
        "Upcoming meetings: " + ("; ".join(
            f"#{m['id']} {m['title']} at {m['scheduled_at']} in {m['room_name'] or 'TBD'}"
            for m in o["upcoming_meetings"]) or "none scheduled"),
        "Department headcount: " + "; ".join(f"{d['code']}={d['employees']}" for d in o["floors"]),
        "Rooms: " + "; ".join(
            f"{r['code']} {r['name']} ({r['floor']}, cap {r['capacity']}, {r['status']})"
            for r in db.rows("SELECT code, name, floor, capacity, status FROM workplace_rooms ORDER BY id")),
    ]
    return "\n".join(lines)


@router.post("/pa/ask")
async def ask_pa(payload: models.PARequest, ceo=security.CEO) -> dict:
    """Real AI response from the Executive Personal Assistant (PA Evelyn), grounded in platform records."""
    pa = _find_pa()
    if not pa:
        raise HTTPException(status_code=404, detail="PA employee not found.")
    messages = [ChatMessage("user",
        f"{_company_context()}\n\nCEO REQUEST: {payload.message}\n\n"
        "OUTPUT RULES: Respond concisely as the CEO's Personal Assistant using only verified state above. "
        "If a sensitive external action is needed, append a machine-readable block: "
        "<<ACTION_REQUEST type=send_email>>{\"summary\":\"...\",\"to\":\"...\",\"subject\":\"...\",\"body\":\"...\"}<</ACTION_REQUEST>> "
        "Never claim an action was executed or invent meetings, metrics or approvals.")]
    try:
        result = await call_for_employee(pa, pa["system_prompt"], messages, temperature=float(pa["temperature"] or 0.3))
    except ProviderError as e:
        raise HTTPException(status_code=503 if getattr(e, "retryable", True) else 400, detail=str(e))
    actions = approvals.parse_action_requests(result.text, None, pa["id"])
    db.audit(ceo["username"], "pa_ask", "employee", pa["id"], {"message": payload.message[:300]})
    db.activity("pa_response", f"PA Evelyn responded to CEO request", {"provider": result.provider_id,
                "tokens": result.total_tokens, "approvals": len(actions)},
                actor=pa["name"], entity_type="employee", entity_id=pa["id"])
    events.publish("workplace_updated", {"kind": "pa", "employee_id": pa["id"]})

    task = None
    if payload.create_task:
        from .tasks import suggest_assignee
        from ..engine import deliverables
        emp = suggest_assignee(payload.message)
        dept_id = emp["department_id"] if emp else pa["department_id"]
        title = payload.message[:200]
        instructions = deliverables.augment_instructions(title, payload.message, None)
        with db.transaction() as conn:
            cur = conn.execute(
                """INSERT INTO tasks (title, description, instructions, department_id, assigned_employee_id, created_by,
                   priority, status, sensitivity) VALUES (?,?,?,?,?,'CEO','medium',?,'internal')""",
                (title, "Created via PA Desk. " + result.text[:1500], instructions,
                 dept_id, emp["id"] if emp else None, "assigned" if emp else "pending"))
            tid = int(cur.lastrowid)
            db.task_log(tid, "Created via PA Desk" + (f"; auto-routed to {emp['name']}" if emp else ""),
                        "info", emp["id"] if emp else None, conn=conn)
        runner.kick()
        task = db.one("SELECT id, title, status, assigned_employee_id FROM tasks WHERE id=?", (tid,))
    return {"response": result.text, "provider": result.provider_id, "model": result.model,
            "tokens": result.total_tokens, "approval_ids": [a["id"] for a in actions], "task": task}
