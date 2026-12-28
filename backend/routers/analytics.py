"""Analytics, reports, audit logs and activity monitoring."""
from __future__ import annotations

from fastapi import APIRouter

from .. import db, security

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


@router.get("/summary")
def summary(ceo=security.CEO) -> dict:
    perf = db.rows(
        "SELECT e.id, e.employee_id, e.name, e.designation, d.name AS department, "
        "COUNT(p.id) AS runs, COALESCE(SUM(p.success),0) AS successes, "
        "COALESCE(SUM(p.tokens_used),0) AS tokens, COALESCE(SUM(p.cost_estimate),0) AS cost, "
        "COALESCE(AVG(p.duration_ms),0) AS avg_duration_ms "
        "FROM employees e LEFT JOIN employee_performance p ON p.employee_id=e.id "
        "LEFT JOIN departments d ON d.id=e.department_id "
        "WHERE e.status!='removed' GROUP BY e.id ORDER BY runs DESC, e.employee_id")
    for p in perf:
        p["success_rate"] = round(p["successes"] / p["runs"] * 100, 1) if p["runs"] else 0.0
    usage_daily = db.rows("SELECT substr(created_at,1,10) AS day, SUM(total_tokens) AS tokens, "
                          "SUM(cost_estimate) AS cost, COUNT(*) AS calls FROM usage_records "
                          "GROUP BY day ORDER BY day DESC LIMIT 30")
    task_daily = db.rows("SELECT substr(created_at,1,10) AS day, status, COUNT(*) AS count "
                         "FROM tasks GROUP BY day, status ORDER BY day DESC LIMIT 60")
    approval_stats = db.rows("SELECT status, COUNT(*) AS count FROM approvals GROUP BY status")
    return {"employees": perf, "usage_daily": usage_daily, "task_daily": task_daily,
            "approvals": approval_stats,
            "totals": db.one("SELECT COALESCE(SUM(total_tokens),0) AS tokens, "
                             "COALESCE(SUM(cost_estimate),0) AS cost, COUNT(*) AS calls FROM usage_records")}


@router.get("/reports")
def reports(ceo=security.CEO) -> dict:
    return {
        "completed_tasks": db.rows("SELECT t.id, t.title, t.result_text, t.completed_at, e.name AS employee_name, "
                                   "d.name AS department FROM tasks t "
                                   "LEFT JOIN employees e ON e.id=t.assigned_employee_id "
                                   "LEFT JOIN departments d ON d.id=t.department_id "
                                   "WHERE t.status='completed' AND t.result_text IS NOT NULL "
                                   "AND t.result_text != '' ORDER BY t.id DESC LIMIT 50"),
        "final_reports": db.rows("SELECT id, title, ceo_instruction, final_report, status, updated_at "
                                 "FROM workflows WHERE final_report IS NOT NULL ORDER BY id DESC LIMIT 25"),
    }


@router.get("/activity")
def activity(limit: int = 100, ceo=security.CEO) -> list[dict]:
    return db.rows("SELECT * FROM activity_events ORDER BY id DESC LIMIT ?", (min(limit, 300),))


@router.get("/audit")
def audit_logs(limit: int = 100, ceo=security.CEO) -> list[dict]:
    return db.rows("SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?", (min(limit, 300),))


@router.get("/audit/verify")
def verify_audit(ceo=security.CEO) -> dict:
    """Tamper-evidence check of the HMAC-chained CEO audit trail."""
    return db.verify_audit_chain()
