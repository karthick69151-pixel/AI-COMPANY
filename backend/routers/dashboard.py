"""CEO dashboard aggregation."""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter

from .. import db, security
from ..providers.registry import provider_status

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("/overview")
def overview(ceo=security.CEO) -> dict:
    employees = db.rows("SELECT * FROM employees WHERE status != 'removed'")
    depts = db.rows("SELECT * FROM departments ORDER BY id")
    tasks = db.rows("SELECT * FROM tasks")
    approvals = db.rows("SELECT * FROM approvals WHERE status='pending' ORDER BY id DESC")
    finance = db.rows("SELECT * FROM finance_entries")
    settings = {r["key"]: r["value"] for r in db.rows("SELECT key, value FROM settings")}

    revenue = sum(float(f["amount"]) for f in finance if f["kind"] == "revenue")
    expenses = sum(float(f["amount"]) for f in finance if f["kind"] == "expense")
    status_counts = defaultdict(int)
    for t in tasks:
        status_counts[t["status"]] += 1

    dept_perf = []
    for d in depts:
        dtasks = [t for t in tasks if t["department_id"] == d["id"]]
        demp = [e for e in employees if e["department_id"] == d["id"]]
        done = sum(1 for t in dtasks if t["status"] == "completed")
        dept_perf.append({
            "id": d["id"], "code": d["code"], "name": d["name"], "description": d["description"],
            "icon": d["icon"], "accent": d["accent"], "status": d["status"],
            "head_employee_id": d["head_employee_id"],
            "employees_total": len(demp),
            "employees_active": sum(1 for e in demp if e["status"] == "active"),
            "tasks_total": len(dtasks), "tasks_completed": done,
            "tasks_in_progress": sum(1 for t in dtasks if t["status"] in ("in_progress", "assigned", "pending")),
            "tasks_failed": sum(1 for t in dtasks if t["status"] == "failed"),
            "performance": round(done / len(dtasks) * 100, 1) if dtasks else 0.0,
        })

    now = datetime.now(timezone.utc)
    cutoff = (now - timedelta(days=7)).strftime("%Y-%m-%d %H:%M:%S")
    activity = db.rows("SELECT * FROM activity_events ORDER BY id DESC LIMIT 30")
    announcements = db.rows("SELECT * FROM announcements ORDER BY pinned DESC, id DESC LIMIT 10")
    usage = db.one("SELECT COALESCE(SUM(total_tokens),0) AS tokens, "
                   "COALESCE(SUM(cost_estimate),0) AS cost, COUNT(*) AS calls FROM usage_records")
    enabled_providers = [p["provider_id"] for p in provider_status() if p["configured"]]

    return {
        "company": {
            "name": settings.get("company_name", "Atlas Global Technologies"),
            "emergency_pause": settings.get("emergency_pause") == "1",
            "demo_mode": settings.get("demo_mode") == "1",
            "configured_providers": enabled_providers,
            "ai_ready": bool(enabled_providers),
        },
        "employees": {
            "total": len(employees),
            "active": sum(1 for e in employees if e["status"] == "active"),
            "paused": sum(1 for e in employees if e["status"] == "paused"),
            "configured_models": sum(1 for e in employees if e["provider_id"] and e["model"]),
        },
        "tasks": {
            "total": len(tasks), "pending": status_counts["pending"] + status_counts["assigned"],
            "in_progress": status_counts["in_progress"], "waiting_for_approval": status_counts["waiting_for_approval"],
            "completed": status_counts["completed"], "failed": status_counts["failed"],
            "completion_rate": round(status_counts["completed"] / len(tasks) * 100, 1) if tasks else 0.0,
        },
        "approvals": {"pending": len(approvals), "items": approvals[:5]},
        "finance": {"revenue": revenue, "expenses": expenses, "net": round(revenue - expenses, 2),
                    "entry_count": len(finance), "demo_entries": sum(1 for f in finance if f["source"] == "demo")},
        "usage": usage,
        "departments": dept_perf,
        "activity": activity,
        "announcements": announcements,
        "updated_at": db.utcnow(),
        "week_activity": db.rows(
            "SELECT substr(created_at,1,10) AS day, COUNT(*) AS count FROM activity_events "
            "WHERE created_at >= ? GROUP BY day ORDER BY day", (cutoff,)),
    }
