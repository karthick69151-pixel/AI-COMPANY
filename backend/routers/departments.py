"""Department views, tasks, employees, reports and activity history."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException

from .. import db, security

router = APIRouter(prefix="/api/departments", tags=["departments"])


@router.get("")
def list_departments(ceo=security.CEO) -> list[dict]:
    depts = db.rows("SELECT * FROM departments ORDER BY id")
    for d in depts:
        d["employees"] = db.rows("SELECT id, employee_id, name, designation, status, provider_id, model "
                                 "FROM employees WHERE department_id=? AND status!='removed' ORDER BY id", (d["id"],))
        tasks = db.rows("SELECT * FROM tasks WHERE department_id=? ORDER BY id DESC LIMIT 25", (d["id"],))
        d["task_stats"] = {
            "total": len(db.rows("SELECT 1 FROM tasks WHERE department_id=?", (d["id"],))),
            "completed": sum(1 for t in tasks if t["status"] == "completed"),
            "active": sum(1 for t in tasks if t["status"] in ("in_progress", "assigned", "pending")),
        }
        d["recent_tasks"] = tasks[:8]
        d["activity"] = db.rows(
            "SELECT * FROM activity_events WHERE (entity_type='task' AND entity_id IN "
            "(SELECT id FROM tasks WHERE department_id=?)) OR detail_json LIKE ? "
            "ORDER BY id DESC LIMIT 12", (d["id"], f'%"department_id": {d["id"]}%'))
        d["reports"] = [t for t in tasks if t["status"] == "completed" and t.get("result_text")][:5]
    return depts


@router.get("/{department_id}")
def get_department(department_id: int, ceo=security.CEO) -> dict:
    d = db.one("SELECT * FROM departments WHERE id=?", (department_id,))
    if not d:
        raise HTTPException(status_code=404, detail="Department not found.")
    all_depts = list_departments(ceo)
    return next(x for x in all_depts if x["id"] == department_id)


@router.patch("/{department_id}/status")
def set_department_status(department_id: int, payload: dict, ceo=security.CEO) -> dict:
    status = payload.get("status")
    if status not in ("active", "paused"):
        raise HTTPException(status_code=400, detail="Invalid status.")
    d = db.one("SELECT * FROM departments WHERE id=?", (department_id,))
    if not d:
        raise HTTPException(status_code=404, detail="Department not found.")
    db.execute("UPDATE departments SET status=?, updated_at=? WHERE id=?", (status, db.utcnow(), department_id))
    db.audit(ceo["username"], f"department_{status}", "department", department_id)
    db.activity("department_updated", f"Department {d['name']} {status}",
                {"department_id": department_id, "status": status}, actor=ceo["username"],
                entity_type="department", entity_id=department_id)
    return db.one("SELECT * FROM departments WHERE id=?", (department_id,))
