"""Multi-agent COO orchestration endpoints."""
from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException

from .. import db, models, security
from ..engine import events, orchestrator

router = APIRouter(prefix="/api/workflows", tags=["workflows"])


def _decorate(w: dict) -> dict:
    w["plan"] = db.json_loads(w.get("plan_json"), [])
    w["tasks"] = db.rows("SELECT id, title, status, assigned_employee_id, priority, workflow_step, result_text "
                         "FROM tasks WHERE parent_workflow_id=? ORDER BY workflow_step, id", (w["id"],))
    return w


@router.get("")
def list_workflows(ceo=security.CEO) -> list[dict]:
    return [_decorate(w) for w in db.rows("SELECT * FROM workflows ORDER BY id DESC LIMIT 50")]


@router.get("/{workflow_id}")
def get_workflow(workflow_id: int, ceo=security.CEO) -> dict:
    w = db.one("SELECT * FROM workflows WHERE id=?", (workflow_id,))
    if not w:
        raise HTTPException(status_code=404, detail="Workflow not found.")
    res = _decorate(w)
    res["messages"] = db.rows("SELECT m.*, e.name AS from_name FROM messages m "
                              "LEFT JOIN employees e ON e.id=m.from_employee_id "
                              "WHERE m.workflow_id=? ORDER BY m.id", (workflow_id,))
    return res


@router.post("", status_code=201)
async def launch(payload: models.WorkflowLaunch, ceo=security.CEO) -> dict:
    try:
        wf = await orchestrator.launch_workflow(payload.instruction, payload.title)
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"Orchestration failed: {e}") from None
    db.audit(ceo["username"], "launch_workflow", "workflow", wf["id"], {"instruction": payload.instruction[:500]})
    return _decorate(wf)


@router.post("/{workflow_id}/synthesize")
async def synthesize(workflow_id: int, ceo=security.CEO) -> dict:
    wf = await orchestrator.synthesize_workflow(workflow_id)
    return _decorate(wf)
