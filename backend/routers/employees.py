"""AI employee management, instructions, performance, conversations and logs."""
from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException

from .. import db, models, security
from ..engine import events

router = APIRouter(prefix="/api/employees", tags=["employees"])


def _decorate(e: dict) -> dict:
    e["skills"] = db.json_loads(e.get("skills_json"), [])
    e["tools"] = db.json_loads(e.get("tools_json"), [])
    e["action_permissions"] = db.json_loads(e.get("action_permissions_json"), [])
    e["department_name"] = db.one("SELECT name, code FROM departments WHERE id=?", (e["department_id"],)) if e["department_id"] else None
    perf = db.one("SELECT COUNT(*) AS tasks, COALESCE(SUM(success),0) AS successes, "
                  "COALESCE(AVG(duration_ms),0) AS avg_ms, COALESCE(SUM(tokens_used),0) AS tokens "
                  "FROM employee_performance WHERE employee_id=?", (e["id"],))
    e["performance"] = perf
    e["current_task"] = db.one("SELECT id, title, status, priority, deadline FROM tasks "
                               "WHERE assigned_employee_id=? AND status IN ('assigned','in_progress','waiting_for_approval') "
                               "ORDER BY id DESC LIMIT 1", (e["id"],))
    e["configured"] = bool(e.get("provider_id") and e.get("model"))
    return e


@router.get("")
def list_employees(ceo=security.CEO) -> list[dict]:
    return [_decorate(e) for e in db.rows("SELECT * FROM employees WHERE status!='removed' ORDER BY employee_id")]


@router.get("/{employee_id}")
def get_employee(employee_id: int, ceo=security.CEO) -> dict:
    e = db.one("SELECT * FROM employees WHERE id=?", (employee_id,))
    if not e:
        raise HTTPException(status_code=404, detail="Employee not found.")
    result = _decorate(e)
    result["task_history"] = db.rows("SELECT * FROM task_logs WHERE employee_id=? ORDER BY id DESC LIMIT 20",
                                     (employee_id,))
    result["conversations"] = db.rows(
        "SELECT m.*, f.name AS from_name, t.name AS to_name FROM messages m "
        "LEFT JOIN employees f ON f.id=m.from_employee_id LEFT JOIN employees t ON t.id=m.to_employee_id "
        "WHERE m.from_employee_id=? OR m.to_employee_id=? ORDER BY m.id DESC LIMIT 40",
        (employee_id, employee_id))
    result["performance_history"] = db.rows(
        "SELECT p.*, t.title AS task_title FROM employee_performance p "
        "LEFT JOIN tasks t ON t.id=p.task_id WHERE p.employee_id=? ORDER BY p.id DESC LIMIT 30", (employee_id,))
    result["usage"] = db.rows("SELECT * FROM usage_records WHERE employee_id=? ORDER BY id DESC LIMIT 30",
                              (employee_id,))
    return result


@router.post("", status_code=201)
def hire_employee(payload: models.EmployeeCreate, ceo=security.CEO) -> dict:
    if not db.one("SELECT 1 FROM departments WHERE id=?", (payload.department_id,)):
        raise HTTPException(status_code=400, detail="Department not found.")
    next_id = db.one("SELECT COALESCE(MAX(id),0)+1 AS n FROM employees")["n"]
    code = f"AIC-{int(next_id):04d}"
    db.execute(
        """INSERT INTO employees (employee_id, name, designation, department_id, job_description,
           system_prompt, provider_id, model, temperature, skills_json, tools_json, action_permissions_json)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
        (code, payload.name.strip(), payload.designation.strip(), payload.department_id,
         payload.job_description, payload.system_prompt, payload.provider_id, payload.model,
         payload.temperature, json.dumps(payload.skills), json.dumps(payload.tools),
         json.dumps(payload.action_permissions)))
    e = db.one("SELECT * FROM employees WHERE employee_id=?", (code,))
    db.audit(ceo["username"], "hire_employee", "employee", e["id"], {"code": code, "name": payload.name})
    db.activity("employee_hired", f"Hired {payload.name} ({payload.designation}) as {code}",
                {"employee_id": e["id"], "code": code}, severity="success", actor=ceo["username"],
                entity_type="employee", entity_id=e["id"])
    events.publish("employee_updated", {"id": e["id"], "action": "hired"})
    return _decorate(e)


@router.patch("/{employee_id}")
def update_employee(employee_id: int, payload: models.EmployeeUpdate, ceo=security.CEO) -> dict:
    e = db.one("SELECT * FROM employees WHERE id=?", (employee_id,))
    if not e:
        raise HTTPException(status_code=404, detail="Employee not found.")
    data = payload.model_dump(exclude_unset=True)
    mapping = {"skills": "skills_json", "tools": "tools_json", "action_permissions": "action_permissions_json"}
    sets, vals = [], []
    for k, v in data.items():
        if v is None:
            continue
        col = mapping.get(k, k)
        sets.append(f"{col}=?")
        vals.append(json.dumps(v) if k in mapping else v)
    if not sets:
        return _decorate(e)
    sets.extend(["updated_at=?"])
    vals.extend([db.utcnow(), employee_id])
    db.execute(f"UPDATE employees SET {', '.join(sets)} WHERE id=?", tuple(vals))
    db.audit(ceo["username"], "update_employee", "employee", employee_id, {"fields": list(data.keys())})
    db.activity("employee_updated", f"Updated profile for {e['name']}",
                {"employee_id": employee_id, "fields": list(data.keys())}, actor=ceo["username"],
                entity_type="employee", entity_id=employee_id)
    events.publish("employee_updated", {"id": employee_id, "action": "updated"})
    return _decorate(db.one("SELECT * FROM employees WHERE id=?", (employee_id,)))


@router.post("/{employee_id}/pause")
def pause_employee(employee_id: int, ceo=security.CEO) -> dict:
    return _set_status(employee_id, "paused", ceo)


@router.post("/{employee_id}/activate")
def activate_employee(employee_id: int, ceo=security.CEO) -> dict:
    return _set_status(employee_id, "active", ceo)


def _set_status(employee_id: int, status: str, ceo: dict) -> dict:
    e = db.one("SELECT * FROM employees WHERE id=?", (employee_id,))
    if not e:
        raise HTTPException(status_code=404, detail="Employee not found.")
    if e["is_coo"] and status != "active":
        raise HTTPException(status_code=409, detail="The COO cannot be paused; use Emergency Pause instead.")
    db.execute("UPDATE employees SET status=?, updated_at=? WHERE id=?", (status, db.utcnow(), employee_id))
    db.audit(ceo["username"], f"employee_{status}", "employee", employee_id)
    db.activity("employee_status", f"{e['name']} {status}", {"employee_id": employee_id, "status": status},
                severity="warn" if status == "paused" else "success", actor=ceo["username"],
                entity_type="employee", entity_id=employee_id)
    events.publish("employee_updated", {"id": employee_id, "status": status})
    return _decorate(db.one("SELECT * FROM employees WHERE id=?", (employee_id,)))


@router.delete("/{employee_id}")
def remove_employee(employee_id: int, ceo=security.CEO) -> dict:
    e = db.one("SELECT * FROM employees WHERE id=?", (employee_id,))
    if not e:
        raise HTTPException(status_code=404, detail="Employee not found.")
    if e["is_coo"]:
        raise HTTPException(status_code=409, detail="The COO cannot be removed.")
    db.execute("UPDATE employees SET status='removed', updated_at=? WHERE id=?", (db.utcnow(), employee_id))
    db.execute("UPDATE tasks SET status='failed', error_text='Assigned employee removed by CEO', updated_at=? "
               "WHERE assigned_employee_id=? AND status IN ('pending','assigned','in_progress')",
               (db.utcnow(), employee_id))
    db.audit(ceo["username"], "remove_employee", "employee", employee_id, {"name": e["name"]})
    db.activity("employee_removed", f"Removed {e['name']} ({e['employee_id']})",
                {"employee_id": employee_id}, severity="warn", actor=ceo["username"],
                entity_type="employee", entity_id=employee_id)
    events.publish("employee_updated", {"id": employee_id, "status": "removed"})
    return {"ok": True}
