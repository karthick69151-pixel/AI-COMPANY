"""Task management, assignment, transfer, retries and logs."""
from __future__ import annotations

import json
import re

from fastapi import APIRouter, HTTPException, Query

from .. import config, db, models, security
from ..engine import approvals, events, deliverables
from ..engine.executor import runner
from ..providers.registry import configured_providers

router = APIRouter(prefix="/api/tasks", tags=["tasks"])


_ROUTE_RULES: list[tuple[str, list[str]]] = [
    ("SEC", ["access control", "visitor", "badge", "check-in", "check out", "security incident",
             "workplace", "meeting hall", "room booking", "facilities", "reception", "gate log",
             "office safety", "front desk"]),
    ("EXEC", ["personal assistant", "pa evelyn", "ceo calendar", "executive briefing", "schedule a meeting",
              "company announcement", "calendar coordination"]),
    ("LEG", ["legal", "contract", "compliance", "privacy", "gdpr", "terms of service", "policy review", "intellectual property", "ip rights", "nda", "dpa"]),
    ("FIN", ["finance", "budget", "forecast", "cost", "expense", "pricing", "invoice", "accounting", "fp&a", "roi", "cashflow"]),
    ("SAL", ["sales", "lead", "prospect", "outreach", "crm", "deal", "pipeline", "partnership", "revenue", "quota", "close deal"]),
    ("MKT", ["marketing", "brand", "seo", "content", "campaign", "social media", "copywriting", "growth", "pr ", "press release", "launch"]),
    ("SUP", ["support", "customer support", "ticket", "helpdesk", "refund", "complaint", "customer success", "churn"]),
    ("HR", ["hiring", "recruit", "hr ", "people ops", "culture", "training", "onboarding employee", "payroll", "performance review"]),
    ("RES", ["research", "competitor", "market analysis", "trend", "insight", "benchmark", "survey", "user research"]),
    ("OPS", ["operations", "process", "sop", "project plan", "coordination", "workflow", "logistics", "vendor", "procurement"]),
    ("ITD", ["build", "website", "web app", "webapp", "landing page", "app", "software", "mvp", "prototype", "backend", "api", "fastapi", "python", "database", "db", "schema", "sql", "migration", "server", "bug", "fix", "code", "refactor", "frontend", "react", "ui", "typescript", "vite", "tailwind", "css", "qa", "test", "automation", "devops", "deploy", "render", "docker", "infra", "ci", "cd", "security", "auth", "performance", "integration", "mobile"]),
    ("EXEC", ["strategy", "roadmap", "okr", "priority", "company plan", "executive"]),
]

_ROLE_KEYWORDS = {
    "frontend": ["frontend", "react", "ui", "ux", "typescript", "tailwind", "component", "css", "page"],
    "backend": ["backend", "api", "fastapi", "python", "endpoint", "server", "database", "sql", "schema"],
    "qa": ["qa", "test", "testing", "automation", "regression", "bug"],
    "devops": ["devops", "deploy", "deployment", "render", "ci", "cd", "infra", "infrastructure", "docker"],
    "security": ["security", "auth", "vulnerability", "threat", "secure"],
    "data": ["data", "analytics", "etl", "pipeline", "ml", "model"],
    "design": ["design", "brand", "visual", "ui/ux"],
    "support": ["support", "customer", "ticket", "helpdesk", "success"],
    "sales": ["sales", "lead", "outreach", "deal", "prospect", "pipeline", "partnership"],
    "marketing": ["marketing", "seo", "content", "campaign", "copy", "growth", "brand", "pr"],
    "finance": ["finance", "budget", "forecast", "cost", "accounting", "fp&a"],
    "legal": ["legal", "contract", "privacy", "compliance", "gdpr", "policy"],
    "hr": ["hr", "recruit", "hiring", "people", "training"],
    "research": ["research", "market", "competitor", "trend", "insight"],
    "ops": ["operations", "project", "process", "sop", "logistics", "vendor"],
    "pa": ["personal assistant", "calendar", "briefing", "schedule", "meeting", "announcement", "dispatch", "reception"],
    "facilities": ["facilities", "room", "meeting hall", "capacity", "booking", "maintenance"],
    "access": ["access", "visitor", "badge", "gate", "check-in", "incident", "security"],
}


def _score_employee(emp: dict, text: str, dept_hint: str | None) -> int:
    hay = f"{emp.get('name','')} {emp.get('designation','')} {emp.get('job_description','')} {emp.get('employee_id','')}".lower()
    score = 0
    if dept_hint and (emp.get("department_code") == dept_hint or str(emp.get("department_id")) == str(dept_hint)):
        score += 8
    # role keyword hits
    for _group, kws in _ROLE_KEYWORDS.items():
        if any(k in text for k in kws) and any(k in hay for k in kws):
            score += 4
    # direct word overlap
    for token in re.findall(r"[a-zA-Z]{4,}", text)[:40]:
        if token in hay:
            score += 1
    # prefer non-COO specialists slightly less than COO? no - prefer specialists; COO gets small base
    if emp.get("is_coo"):
        score += 1
    # prefer lighter load
    score -= min(int(emp.get("open_tasks") or 0), 5)
    return score


def suggest_assignee(title: str, instructions: str = "", description: str = "", department_id: int | None = None) -> dict | None:
    text = f"{title} {instructions} {description}".lower()
    dept_hint = None
    if department_id:
        d = db.one("SELECT id, code FROM departments WHERE id=?", (department_id,))
        if d:
            dept_hint = d["code"]
    if not dept_hint:
        for code, kws in _ROUTE_RULES:
            if any(k.lower() in text for k in kws):
                dept_hint = code
                break
    configured = set(configured_providers())
    emps = db.rows(
        """SELECT e.*, d.code AS department_code,
                  (SELECT COUNT(*) FROM tasks t WHERE t.assigned_employee_id=e.id AND t.status IN ('pending','assigned','in_progress','waiting_for_approval')) AS open_tasks
           FROM employees e JOIN departments d ON d.id=e.department_id
           WHERE e.status='active'""")
    if not emps:
        return None
    # prefer configured providers, but allow any active
    pool = [e for e in emps if e.get("provider_id") in configured and e.get("model")] or emps
    # if dept hint exists, prefer that dept pool when it has candidates
    dept_pool = [e for e in pool if dept_hint and e.get("department_code") == dept_hint]
    candidates = dept_pool or pool
    ranked = sorted(candidates, key=lambda e: _score_employee(e, text, dept_hint), reverse=True)
    best = ranked[0] if ranked else None
    if not best:
        return None
    # if no signal at all, fall back to dispatcher/COO
    best_score = _score_employee(best, text, dept_hint)
    if best_score <= 0:
        for name in ("OpenCode Dispatcher", "COO Atlas"):
            for e in pool:
                if e.get("name") == name:
                    return e
    return best


def _decorate(t: dict) -> dict:
    t["depends_on"] = db.json_loads(t.get("depends_on_json"), [])
    t["action_payload"] = db.json_loads(t.get("action_payload_json"), {})
    t["attachments"] = db.json_loads(t.get("attachments_json"), [])
    t["employee_name"] = None
    t["employee_code"] = None
    if t.get("assigned_employee_id"):
        e = db.one("SELECT name, employee_id FROM employees WHERE id=?", (t["assigned_employee_id"],))
        if e:
            t["employee_name"] = e["name"]
            t["employee_code"] = e["employee_id"]
    d = db.one("SELECT name, code FROM departments WHERE id=?", (t["department_id"],)) if t.get("department_id") else None
    t["department_name"] = d["name"] if d else None
    t["department_code"] = d["code"] if d else None
    return t


@router.get("/suggest")
def suggest_task_assignee(title: str = "", instructions: str = "", description: str = "", department_id: int | None = None, ceo=security.CEO) -> dict:
    emp = suggest_assignee(title, instructions, description, department_id)
    if not emp:
        return {"employee": None}
    return {"employee": {"id": emp["id"], "employee_id": emp["employee_id"], "name": emp["name"], "designation": emp.get("designation"), "department_id": emp.get("department_id"), "department_code": emp.get("department_code")}}


@router.get("")
def list_tasks(status: str | None = None, department_id: int | None = None,
               employee_id: int | None = None, limit: int = Query(200, le=500),
               ceo=security.CEO) -> list[dict]:
    where, params = [], []
    if status:
        vals = status.split(",")
        where.append(f"status IN ({','.join('?' for _ in vals)})")
        params.extend(vals)
    if department_id:
        where.append("department_id=?")
        params.append(department_id)
    if employee_id:
        where.append("assigned_employee_id=?")
        params.append(employee_id)
    clause = f"WHERE {' AND '.join(where)}" if where else ""
    params.append(limit)
    return [_decorate(t) for t in db.rows(f"SELECT * FROM tasks {clause} ORDER BY id DESC LIMIT ?", tuple(params))]


def _task_project(task: dict) -> dict | None:
    name = deliverables.project_slug(task)
    root = (config.PROJECTS_DIR / name).resolve()
    projects_root = config.PROJECTS_DIR.resolve()
    if not root.exists() or not root.is_dir() or (root != projects_root and projects_root not in root.parents):
        return None
    files = []
    for f in root.rglob("*"):
        if not f.is_file() or f.name == ".aic-project.json":
            continue
        rel = str(f.relative_to(root)).replace("\\", "/")
        try:
            size = f.stat().st_size
        except OSError:
            size = 0
        files.append({"path": rel, "bytes": size})
    files = sorted(files, key=lambda x: x["path"])
    return {"name": root.name, "file_count": len(files), "files": files[:300]}


@router.get("/projects")
def list_projects(ceo=security.CEO) -> list[dict]:
    return deliverables.list_projects()


@router.get("/projects/{project_name}/file")
def read_project_file(project_name: str, path: str, ceo=security.CEO) -> dict:
    try:
        return deliverables.read_project_file(project_name, path)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None


@router.get("/{task_id}")
def get_task(task_id: int, ceo=security.CEO) -> dict:
    t = db.one("SELECT * FROM tasks WHERE id=?", (task_id,))
    if not t:
        raise HTTPException(status_code=404, detail="Task not found.")
    res = _decorate(t)
    res["logs"] = db.rows("SELECT l.*, e.name AS employee_name FROM task_logs l "
                          "LEFT JOIN employees e ON e.id=l.employee_id WHERE l.task_id=? ORDER BY l.id", (task_id,))
    res["messages"] = db.rows("SELECT m.*, f.name AS from_name, t.name AS to_name FROM messages m "
                              "LEFT JOIN employees f ON f.id=m.from_employee_id "
                              "LEFT JOIN employees t ON t.id=m.to_employee_id WHERE m.task_id=? ORDER BY m.id", (task_id,))
    res["approvals"] = db.rows("SELECT * FROM approvals WHERE task_id=? ORDER BY id DESC", (task_id,))
    res["project"] = _task_project(t)
    return res


@router.post("", status_code=201)
def create_task(payload: models.TaskCreate, ceo=security.CEO) -> dict:
    if db.get_setting("emergency_pause") == "1":
        raise HTTPException(status_code=409, detail="Emergency pause is active. Resume before creating AI tasks.")
    emp = db.one("SELECT * FROM employees WHERE id=? AND status='active'", (payload.assigned_employee_id,)) \
        if payload.assigned_employee_id else None
    if payload.assigned_employee_id and not emp:
        raise HTTPException(status_code=400, detail="Assigned employee not found or inactive.")
    auto_assigned = False
    if not emp and payload.auto_route:
        emp = suggest_assignee(payload.title, payload.instructions, payload.description, payload.department_id)
        auto_assigned = emp is not None
    dept_id = payload.department_id or (emp["department_id"] if emp else None)
    if not dept_id and not emp:
        # last-resort: Executive Office
        d = db.one("SELECT id FROM departments WHERE code='EXEC' ORDER BY id LIMIT 1")
        dept_id = d["id"] if d else None
    if not dept_id or not db.one("SELECT 1 FROM departments WHERE id=?", (dept_id,)):
        raise HTTPException(status_code=400, detail="A valid department or employee is required.")
    for dep in payload.depends_on:
        if not db.one("SELECT 1 FROM tasks WHERE id=?", (dep,)):
            raise HTTPException(status_code=400, detail=f"Dependency task #{dep} does not exist.")

    requires = approvals.requires_approval(payload.action_type, payload.sensitivity,
                                           bool(payload.approval_required))
    status = "assigned" if emp and not payload.depends_on and requires is False else "pending"
    instructions = deliverables.augment_instructions(payload.title, payload.instructions, payload.description)
    with db.transaction() as conn:
        cur = conn.execute(
            """INSERT INTO tasks (title, description, instructions, department_id, assigned_employee_id,
               created_by, priority, status, sensitivity, approval_required, action_type,
               action_payload_json, attachments_json, depends_on_json, deadline, max_retries)
               VALUES (?,?,?,?,?,'CEO',?,?,?,?,?,?,?,?,?,?)""",
            (payload.title.strip(), payload.description, instructions, dept_id,
             emp["id"] if emp else None, payload.priority, status, payload.sensitivity,
             1 if requires else 0, payload.action_type,
             json.dumps(payload.action_payload or {}, default=str),
             json.dumps(payload.attachments, default=str),
             json.dumps(payload.depends_on), payload.deadline, payload.max_retries))
        tid = int(cur.lastrowid)
        assign_note = f" for {emp['name']}" if emp else " (unassigned)"
        if emp and auto_assigned:
            assign_note = f" auto-routed to {emp['name']} ({emp.get('employee_id','')})"
        db.task_log(tid, f"Task created by CEO" + assign_note,
                    "info", emp["id"] if emp else None, conn=conn)
        db.activity("task_created", f"Created task: {payload.title[:100]}",
                    {"task_id": tid, "department_id": dept_id, "employee_id": emp["id"] if emp else None},
                    actor=ceo["username"], entity_type="task", entity_id=tid, conn=conn)
    if payload.action_type and requires:
        details = dict(payload.action_payload or {})
        details.setdefault("instructions", instructions)
        details.setdefault("summary", payload.title)
        approvals.create_approval(tid, payload.action_type, payload.title,
                                        details, emp["id"] if emp else None,
                                        sensitivity=payload.sensitivity)
    db.audit(ceo["username"], "create_task", "task", tid, {"title": payload.title})
    events.publish("task_updated", {"id": tid, "status": status})
    runner.kick()
    return get_task(tid, ceo)


@router.patch("/{task_id}")
def update_task(task_id: int, payload: models.TaskUpdate, ceo=security.CEO) -> dict:
    t = db.one("SELECT * FROM tasks WHERE id=?", (task_id,))
    if not t:
        raise HTTPException(status_code=404, detail="Task not found.")
    data = payload.model_dump(exclude_unset=True)
    sets, vals = [], []
    for k, v in data.items():
        if v is None:
            continue
        col = "depends_on_json" if k == "depends_on" else k
        sets.append(f"{col}=?")
        vals.append(json.dumps(v) if k == "depends_on" else v)
    if not sets:
        return get_task(task_id, ceo)
    if "assigned_employee_id" in (data or {}) and data["assigned_employee_id"]:
        e = db.one("SELECT department_id FROM employees WHERE id=?", (data["assigned_employee_id"],))
        if not e:
            raise HTTPException(status_code=400, detail="Employee not found.")
        if "department_id" not in data:
            sets.append("department_id=?")
            vals.append(e["department_id"])
    if data.get("status") in ("pending", "assigned") and db.get_setting("emergency_pause") == "1":
        raise HTTPException(status_code=409, detail="Emergency pause is active.")
    sets.append("updated_at=?")
    vals.extend([db.utcnow(), task_id])
    db.execute(f"UPDATE tasks SET {', '.join(sets)} WHERE id=?", tuple(vals))
    db.task_log(task_id, f"CEO updated fields: {', '.join(data.keys())}", "info", payload.assigned_employee_id)
    db.audit(ceo["username"], "update_task", "task", task_id, {"fields": list(data.keys())})
    events.publish("task_updated", {"id": task_id})
    runner.kick()
    return get_task(task_id, ceo)


@router.post("/{task_id}/assign")
def assign_task(task_id: int, payload: dict, ceo=security.CEO) -> dict:
    emp_id = payload.get("employee_id")
    e = db.one("SELECT * FROM employees WHERE id=? AND status='active'", (emp_id,))
    if not e:
        raise HTTPException(status_code=400, detail="Active employee not found.")
    t = db.one("SELECT * FROM tasks WHERE id=?", (task_id,))
    if not t:
        raise HTTPException(status_code=404, detail="Task not found.")
    db.execute("UPDATE tasks SET assigned_employee_id=?, department_id=?, status=CASE WHEN status='pending' "
               "AND depends_on_json='[]' THEN 'assigned' ELSE status END, updated_at=? WHERE id=?",
               (e["id"], e["department_id"], db.utcnow(), task_id))
    db.task_log(task_id, f"Assigned/reassigned to {e['name']} ({e['employee_id']})", "info", e["id"])
    db.audit(ceo["username"], "assign_task", "task", task_id, {"employee_id": e["id"]})
    db.activity("task_assigned", f"Assigned task #{task_id} to {e['name']}",
                {"task_id": task_id, "employee_id": e["id"]}, actor=ceo["username"],
                entity_type="task", entity_id=task_id)
    events.publish("task_updated", {"id": task_id})
    runner.kick()
    return get_task(task_id, ceo)


@router.post("/{task_id}/transfer")
def transfer_task(task_id: int, payload: models.TransferRequest, ceo=security.CEO) -> dict:
    d = db.one("SELECT * FROM departments WHERE id=?", (payload.department_id,))
    if not d:
        raise HTTPException(status_code=404, detail="Department not found.")
    emp = None
    if payload.assigned_employee_id:
        emp = db.one("SELECT * FROM employees WHERE id=? AND department_id=? AND status='active'",
                     (payload.assigned_employee_id, d["id"]))
        if not emp:
            raise HTTPException(status_code=400, detail="Employee does not belong to the target department.")
    else:
        emp = db.one("SELECT * FROM employees WHERE department_id=? AND status='active' "
                     "ORDER BY CASE WHEN is_coo=1 THEN 1 ELSE 0 END, id LIMIT 1", (d["id"],))
    db.execute("UPDATE tasks SET department_id=?, assigned_employee_id=?, updated_at=? WHERE id=?",
               (d["id"], emp["id"] if emp else None, db.utcnow(), task_id))
    db.task_log(task_id, f"Transferred to {d['name']}" + (f" ({emp['name']})" if emp else ""),
                "info", emp["id"] if emp else None)
    db.audit(ceo["username"], "transfer_task", "task", task_id,
             {"department_id": d["id"], "employee_id": emp["id"] if emp else None})
    db.activity("task_transferred", f"Task #{task_id} transferred to {d['name']}",
                {"task_id": task_id, "department_id": d["id"]}, actor=ceo["username"],
                entity_type="task", entity_id=task_id)
    events.publish("task_updated", {"id": task_id})
    runner.kick()
    return get_task(task_id, ceo)


@router.post("/{task_id}/retry")
def retry_task(task_id: int, ceo=security.CEO) -> dict:
    t = db.one("SELECT * FROM tasks WHERE id=?", (task_id,))
    if not t:
        raise HTTPException(status_code=404, detail="Task not found.")
    if t["status"] not in ("failed", "waiting_for_approval"):
        raise HTTPException(status_code=409, detail="Only failed or approval-waiting tasks can be retried.")
    db.execute("UPDATE tasks SET status='pending', retry_count=0, next_run_at=NULL, error_text='', "
               "progress=0, updated_at=? WHERE id=?", (db.utcnow(), task_id))
    db.task_log(task_id, "CEO requested retry.", "info")
    db.audit(ceo["username"], "retry_task", "task", task_id)
    events.publish("task_updated", {"id": task_id, "status": "pending"})
    runner.kick()
    return get_task(task_id, ceo)


@router.delete("/{task_id}")
def delete_task(task_id: int, ceo=security.CEO) -> dict:
    t = db.one("SELECT * FROM tasks WHERE id=?", (task_id,))
    if not t:
        raise HTTPException(status_code=404, detail="Task not found.")
    if t["status"] in ("in_progress", "waiting_for_approval"):
        raise HTTPException(status_code=409, detail="Cannot delete a running task; pause the employee or reject approval first.")
    db.execute("DELETE FROM tasks WHERE id=?", (task_id,))
    db.audit(ceo["username"], "delete_task", "task", task_id, {"title": t["title"]})
    events.publish("task_updated", {"id": task_id, "deleted": True})
    return {"ok": True}
