"""Workplace 2 — fully 3D interactive training floor grounded in real platform records.

CEO actions here create real employees, tasks, meetings and audit/activity records.
No fabricated metrics or simulated external side effects.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .. import db, models, security
from ..engine import events
from ..engine import delivery
from ..providers.registry import configured_providers, provider_status
from . import tasks as task_router

router = APIRouter(prefix="/api/workplace2", tags=["workplace2"])

SENIOR_HINTS = ("senior", "lead", "architect", "chief", "manager", "director", "head", "principal", "officer", "coo", "cto", "cfo", "cmo")
ZONES = [
    {"id": "gate", "name": "Onboarding Gate", "purpose": "Admit existing or newly hired agents onto the 3D floor"},
    {"id": "training", "name": "Senior Training Room", "purpose": "Small glass training pod where a senior mentor trains interns"},
    {"id": "intern_desk", "name": "Intern Desk Bay", "purpose": "CEO-assigned supervised workstations for interns"},
    {"id": "workstation", "name": "Agent Workstations", "purpose": "Operational desks for admitted AI agents"},
]


class FloorStart(BaseModel):
    running: bool = True


class FloorOnboard(BaseModel):
    employee_id: int | None = None
    name: str | None = Field(default=None, max_length=80)
    designation: str | None = Field(default=None, max_length=100)
    department_id: int | None = None
    role: Literal["intern", "agent"] = "intern"


class FloorAssign(BaseModel):
    employee_id: int
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(default="", max_length=4000)
    instructions: str = Field(default="", max_length=12000)
    priority: Literal["low", "medium", "high", "critical"] = "medium"


class FloorTraining(BaseModel):
    mentor_employee_id: int
    attendee_ids: list[int] = Field(min_length=1, max_length=8)
    topic: str = Field(min_length=3, max_length=160)
    agenda: str = Field(default="", max_length=4000)
    duration_min: int = Field(default=45, ge=15, le=240)


def _default_provider() -> tuple[str | None, str]:
    configured = configured_providers()
    if not configured:
        return None, ""
    pid = configured[0]
    row = db.one("SELECT default_model FROM provider_configs WHERE provider_id=?", (pid,))
    return pid, (row["default_model"] if row else "")


def _floor_rows() -> list[dict[str, Any]]:
    return db.rows(
        """SELECT f.*, e.employee_id AS code, e.name, e.designation, e.status AS employee_status,
                  e.provider_id, e.model, e.department_id, d.code AS department_code, d.name AS department_name
           FROM floor_agents f JOIN employees e ON e.id=f.employee_id
           LEFT JOIN departments d ON d.id=e.department_id
           ORDER BY f.id"""
    )


def _decorate_floor_agent(f: dict[str, Any]) -> dict[str, Any]:
    open_tasks = db.one(
        "SELECT COUNT(*) AS n FROM tasks WHERE assigned_employee_id=? AND status IN ('pending','assigned','in_progress','waiting_for_approval')",
        (f["employee_id"],))["n"]
    completed = db.one(
        "SELECT COUNT(*) AS n FROM tasks WHERE assigned_employee_id=? AND status='completed'",
        (f["employee_id"],))["n"]
    current = db.one(
        "SELECT id, title, status, priority FROM tasks WHERE assigned_employee_id=? "
        "AND status IN ('pending','assigned','in_progress','waiting_for_approval') ORDER BY id DESC LIMIT 1",
        (f["employee_id"],))
    return {
        **f,
        "configured": bool(f.get("provider_id") and f.get("model")),
        "open_tasks": open_tasks,
        "completed_tasks": completed,
        "current_task": current,
    }


def _decorate_session(s: dict[str, Any]) -> dict[str, Any]:
    mentor = db.one("SELECT name, employee_id, designation FROM employees WHERE id=?", (s["mentor_employee_id"],))
    ids = db.json_loads(s.get("attendee_ids_json"), [])
    attendees = []
    if ids:
        attendees = db.rows(
            f"SELECT id, employee_id, name, designation FROM employees WHERE id IN ({','.join('?' for _ in ids)})",
            tuple(ids))
    return {**s, "attendee_ids": ids, "mentor": mentor, "attendees": attendees}


@router.get("/state")
def floor_state(ceo=security.CEO) -> dict[str, Any]:
    floor = [_decorate_floor_agent(f) for f in _floor_rows()]
    on_floor = {f["employee_id"] for f in floor}
    available = db.rows(
        """SELECT e.id, e.employee_id, e.name, e.designation, e.status, d.code AS department_code
           FROM employees e LEFT JOIN departments d ON d.id=e.department_id
           WHERE e.status!='removed' ORDER BY e.employee_id"""
    )
    seniors = []
    for e in db.rows("SELECT e.id, e.employee_id, e.name, e.designation, d.code AS department_code "
                     "FROM employees e LEFT JOIN departments d ON d.id=e.department_id "
                     "WHERE e.status='active' ORDER BY e.id"):
        if any(h in (e["designation"] or "").lower() for h in SENIOR_HINTS) or e["employee_id"] == "AIC-0001":
            seniors.append(e)
    ids = list(on_floor)
    jobs = []
    if ids:
        jobs = db.rows(
            f"""SELECT t.id, t.title, t.status, t.priority, t.assigned_employee_id, t.created_at,
                       e.name AS employee_name, e.designation AS employee_designation, e.employee_id AS employee_code
                FROM tasks t JOIN employees e ON e.id=t.assigned_employee_id
                WHERE t.assigned_employee_id IN ({','.join('?' for _ in ids)})
                ORDER BY t.id DESC LIMIT 30""",
            tuple(ids))
    sessions = [_decorate_session(s) for s in db.rows(
        "SELECT * FROM training_sessions ORDER BY id DESC LIMIT 10")]
    return {
        "company": delivery.company_name(),
        "running": db.get_setting("workplace2_running") == "1",
        "zones": ZONES,
        "roster": floor,
        "available_employees": [e for e in available if e["id"] not in on_floor],
        "seniors": seniors[:40],
        "jobs": jobs,
        "training_sessions": sessions,
        "departments": db.rows("SELECT id, code, name FROM departments ORDER BY id"),
        "stats": {
            "on_floor": len(floor),
            "interns": sum(1 for f in floor if f["role"] == "intern"),
            "agents": sum(1 for f in floor if f["role"] == "agent"),
            "trained": sum(1 for f in floor if f["trained"]),
            "open_jobs": sum(f["open_tasks"] for f in floor),
            "sessions": len(sessions),
        },
        "note": ("Workplace 2 is a real-time 3D view of floor membership, CEO-assigned jobs and senior-led training. "
                 "All records are stored in the company database; sensitive actions still require CEO approval."),
    }


@router.post("/start")
def set_running(payload: FloorStart, ceo=security.CEO) -> dict[str, Any]:
    db.set_setting("workplace2_running", "1" if payload.running else "0")
    db.audit(ceo["username"], "workplace2_start" if payload.running else "workplace2_stop",
             "workplace2", details={"running": payload.running})
    db.activity("workplace2_started" if payload.running else "workplace2_stopped",
                f"3D Workplace {'started' if payload.running else 'paused'} by CEO",
                {"running": payload.running}, severity="success" if payload.running else "info",
                actor=ceo["username"], entity_type="workplace2")
    events.publish("workplace2_updated", {"running": payload.running})
    return {"running": payload.running}


@router.post("/onboard", status_code=201)
def onboard_agent(payload: FloorOnboard, ceo=security.CEO) -> dict[str, Any]:
    """Admit an existing employee or hire a new intern/agent onto the 3D floor."""
    emp = None
    hired = False
    if payload.employee_id:
        emp = db.one("SELECT * FROM employees WHERE id=? AND status!='removed'", (payload.employee_id,))
        if not emp:
            raise HTTPException(status_code=404, detail="Employee not found.")
        if db.one("SELECT 1 FROM floor_agents WHERE employee_id=?", (emp["id"],)):
            raise HTTPException(status_code=409, detail="Employee is already on the 3D floor.")
        if emp["status"] != "active":
            db.execute("UPDATE employees SET status='active', updated_at=? WHERE id=?", (db.utcnow(), emp["id"]))
    else:
        if not payload.name or not payload.designation:
            raise HTTPException(status_code=400, detail="Provide name and designation, or an existing employee_id.")
        dept_id = payload.department_id
        if not dept_id:
            d = db.one("SELECT id FROM departments WHERE code='ITD'") or db.one("SELECT id FROM departments ORDER BY id LIMIT 1")
            dept_id = d["id"] if d else None
        if not db.one("SELECT 1 FROM departments WHERE id=?", (dept_id,)):
            raise HTTPException(status_code=400, detail="Department not found.")
        next_id = db.one("SELECT COALESCE(MAX(id),0)+1 AS n FROM employees")["n"]
        code = f"AIC-{int(next_id):04d}"
        pid, model = _default_provider()
        designation = payload.designation.strip()
        name = payload.name.strip()
        role_desc = "supervised intern" if payload.role == "intern" else "new AI agent"
        prompt = (
            f"You are {name}, a {role_desc} ({designation}) at {delivery.company_name}. "
            "You report to your assigned senior mentor and the human CEO. Work only on assigned tasks, "
            "ask for clarification when requirements are unclear, and never claim an action was executed "
            "unless it actually was. Sensitive actions (send_email, spend_money, publish_content, delete_file, "
            "external_api, business_commitment, modify_production) require explicit CEO approval."
        )
        db.execute(
            """INSERT INTO employees (employee_id, name, designation, department_id, job_description,
               system_prompt, provider_id, model, temperature, skills_json, tools_json, action_permissions_json,
               job_level, status) VALUES (?,?,?,?,?,?,?,?,0.4,?,?,?,?, 'active')""",
            (code, name, designation, dept_id,
             f"Workplace 2 {role_desc}; onboarded by CEO for supervised training and assigned work.",
             prompt, pid, model,
             json.dumps(["training", "collaboration", "task_execution"]),
             json.dumps(["task_queue"]), json.dumps([]),
             "Intern" if payload.role == "intern" else "Associate"))
        emp = db.one("SELECT * FROM employees WHERE employee_id=?", (code,))
        hired = True

    zone = "training" if payload.role == "intern" else "workstation"
    slot = db.one("SELECT COUNT(*) AS n FROM floor_agents WHERE zone=?", (zone,))["n"] + 1
    db.execute("INSERT INTO floor_agents (employee_id, role, zone, desk_slot) VALUES (?,?,?,?)",
               (emp["id"], payload.role, zone, slot))
    db.audit(ceo["username"], "workplace2_onboard", "employee", emp["id"],
             {"code": emp["employee_id"], "role": payload.role, "hired": hired})
    db.activity("workplace2_agent_onboarded",
                f"{'Hired and admitted' if hired else 'Admitted'} {emp['name']} ({emp['designation']}) to 3D Workplace",
                {"employee_id": emp["id"], "code": emp["employee_id"], "role": payload.role, "zone": zone},
                severity="success", actor=ceo["username"], entity_type="employee", entity_id=emp["id"])
    events.publish("workplace2_updated", {"employee_id": emp["id"], "action": "onboarded"})
    return {"employee_id": emp["id"], "employee_code": emp["employee_id"], "name": emp["name"],
            "role": payload.role, "zone": zone, "hired": hired, "agent": _decorate_floor_agent(
                db.one("SELECT f.*, e.employee_id AS code, e.name, e.designation, e.status AS employee_status, "
                       "e.provider_id, e.model, e.department_id, d.code AS department_code, d.name AS department_name "
                       "FROM floor_agents f JOIN employees e ON e.id=f.employee_id "
                       "LEFT JOIN departments d ON d.id=e.department_id WHERE f.employee_id=?", (emp["id"],)))}


@router.post("/assign", status_code=201)
def assign_job(payload: FloorAssign, ceo=security.CEO) -> dict[str, Any]:
    """Assign a real AI task to an intern or agent on the 3D floor."""
    fa = db.one("SELECT f.*, e.name, e.designation, e.department_id, e.employee_id AS code "
                "FROM floor_agents f JOIN employees e ON e.id=f.employee_id WHERE f.employee_id=?",
                (payload.employee_id,))
    if not fa:
        raise HTTPException(status_code=404, detail="Employee is not on the 3D floor. Admit them first.")
    created = task_router.create_task(models.TaskCreate(
        title=payload.title.strip(),
        description=payload.description,
        instructions=payload.instructions,
        department_id=fa["department_id"],
        assigned_employee_id=fa["employee_id"],
        priority=payload.priority,
        auto_route=False,
    ), ceo)
    db.audit(ceo["username"], "workplace2_assign_job", "task", created["id"],
             {"employee_id": fa["employee_id"], "title": payload.title})
    db.activity("workplace2_job_assigned",
                f"Assigned job #{created['id']} to {fa['name']}: {payload.title[:90]}",
                {"task_id": created["id"], "employee_id": fa["employee_id"],
                 "zone": fa["zone"], "status": created["status"]},
                severity="success", actor=ceo["username"], entity_type="task", entity_id=created["id"])
    events.publish("workplace2_updated", {"task_id": created["id"], "employee_id": fa["employee_id"]})
    return created


@router.post("/training", status_code=201)
def start_training(payload: FloorTraining, ceo=security.CEO) -> dict[str, Any]:
    """Senior mentor runs a real training session in the 3D training room."""
    mentor = db.one("SELECT e.*, d.code AS department_code FROM employees e "
                    "LEFT JOIN departments d ON d.id=e.department_id WHERE e.id=? AND e.status='active'",
                    (payload.mentor_employee_id,))
    if not mentor:
        raise HTTPException(status_code=404, detail="Senior mentor not found or inactive.")
    if not any(h in (mentor["designation"] or "").lower() for h in SENIOR_HINTS) and not mentor["is_coo"]:
        raise HTTPException(status_code=400, detail="Selected mentor must be a senior, lead, manager or officer.")
    unique_ids = list(dict.fromkeys(payload.attendee_ids))
    if mentor["id"] in unique_ids:
        raise HTTPException(status_code=400, detail="Mentor cannot also be a trainee.")
    placeholders = ",".join("?" for _ in unique_ids)
    trainees = db.rows(
        f"""SELECT f.id AS floor_id, f.zone, e.id, e.name, e.designation, e.employee_id
            FROM floor_agents f JOIN employees e ON e.id=f.employee_id
            WHERE f.employee_id IN ({placeholders})""",
        tuple(unique_ids))
    if len(trainees) != len(unique_ids):
        raise HTTPException(status_code=400, detail="All trainees must be admitted to the 3D floor first.")

    start = datetime.now(timezone.utc) + timedelta(minutes=1)
    room = db.one("SELECT id FROM workplace_rooms WHERE code='TRN-01' OR name LIKE '%Training%' LIMIT 1")
    with db.transaction() as conn:
        cur = conn.execute(
            """INSERT INTO meetings (title, room_id, host_employee_id, scheduled_at, duration_min,
               attendee_ids_json, agenda, status, created_by) VALUES (?,?,?,?,?,?,?,'in_progress','CEO')""",
            (f"Training: {payload.topic.strip()}", room["id"] if room else None, mentor["id"],
             start.strftime("%Y-%m-%d %H:%M:%S"), payload.duration_min,
             json.dumps(unique_ids), payload.agenda))
        meeting_id = int(cur.lastrowid)
        cur2 = conn.execute(
            """INSERT INTO training_sessions (mentor_employee_id, topic, agenda, attendee_ids_json,
               status, meeting_id) VALUES (?,?,?,?,'in_progress',?)""",
            (mentor["id"], payload.topic.strip(), payload.agenda, json.dumps(unique_ids), meeting_id))
        session_id = int(cur2.lastrowid)
    db.audit(ceo["username"], "workplace2_start_training", "training_session", session_id,
             {"mentor": mentor["employee_id"], "attendees": unique_ids, "topic": payload.topic})
    db.activity("workplace2_training_started",
                f"{mentor['name']} started training on '{payload.topic}' with {len(trainees)} trainee(s)",
                {"session_id": session_id, "meeting_id": meeting_id, "mentor_id": mentor["id"],
                 "attendees": unique_ids}, severity="success", actor=ceo["username"],
                entity_type="training_session", entity_id=session_id)
    events.publish("workplace2_updated", {"session_id": session_id, "status": "in_progress"})
    return {"id": session_id, "meeting_id": meeting_id, "status": "in_progress",
            "mentor": {"id": mentor["id"], "name": mentor["name"], "designation": mentor["designation"]},
            "attendees": trainees, "topic": payload.topic.strip()}


@router.post("/training/{session_id}/complete")
def complete_training(session_id: int, ceo=security.CEO) -> dict[str, Any]:
    s = db.one("SELECT * FROM training_sessions WHERE id=?", (session_id,))
    if not s:
        raise HTTPException(status_code=404, detail="Training session not found.")
    ids = db.json_loads(s["attendee_ids_json"], [])
    with db.transaction() as conn:
        conn.execute("UPDATE training_sessions SET status='completed', completed_at=? WHERE id=?",
                     (db.utcnow(), session_id))
        if s["meeting_id"]:
            conn.execute("UPDATE meetings SET status='completed', updated_at=? WHERE id=?",
                         (db.utcnow(), s["meeting_id"]))
        for emp_id in ids:
            conn.execute("UPDATE floor_agents SET trained=1, zone='intern_desk' WHERE employee_id=? AND role='intern'",
                         (emp_id,))
    db.audit(ceo["username"], "workplace2_complete_training", "training_session", session_id)
    db.activity("workplace2_training_completed",
                f"Completed training session #{session_id}: {s['topic']}",
                {"session_id": session_id, "attendees": ids}, severity="success",
                actor=ceo["username"], entity_type="training_session", entity_id=session_id)
    events.publish("workplace2_updated", {"session_id": session_id, "status": "completed"})
    return {"id": session_id, "status": "completed", "trained_employee_ids": ids}
