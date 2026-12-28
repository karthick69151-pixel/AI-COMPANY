"""COO-led multi-agent orchestration: LLM planning, task DAG creation and report synthesis."""
from __future__ import annotations

import asyncio
import json
import re
from typing import Any

from fastapi import HTTPException

from .. import db
from ..providers.base import ChatMessage
from ..providers.registry import call_for_employee, resolve_chain
from . import events
from .executor import runner


def _extract_json(text: str) -> Any:
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip(), flags=re.IGNORECASE)
    start = cleaned.find("[")
    end = cleaned.rfind("]")
    if start >= 0 and end > start:
        try:
            return json.loads(cleaned[start:end + 1])
        except json.JSONDecodeError:
            pass
    obj_start, obj_end = cleaned.find("{"), cleaned.rfind("}")
    if obj_start >= 0 and obj_end > obj_start:
        parsed = json.loads(cleaned[obj_start:obj_end + 1])
        if isinstance(parsed, dict):
            for key in ("steps", "tasks", "plan"):
                if isinstance(parsed.get(key), list):
                    return parsed[key]
    raise ValueError("COO did not return a valid JSON task plan.")


def get_coo() -> dict[str, Any]:
    coo = db.one("SELECT * FROM employees WHERE is_coo=1 AND status='active'")
    if not coo:
        raise HTTPException(status_code=409, detail="No active COO found.")
    if not resolve_chain(coo):
        raise HTTPException(status_code=409,
                            detail="COO has no configured AI model. Assign a provider and model to "
                                   "COO Atlas in Employees before starting AI orchestration.")
    return coo


async def launch_workflow(instruction: str, title: str = "") -> dict[str, Any]:
    instruction = instruction.strip()
    if len(instruction) < 5:
        raise HTTPException(status_code=400, detail="Instruction is too short.")
    if db.get_setting("emergency_pause") == "1":
        raise HTTPException(status_code=409, detail="Emergency pause is active.")
    coo = get_coo()
    roster = db.rows(
        "SELECT e.id, e.employee_id, e.name, e.designation, d.code AS dept_code, d.name AS dept_name, "
        "e.system_prompt FROM employees e LEFT JOIN departments d ON d.id=e.department_id "
        "WHERE e.status='active' ORDER BY e.employee_id")
    roster_txt = "\n".join(
        f"- {r['employee_id']} | {r['name']} ({r['designation']}) | {r['dept_code']}: {r['dept_name']}"
        for r in roster)

    prompt = f"""CEO INSTRUCTION:
{instruction}

AVAILABLE ACTIVE EMPLOYEES:
{roster_txt}

DEPARTMENT CODES: EXEC, FIN, SAL, MKT, SUP, HR, RES, ITD, OPS, LEG.

Create an executable multi-department work plan. Respond with ONLY a JSON array of 2-6 step objects:
[
  {{"department_code":"RES","employee_code":"AIC-0017","title":"...","description":"...",
    "instructions":"Detailed, self-contained instructions for this employee",
    "depends_on":[],"sensitivity":"internal","action_type":null}}
]
Rules:
- depends_on contains 0-based indices of earlier steps whose results this step needs.
- Use only employee_code values from the roster above; department_code must match that employee's department.
- For software/website/app/document build requests, include at least one IT/build step whose instructions explicitly require producing REAL deliverable files using <<FILE path="relative/path.ext">>...full content...<</FILE>> blocks (complete runnable/source files, not just a report). Assign build work to ITD builders/developers when available.
- Follow the Atlas Global Technologies MNC delivery lifecycle when relevant: G0 Engagement & Discovery (BA/Account Executive) -> G1 Architecture & Design (Architect/CTO) -> G2 Implementation with real files (ITD engineering) -> G3 QA & Assurance (QA Lead) -> G4 Release & Handover (CEO approval). Keep steps minimal but real.
- Any step that sends email, spends money, publishes content, deletes files, calls external APIs,
  makes commitments or modifies production MUST set action_type to one of: send_email, spend_money,
  publish_content, delete_file, external_api, business_commitment, modify_production and sensitivity to sensitive/critical.
- Do NOT claim any action was already executed. Local file deliverables are allowed; deployment/publishing/external actions require approval.
Return raw JSON only."""

    result = await call_for_employee(coo, coo["system_prompt"],
                                     [ChatMessage("user", prompt[:config_max()])])
    try:
        plan = _extract_json(result.text)
    except (ValueError, json.JSONDecodeError) as e:
        db.activity("workflow_failed", f"COO failed to produce a valid plan: {e}",
                    {"error": result.text[:600]}, severity="error", actor=coo["name"])
        raise HTTPException(status_code=502, detail=f"COO returned an invalid plan: {e}") from None

    if not isinstance(plan, list) or not plan:
        raise HTTPException(status_code=502, detail="COO returned an empty plan.")
    plan = plan[:6]

    emp_by_code = {r["employee_id"]: r for r in roster}
    dept_by_code = {r["code"]: r for r in db.rows("SELECT * FROM departments")}
    validated: list[dict[str, Any]] = []
    for idx, step in enumerate(plan):
        if not isinstance(step, dict):
            continue
        emp = emp_by_code.get(str(step.get("employee_code", "")))
        dept = dept_by_code.get(str(step.get("department_code", "")))
        if not emp or not dept or emp["dept_code"] != dept["code"]:
            continue
        deps = [int(d) for d in (step.get("depends_on") or []) if isinstance(d, int) and 0 <= d < idx]
        action_type = step.get("action_type") if step.get("action_type") in (
            "send_email", "spend_money", "publish_content", "delete_file",
            "external_api", "business_commitment", "modify_production") else None
        sensitivity = step.get("sensitivity") if step.get("sensitivity") in ("internal", "sensitive", "critical") else "internal"
        validated.append({
            "step_index": idx,
            "department_id": dept["id"],
            "department_code": dept["code"],
            "employee_id": emp["id"],
            "employee_code": emp["employee_id"],
            "employee_name": emp["name"],
            "title": str(step.get("title") or f"Step {idx + 1}")[:200],
            "description": str(step.get("description") or "")[:2000],
            "instructions": str(step.get("instructions") or "")[:8000],
            "depends_on": deps,
            "action_type": action_type,
            "sensitivity": sensitivity,
            "approval_required": bool(action_type or sensitivity in ("sensitive", "critical")),
        })
    if not validated:
        raise HTTPException(status_code=502, detail="COO plan contained no valid employee assignments.")

    # Remap dependency indices to validated positions
    old_to_new = {s["step_index"]: i for i, s in enumerate(validated)}
    for step in validated:
        step["depends_on"] = [old_to_new[d] for d in step["depends_on"] if d in old_to_new]

    with db.transaction() as conn:
        cur = conn.execute(
            "INSERT INTO workflows (title, ceo_instruction, status, plan_json) VALUES (?,?,?,?)",
            (title.strip() or instruction[:90], instruction, "running",
             json.dumps(validated, default=str)))
        wid = int(cur.lastrowid)
        step_to_task: dict[int, int] = {}
        for i, step in enumerate(validated):
            tc = conn.execute(
                """INSERT INTO tasks (title, description, instructions, department_id, assigned_employee_id,
                   created_by, priority, status, sensitivity, approval_required, action_type,
                   depends_on_json, parent_workflow_id, workflow_step)
                   VALUES (?,?,?,?,?,'CEO','high','pending',?,?,?,?,?,?)""",
                (step["title"], step["description"], step["instructions"], step["department_id"],
                 step["employee_id"], step["sensitivity"], 1 if step["approval_required"] else 0,
                 step["action_type"], "[]", wid, i + 1))
            step_to_task[i] = int(tc.lastrowid)
        for i, step in enumerate(validated):
            dep_ids = [step_to_task[d] for d in step["depends_on"]]
            conn.execute("UPDATE tasks SET depends_on_json=? WHERE id=?",
                         (json.dumps(dep_ids), step_to_task[i]))
            conn.execute("UPDATE tasks SET status='assigned' WHERE id=? AND depends_on_json='[]'",
                         (step_to_task[i],))
        db.message(None, result.text, coo["id"], None, wid, direction="coo_to_ceo")
        db.task_log(step_to_task[0], "COO decomposed CEO instruction into "
                    f"{len(validated)} coordinated tasks (workflow #{wid}).", "info", coo["id"], conn=conn)
        db.activity("workflow_started", f"COO launched workflow: {title.strip() or instruction[:80]}",
                    {"workflow_id": wid, "steps": len(validated), "model": f"{result.provider_id}/{result.model}"},
                    severity="info", actor=coo["name"], entity_type="workflow", entity_id=wid, conn=conn)

    wf = db.one("SELECT * FROM workflows WHERE id=?", (wid,))
    events.publish("workflow_started", wf)
    runner.kick()
    return wf


def config_max() -> int:
    from .. import config
    return config.MAX_PROMPT_CHARS


async def synthesize_workflow(workflow_id: int) -> dict[str, Any]:
    """COO combines all completed task outputs into a final CEO report using a real model."""
    wf = db.one("SELECT * FROM workflows WHERE id=?", (workflow_id,))
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found.")
    coo = get_coo()
    tasks = db.rows("SELECT * FROM tasks WHERE parent_workflow_id=? ORDER BY workflow_step, id", (workflow_id,))
    if any(t["status"] not in ("completed", "waiting_for_approval") for t in tasks):
        raise HTTPException(status_code=409, detail="Not all workflow tasks are finished yet.")
    block = "\n\n".join(
        f"### Step {t['workflow_step']} — {t['title']} ({t['status']})\n"
        f"{(t.get('result_text') or '(no result)')[:10000]}" for t in tasks)
    prompt = (f"CEO OBJECTIVE: {wf['ceo_instruction']}\n\n"
              f"DEPARTMENT CONTRIBUTIONS:\n{block}\n\n"
              "Combine these contributions into a concise executive report for the CEO. "
              "Preserve source attribution and uncertainty flags. Do not claim actions were executed "
              "if they are still awaiting CEO approval. Highlight decisions needed from the CEO.")
    result = await call_for_employee(coo, coo["system_prompt"], [ChatMessage("user", prompt[:config_max()])])
    with db.transaction() as conn:
        conn.execute("UPDATE workflows SET final_report=?, status=?, updated_at=? WHERE id=?",
                     (result.text, "waiting_for_approval" if any(t["status"] == "waiting_for_approval" for t in tasks)
                      else "completed", db.utcnow(), workflow_id))
        db.message(None, result.text, coo["id"], None, workflow_id, direction="coo_to_ceo")
        db.activity("workflow_synthesised", f"COO delivered final report for workflow #{workflow_id}",
                    {"workflow_id": workflow_id, "model": f"{result.provider_id}/{result.model}"},
                    severity="success", actor=coo["name"], entity_type="workflow", entity_id=workflow_id, conn=conn)
    updated = db.one("SELECT * FROM workflows WHERE id=?", (workflow_id,))
    events.publish("workflow_updated", updated)
    return updated


def maybe_auto_synthesize(workflow_id: int | None) -> None:
    if not workflow_id:
        return
    wf = db.one("SELECT status, final_report FROM workflows WHERE id=?", (workflow_id,))
    if not wf or wf["status"] != "completed" or wf["final_report"]:
        return
    coo = db.one("SELECT 1 FROM employees WHERE is_coo=1 AND status='active'")
    if not coo or not resolve_chain(coo):
        return
    try:
        loop = asyncio.get_running_loop()
        loop.create_task(synthesize_workflow(workflow_id))
    except RuntimeError:
        pass
