"""CEO approval queue and history — backend-enforced gate."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from .. import db, models, security
from ..engine import approvals as approval_engine

router = APIRouter(prefix="/api/approvals", tags=["approvals"])


def _decorate(a: dict) -> dict:
    a["details"] = db.json_loads(a.get("action_details_json"), {})
    e = db.one("SELECT name, employee_id, designation FROM employees WHERE id=?",
               (a.get("requested_by_employee_id"),)) if a.get("requested_by_employee_id") else None
    a["requested_by_name"] = e["name"] if e else "System"
    a["task_title"] = (db.one("SELECT title FROM tasks WHERE id=?", (a["task_id"],)) or {}).get("title") \
        if a.get("task_id") else None
    return a


@router.get("")
def list_approvals(status: str | None = None, ceo=security.CEO) -> list[dict]:
    if status:
        vals = status.split(",")
        rows = db.rows(f"SELECT * FROM approvals WHERE status IN ({','.join('?' for _ in vals)}) ORDER BY id DESC",
                       tuple(vals))
    else:
        rows = db.rows("SELECT * FROM approvals ORDER BY id DESC LIMIT 200")
    return [_decorate(a) for a in rows]


@router.get("/{approval_id}")
def get_approval(approval_id: int, ceo=security.CEO) -> dict:
    a = db.one("SELECT * FROM approvals WHERE id=?", (approval_id,))
    if not a:
        raise HTTPException(status_code=404, detail="Approval not found.")
    return _decorate(a)


@router.post("/{approval_id}/decide")
def decide_approval(approval_id: int, payload: models.ApprovalDecision,
                    request: Request, ceo=security.CEO) -> dict:
    ip = request.client.host if request.client else ""
    return _decorate(approval_engine.decide(approval_id, payload.decision, payload.note,
                                            ceo["username"], ip))
