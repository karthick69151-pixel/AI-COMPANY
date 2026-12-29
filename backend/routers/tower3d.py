"""3D Company Tower — live architectural model of Atlas Global Technologies.

Powers the scroll-scrubbed 3D skyscraper experience. Every floor, person, room,
task, training session and approval comes from verified SQLite records.
CEO directives from inside a floor create real routed tasks via task_router.
"""
from __future__ import annotations

import re
from collections import Counter
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .. import db, models, security
from ..engine import events
from . import tasks as task_router

router = APIRouter(prefix="/api/tower3d", tags=["tower3d"])

GOLD = "#d4af6a"
OPEN_STATUSES = ("pending", "assigned", "in_progress", "waiting_for_approval")

# Canonical floor placement from employee office assignments (Floors 1-12; Floor 2 is Workplace 2).
DEPT_FLOOR_MAP: dict[str, int] = {
    "SEC": 1,
    "LEG": 3,
    "OPS": 4,
    "ITD": 5,
    "RES": 6,
    "HR": 7,
    "SUP": 8,
    "MKT": 9,
    "SAL": 10,
    "FIN": 11,
    "EXEC": 12,
}

DEPT_HEAD_FALLBACK_ACCENT = GOLD


class FloorDirective(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(default="", max_length=4000)
    instructions: str = Field(default="", max_length=12000)
    priority: Literal["low", "medium", "high", "critical"] = "medium"
    employee_id: int | None = None


def _floor_from_office(office: str | None) -> int | None:
    if not office:
        return None
    m = re.search(r"floor\s+(\d+)", office, re.IGNORECASE)
    return int(m.group(1)) if m else None


def _skills_counter(employees: list[dict[str, Any]], limit: int = 8) -> list[dict[str, Any]]:
    counter: Counter[str] = Counter()
    for e in employees:
        for s in db.json_loads(e.get("skills_json"), []) or []:
            if isinstance(s, str) and s.strip():
                counter[s.strip().replace("_", " ")] += 1
    return [{"name": name, "count": n} for name, n in counter.most_common(limit)]


def _rooms_for_floor(floor_label: str) -> list[dict[str, Any]]:
    rows = db.rows(
        "SELECT id, code, name, floor, wing, room_type, capacity, amenities_json, status "
        "FROM workplace_rooms WHERE floor=? ORDER BY id",
        (floor_label,),
    )
    for r in rows:
        r["amenities"] = db.json_loads(r.pop("amenities_json"), []) or []
    return rows


def _meetings_for_floor(floor_label: str) -> list[dict[str, Any]]:
    rows = db.rows(
        """SELECT m.id, m.title, m.status, m.scheduled_at, m.duration_min, m.attendee_ids_json,
                  r.name AS room_name, r.code AS room_code
           FROM meetings m JOIN workplace_rooms r ON r.id=m.room_id
           WHERE r.floor=? AND m.status IN ('scheduled','in_progress')
           ORDER BY m.status='in_progress' DESC, m.scheduled_at LIMIT 5""",
        (floor_label,),
    )
    for m in rows:
        m["attendee_count"] = len(db.json_loads(m.pop("attendee_ids_json"), []) or [])
    return rows


def _task_brief(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        {
            "id": t["id"],
            "title": t["title"],
            "status": t["status"],
            "priority": t["priority"],
            "progress": int(t.get("progress") or 0),
            "assignee_name": t.get("assignee_name"),
            "assignee_code": t.get("assignee_code"),
            "updated_at": t.get("updated_at"),
        }
        for t in rows
    ]


def _attach_current_tasks(people: list[dict[str, Any]]) -> None:
    if not people:
        return
    ids = [p["id"] for p in people]
    placeholders = ",".join("?" for _ in ids)
    tasks = db.rows(
        f"""SELECT id, title, status, progress, assigned_employee_id
            FROM tasks
            WHERE assigned_employee_id IN ({placeholders})
              AND status IN ('in_progress','assigned','pending','waiting_for_approval')
            ORDER BY CASE status WHEN 'in_progress' THEN 0 WHEN 'assigned' THEN 1 ELSE 2 END, updated_at DESC""",
        tuple(ids),
    )
    by_emp: dict[int, dict[str, Any]] = {}
    for t in tasks:
        eid = t["assigned_employee_id"]
        if eid not in by_emp:
            by_emp[eid] = {
                "id": t["id"], "title": t["title"], "status": t["status"],
                "progress": int(t["progress"] or 0),
            }
    for p in people:
        p["current_task"] = by_emp.get(p["id"])


def _person_row(e: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": e["id"],
        "code": e["employee_id"],
        "name": e["name"],
        "designation": e["designation"],
        "job_level": e.get("job_level") or "",
        "status": e["status"],
        "office": e.get("office") or "",
        "badge_no": e.get("badge_no"),
        "provider_id": e.get("provider_id"),
        "model": e.get("model"),
        "department_id": e.get("department_id"),
        "skills": (db.json_loads(e.get("skills_json"), []) or [])[:5],
        "is_coo": bool(e.get("is_coo")),
    }


def _company_summary() -> dict[str, Any]:
    emp = db.one(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS active FROM employees"
    ) or {"total": 0, "active": 0}
    open_marks = ",".join("?" for _ in OPEN_STATUSES)
    tasks_open = db.one(f"SELECT COUNT(*) AS n FROM tasks WHERE status IN ({open_marks})", OPEN_STATUSES)["n"]
    tasks_running = db.one("SELECT COUNT(*) AS n FROM tasks WHERE status='in_progress'")["n"]
    tasks_done = db.one("SELECT COUNT(*) AS n FROM tasks WHERE status='completed'")["n"]
    approvals_pending = db.one("SELECT COUNT(*) AS n FROM approvals WHERE status='pending'")["n"]
    rooms = db.one(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN status='available' THEN 1 ELSE 0 END) AS available FROM workplace_rooms"
    ) or {"total": 0, "available": 0}
    floor_count = db.one("SELECT COUNT(*) AS n FROM floor_agents")["n"]
    training_active = db.one("SELECT COUNT(*) AS n FROM training_sessions WHERE status='in_progress'")["n"]
    depts = db.one("SELECT COUNT(*) AS n FROM departments WHERE status='active'")["n"]
    return {
        "name": "Atlas Global Technologies",
        "tagline": "Global AI Delivery & Engineering Headquarters",
        "paused": db.get_setting("emergency_pause") == "1",
        "demo_mode": db.get_setting("demo_mode") == "1",
        "employees_total": int(emp["total"] or 0),
        "employees_active": int(emp["active"] or 0),
        "departments": int(depts or 0),
        "tasks_open": int(tasks_open or 0),
        "tasks_running": int(tasks_running or 0),
        "tasks_completed": int(tasks_done or 0),
        "approvals_pending": int(approvals_pending or 0),
        "rooms_total": int(rooms["total"] or 0),
        "rooms_available": int(rooms["available"] or 0),
        "floor_agents": int(floor_count or 0),
        "training_active": int(training_active or 0),
    }


@router.get("/overview")
def tower_overview(ceo=security.CEO) -> dict[str, Any]:
    summary = _company_summary()
    departments = {d["code"]: d for d in db.rows("SELECT * FROM departments WHERE status='active'")}
    code_by_floor = {v: k for k, v in DEPT_FLOOR_MAP.items()}

    floor_agent_rows = db.rows(
        """SELECT f.role AS floor_role, f.zone, f.desk_slot, f.trained, f.joined_at,
                  e.id, e.employee_id, e.name, e.designation, e.department_id, e.job_level,
                  e.office, e.status, e.provider_id, e.model, e.badge_no, e.is_coo, e.skills_json,
                  d.code AS home_dept_code
           FROM floor_agents f JOIN employees e ON e.id=f.employee_id
           LEFT JOIN departments d ON d.id=e.department_id
           ORDER BY f.desk_slot, f.id"""
    )
    floor_agent_emp_ids = {r["id"] for r in floor_agent_rows}

    active_training = db.rows(
        """SELECT ts.id, ts.topic, ts.status, ts.created_at, ts.attendee_ids_json,
                  m.name AS mentor_name, m.employee_id AS mentor_code, m.id AS mentor_id
           FROM training_sessions ts JOIN employees m ON m.id=ts.mentor_employee_id
           ORDER BY CASE ts.status WHEN 'in_progress' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END, ts.id DESC
           LIMIT 8"""
    )
    for s in active_training:
        s["attendee_count"] = len(db.json_loads(s.pop("attendee_ids_json"), []) or [])

    floors: list[dict[str, Any]] = []

    # Level 0 — Ground Arrival Plaza
    floors.append({
        "key": "plaza",
        "level": 0,
        "floor_number": 0,
        "label": "Ground Plaza",
        "title": "Atlas Arrival Plaza",
        "wing": "Campus Grounds · Global HQ",
        "accent": GOLD,
        "kind": "plaza",
        "icon": "Building2",
        "description": "Main campus arrival plaza beneath the Atlas Global Technologies skyscraper. Scroll to fly up through every department floor.",
        "department": None,
        "office": "Atlas Global Campus · Ground Level",
        "stats": {
            "headcount": summary["employees_total"],
            "active": summary["employees_active"],
            "open_tasks": summary["tasks_open"],
            "in_progress": summary["tasks_running"],
            "completed": summary["tasks_completed"],
            "rooms_count": summary["rooms_total"],
        },
        "skills": [],
        "job_levels": {},
        "rooms": [],
        "meetings": [],
        "people": [],
        "tasks": _task_brief(db.rows(
            """SELECT t.id, t.title, t.status, t.priority, t.progress, t.updated_at,
                      e.name AS assignee_name, e.employee_id AS assignee_code
               FROM tasks t LEFT JOIN employees e ON e.id=t.assigned_employee_id
               ORDER BY CASE WHEN t.status='in_progress' THEN 0 WHEN t.status='assigned' THEN 1 ELSE 2 END,
                        t.updated_at DESC LIMIT 6"""
        )),
        "training_sessions": [],
    })

    # Levels 1..12 — Department floors and Workplace 2 training deck
    for n in range(1, 13):
        label = f"Floor {n}"
        rooms = _rooms_for_floor(label)
        meetings = _meetings_for_floor(label)

        if n == 2:
            people = []
            for r in floor_agent_rows:
                p = _person_row(r)
                p.update({
                    "floor_role": r["floor_role"],
                    "zone": r["zone"],
                    "trained": int(r["trained"] or 0),
                    "home_dept_code": r.get("home_dept_code"),
                    "presence": "training_floor",
                })
                people.append(p)
            _attach_current_tasks(people)
            mentor_ids = {s["mentor_id"] for s in active_training if s["status"] == "in_progress"}
            interns = sum(1 for r in floor_agent_rows if r["floor_role"] == "intern")
            trained = sum(1 for r in floor_agent_rows if int(r["trained"] or 0) == 1)
            f2_tasks: list[dict[str, Any]] = []
            if floor_agent_emp_ids:
                marks = ",".join("?" for _ in floor_agent_emp_ids)
                f2_tasks = _task_brief(db.rows(
                    f"""SELECT t.id, t.title, t.status, t.priority, t.progress, t.updated_at,
                              e.name AS assignee_name, e.employee_id AS assignee_code
                       FROM tasks t LEFT JOIN employees e ON e.id=t.assigned_employee_id
                       WHERE t.assigned_employee_id IN ({marks})
                       ORDER BY t.updated_at DESC LIMIT 6""",
                    tuple(floor_agent_emp_ids),
                ))
            floors.append({
                "key": "floor-2",
                "level": n,
                "floor_number": n,
                "label": label,
                "title": "Workplace 2 · Training Deck",
                "wing": "Skills Academy & Onboarding",
                "accent": GOLD,
                "kind": "training_deck",
                "icon": "GraduationCap",
                "description": "Dedicated 3D skills academy where senior mentors train interns and newly admitted agents practice on supervised jobs.",
                "department": None,
                "office": "Floor 2 · Workplace 2 Training Deck",
                "stats": {
                    "headcount": len(people),
                    "active": sum(1 for p in people if p["status"] == "active"),
                    "interns": interns,
                    "trained": trained,
                    "training_active": sum(1 for s in active_training if s["status"] == "in_progress"),
                    "rooms_count": len(rooms),
                },
                "skills": _skills_from_people(people),
                "job_levels": {},
                "rooms": rooms,
                "meetings": meetings,
                "people": people,
                "mentor_ids": sorted(mentor_ids),
                "tasks": f2_tasks,
                "training_sessions": active_training,
            })
            continue

        code = code_by_floor.get(n)
        dept = departments.get(code) if code else None
        dept_id = dept["id"] if dept else None
        floor_people_raw = []
        if dept_id:
            floor_people_raw = db.rows(
                "SELECT * FROM employees WHERE department_id=? ORDER BY is_coo DESC, id LIMIT 48",
                (dept_id,),
            )
        people = []
        desk_count = 0
        levels_counter: Counter[str] = Counter()
        for e in floor_people_raw:
            p = _person_row(e)
            # Prefer explicit office floor if present, else canonical department floor
            p_floor = _floor_from_office(e.get("office")) or n
            on_training = e["id"] in floor_agent_emp_ids
            p["presence"] = "training_floor" if on_training else "desk"
            p["floor_number"] = p_floor
            if not on_training:
                desk_count += 1
            if e.get("job_level"):
                levels_counter[str(e["job_level"])] += 1
            people.append(p)
        _attach_current_tasks(people)

        head = None
        if dept and dept.get("head_employee_id"):
            h = db.one("SELECT id, employee_id, name, designation FROM employees WHERE id=?", (dept["head_employee_id"],))
            if h:
                head = {"id": h["id"], "code": h["employee_id"], "name": h["name"], "designation": h["designation"]}

        open_marks = ",".join("?" for _ in OPEN_STATUSES)
        t_stats = db.one(
            f"SELECT COUNT(*) AS total, "
            f"SUM(CASE WHEN status IN ({open_marks}) THEN 1 ELSE 0 END) AS open_n, "
            f"SUM(CASE WHEN status='in_progress' THEN 1 ELSE 0 END) AS running_n, "
            f"SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS done_n "
            f"FROM tasks WHERE department_id=?",
            (*OPEN_STATUSES, dept_id),
        ) if dept_id else {"open_n": 0, "running_n": 0, "done_n": 0}

        dept_tasks = _task_brief(db.rows(
            """SELECT t.id, t.title, t.status, t.priority, t.progress, t.updated_at,
                      e.name AS assignee_name, e.employee_id AS assignee_code
               FROM tasks t LEFT JOIN employees e ON e.id=t.assigned_employee_id
               WHERE t.department_id=?
               ORDER BY CASE WHEN t.status='in_progress' THEN 0 WHEN t.status='assigned' THEN 1
                             WHEN t.status='pending' THEN 2 ELSE 3 END, t.updated_at DESC LIMIT 6""",
            (dept_id,),
        )) if dept_id else []

        office_label = next((p["office"] for p in people if p["office"]), label)
        floors.append({
            "key": f"floor-{n}",
            "level": n,
            "floor_number": n,
            "label": label,
            "title": dept["name"] if dept else label,
            "wing": _wing_from_office(office_label) or (rooms[0]["wing"] if rooms else (dept["name"] if dept else label)),
            "accent": (dept.get("accent") or GOLD) if dept else GOLD,
            "kind": "department",
            "icon": (dept.get("icon") or "Building") if dept else "Building",
            "description": dept["description"] if dept else "",
            "department": {
                "id": dept_id,
                "code": dept["code"] if dept else code,
                "name": dept["name"] if dept else label,
                "description": dept["description"] if dept else "",
                "icon": dept.get("icon") if dept else None,
                "accent": dept.get("accent") if dept else GOLD,
                "head": head,
            } if dept else None,
            "office": office_label,
            "stats": {
                "headcount": len(floor_people_raw),
                "on_desk": desk_count,
                "active": sum(1 for p in people if p["status"] == "active"),
                "open_tasks": int(t_stats["open_n"] or 0),
                "in_progress": int(t_stats["running_n"] or 0),
                "completed": int(t_stats["done_n"] or 0),
                "rooms_count": len(rooms),
            },
            "skills": _skills_counter(floor_people_raw),
            "job_levels": dict(levels_counter),
            "rooms": rooms,
            "meetings": meetings,
            "people": people,
            "tasks": dept_tasks,
            "training_sessions": [],
        })

    # Level 13 — Rooftop Sky Summit
    pending_approvals = db.rows(
        """SELECT a.id, a.action_type, a.action_summary, a.sensitivity, a.created_at,
                  e.name AS requester_name
           FROM approvals a LEFT JOIN employees e ON e.id=a.requested_by_employee_id
           WHERE a.status='pending' ORDER BY a.id DESC LIMIT 8"""
    )
    exec_emps = db.rows("SELECT * FROM employees WHERE department_id=(SELECT id FROM departments WHERE code='EXEC' LIMIT 1) ORDER BY is_coo DESC, id LIMIT 12")
    exec_people = [_person_row(e) for e in exec_emps]
    _attach_current_tasks(exec_people)

    floors.append({
        "key": "roof",
        "level": 13,
        "floor_number": 13,
        "label": "Sky Summit",
        "title": "Executive Sky Summit",
        "wing": "Rooftop Command & Helipad",
        "accent": GOLD,
        "kind": "roof",
        "icon": "Sparkles",
        "description": "Panoramic rooftop command deck above all departments — review executive KPIs, live company activity and pending CEO approvals.",
        "department": None,
        "office": "Rooftop · Sky Summit",
        "stats": {
            "headcount": summary["employees_total"],
            "active": summary["employees_active"],
            "approvals_pending": summary["approvals_pending"],
            "open_tasks": summary["tasks_open"],
            "in_progress": summary["tasks_running"],
            "completed": summary["tasks_completed"],
        },
        "skills": [],
        "job_levels": {},
        "rooms": [],
        "meetings": [],
        "people": exec_people,
        "tasks": [],
        "training_sessions": [],
    })

    activity = db.rows(
        "SELECT id, event_type, title, severity, actor, created_at FROM activity_events ORDER BY id DESC LIMIT 14"
    )
    return {
        "company": summary,
        "floors": floors,
        "approvals": pending_approvals,
        "activity": activity,
    }


def _wing_from_office(office: str) -> str:
    parts = re.split(r"\s*[-–—·]\s*", office, maxsplit=1)
    return parts[1].strip() if len(parts) == 2 else ""


def _skills_from_people(people: list[dict[str, Any]]) -> list[dict[str, Any]]:
    counter: Counter[str] = Counter()
    for p in people:
        for s in p.get("skills", []):
            if isinstance(s, str) and s.strip():
                counter[s.strip().replace("_", " ")] += 1
    return [{"name": n, "count": c} for n, c in counter.most_common(8)]


@router.post("/floors/{floor_key}/directive", status_code=201)
def create_floor_directive(floor_key: str, payload: FloorDirective, ceo=security.CEO) -> dict[str, Any]:
    """Create a real AI task from inside a 3D tower floor (CEO directive)."""
    key = floor_key.strip().lower()
    if key == "plaza" or key == "roof":
        dept_id = None
        allowed_emp_ids: set[int] | None = None
        label = "Executive"
    elif key == "floor-2":
        dept_id = None
        f_rows = db.rows("SELECT employee_id FROM floor_agents")
        allowed_emp_ids = {r["employee_id"] for r in f_rows}
        label = "Floor 2 Training Deck"
    else:
        m = re.fullmatch(r"floor-(\d{1,2})", key)
        if not m:
            raise HTTPException(status_code=404, detail="Unknown tower floor.")
        n = int(m.group(1))
        if n < 1 or n > 12:
            raise HTTPException(status_code=404, detail="Tower floor must be between 1 and 12.")
        if n == 2:
            raise HTTPException(status_code=404, detail="Use floor-2.")
        code = {v: k for k, v in DEPT_FLOOR_MAP.items()}.get(n)
        dept = db.one("SELECT id, name FROM departments WHERE code=? AND status='active'", (code,)) if code else None
        if not dept:
            raise HTTPException(status_code=404, detail="No department on this floor.")
        dept_id = dept["id"]
        allowed_emp_ids = None
        label = dept["name"]

    assigned_id = payload.employee_id
    if assigned_id is not None:
        emp = db.one("SELECT id, department_id, name, status FROM employees WHERE id=?", (assigned_id,))
        if not emp or emp["status"] != "active":
            raise HTTPException(status_code=400, detail="Selected employee is not active.")
        if key == "floor-2":
            if allowed_emp_ids is not None and assigned_id not in allowed_emp_ids:
                raise HTTPException(status_code=400, detail="Selected employee is not on the Floor 2 training deck.")
        elif dept_id is not None and emp["department_id"] != dept_id:
            raise HTTPException(status_code=400, detail=f"Selected employee does not belong to {label}.")

    if assigned_id is None and key == "floor-2":
        if not allowed_emp_ids:
            raise HTTPException(status_code=400, detail="No interns or agents on Floor 2 yet. Admit them in Workplace 2 first.")
        first = db.one("SELECT employee_id, department_id FROM floor_agents ORDER BY desk_slot, id LIMIT 1")
        assigned_id = first["employee_id"] if first else None

    auto_route = assigned_id is None
    created = task_router.create_task(models.TaskCreate(
        title=payload.title.strip(),
        description=payload.description,
        instructions=payload.instructions,
        department_id=dept_id,
        assigned_employee_id=assigned_id,
        priority=payload.priority,
        sensitivity="internal",
        auto_route=auto_route,
    ), ceo)
    db.audit(ceo["username"], "tower3d_floor_directive", "task", created["id"],
             {"floor": floor_key, "employee_id": assigned_id, "title": payload.title})
    events.publish("workplace_updated", {"source": "tower3d", "floor": floor_key, "task_id": created["id"]})
    return created
