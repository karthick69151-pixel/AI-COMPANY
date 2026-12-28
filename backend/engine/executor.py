"""Persistent background task queue with dependencies, retries, deadlines and real model calls."""
from __future__ import annotations

import asyncio
import random
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from .. import config, db
from ..providers.base import ChatMessage, ProviderError
from ..providers.registry import call_for_employee, configured_providers
from . import approvals, events
from . import deliverables


def _parse_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        try:
            return datetime.strptime(value, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
        except ValueError:
            return None


class TaskRunner:
    def __init__(self) -> None:
        self._workers: list[asyncio.Task] = []
        self._stop = asyncio.Event()
        self._active: set[int] = set()

    async def start(self) -> None:
        self._stop.clear()
        for i in range(config.MAX_WORKERS):
            self._workers.append(asyncio.create_task(self._worker(i), name=f"aic-worker-{i}"))

    async def stop(self) -> None:
        self._stop.set()
        for w in self._workers:
            w.cancel()
        await asyncio.gather(*self._workers, return_exceptions=True)
        self._workers.clear()

    def kick(self) -> None:
        events.publish("queue_tick", {"ts": db.utcnow()})

    async def _worker(self, index: int) -> None:
        while not self._stop.is_set():
            try:
                task = self._claim_next()
                if task is None:
                    await asyncio.wait_for(self._stop.wait(), timeout=0.6)
                    continue
                await self._run_task(task)
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001
                db.activity("worker_error", f"Worker {index} error: {e}", severity="error", actor="TaskRunner")
                await asyncio.sleep(0.5)

    def _claim_next(self) -> dict[str, Any] | None:
        if db.get_setting("emergency_pause") == "1":
            return None
        now = db.utcnow()
        candidates = db.rows(
            """SELECT t.*, e.name AS employee_name, e.employee_id AS employee_code, e.system_prompt,
                      e.temperature, e.provider_id, e.model, e.status AS employee_status,
                      e.is_coo, e.id AS emp_id
               FROM tasks t JOIN employees e ON e.id = t.assigned_employee_id
               WHERE t.status IN ('pending','assigned')
                 AND e.status = 'active'
                 AND (t.next_run_at IS NULL OR t.next_run_at <= ?)
               ORDER BY CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1
                                        WHEN 'medium' THEN 2 ELSE 3 END, t.id ASC""",
            (now,))
        for t in candidates:
            if t["id"] in self._active:
                continue
            deps = db.json_loads(t["depends_on_json"], [])
            if deps:
                dep_rows = db.rows(f"SELECT id, status, error_text FROM tasks WHERE id IN ({','.join('?' for _ in deps)})",
                                   tuple(deps))
                dep_map = {r["id"]: r for r in dep_rows}
                for dep_id in deps:
                    dep = dep_map.get(dep_id)
                    if dep is None:
                        self._fail(t, f"Dependency task #{dep_id} does not exist.", final=True)
                        break
                    if dep["status"] == "failed":
                        self._fail(t, f"Dependency task #{dep_id} failed: {dep['error_text']}", final=True)
                        break
                    if dep["status"] != "completed":
                        break
                else:
                    return t
                continue
            return t
        return None

    def _fail(self, t: dict[str, Any], error: str, final: bool = False) -> None:
        with db.transaction() as conn:
            conn.execute("UPDATE tasks SET status=?, error_text=?, completed_at=?, updated_at=? WHERE id=?",
                         ("failed" if final else "pending", error[:2000],
                          db.utcnow() if final else None, db.utcnow(), t["id"]))
            db.task_log(t["id"], error, "error", conn=conn)
        db.activity("task_failed", f"Task #{t['id']} failed: {t['title'][:80]}",
                    {"task_id": t["id"], "error": error[:300]}, severity="error", actor=t.get("employee_name", "System"))
        events.publish("task_updated", {"id": t["id"], "status": "failed" if final else "pending"})

    def _succeed(self, task_id: int, text: str, employee_id: int, workflow_id: int | None = None) -> None:
        with db.transaction() as conn:
            conn.execute("UPDATE tasks SET status='completed', progress=100, result_text=?, error_text='', "
                         "completed_at=?, updated_at=? WHERE id=?",
                         (text, db.utcnow(), db.utcnow(), task_id))
            db.task_log(task_id, "Task completed successfully.", "success", employee_id, conn=conn)
        db.activity("task_completed", f"Completed: {text[:100]}", {"task_id": task_id},
                    severity="success", actor="AI Employee", entity_type="task", entity_id=task_id)
        events.publish("task_updated", {"id": task_id, "status": "completed"})

    async def _run_task(self, t: dict[str, Any]) -> None:
        tid = t["id"]
        self._active.add(tid)
        started = time.perf_counter()
        employee = db.one("SELECT * FROM employees WHERE id=?", (t["assigned_employee_id"],))
        try:
            if not employee or employee["status"] != "active":
                raise ProviderError("Assigned employee is missing or inactive.")
            if db.get_setting("emergency_pause") == "1":
                return
            deadline = _parse_dt(t.get("deadline"))
            if deadline and datetime.now(timezone.utc) > deadline:
                raise ProviderError("Task deadline exceeded before execution started.")
            with db.transaction() as conn:
                conn.execute("UPDATE tasks SET status='in_progress', progress=20, attempt=attempt+1, "
                             "started_at=COALESCE(started_at,?), error_text='', updated_at=? WHERE id=?",
                             (db.utcnow(), db.utcnow(), tid))
                db.task_log(tid, f"Assigned to {employee['name']} ({employee['employee_id']}); invoking configured model.",
                            "info", employee["id"], conn=conn)
            events.publish("task_updated", {"id": tid, "status": "in_progress", "progress": 20})

            messages = self._build_context(t)
            result = await call_for_employee(employee, employee["system_prompt"], messages,
                                             task_id=tid, temperature=float(employee["temperature"] or 0.4))
            # Gentle pacing to reduce Gemini free-tier 429 bursts when many tasks are queued.
            await asyncio.sleep(1.5)
            duration_ms = int((time.perf_counter() - started) * 1000)
            db.execute("UPDATE tasks SET progress=60, updated_at=? WHERE id=?", (db.utcnow(), tid))
            db.task_log(tid, f"Model response received ({result.provider_id}/{result.model}, "
                             f"{result.total_tokens} tokens, {duration_ms}ms"
                             + (", fallback used" if result.meta.get("fallback_used") else "") + ").",
                        "info", employee["id"], {"tokens": result.total_tokens,
                                                  "cost_estimate": result.cost_estimate,
                                                  "usage_note": result.usage_note})

            try:
                files_result = deliverables.write_files_for_task(t, result.text)
            except Exception as file_err:  # noqa: BLE001
                files_result = {"written": [], "project": None, "source": None}
                db.task_log(tid, f"Deliverable materialization skipped: {str(file_err)[:300]}", "warn", employee["id"])
            clean_text = deliverables.strip_file_blocks(result.text)
            action_reqs = approvals.parse_action_requests(clean_text, tid, employee["id"], t.get("parent_workflow_id"))
            db.message(tid, clean_text, employee["id"], None, t.get("parent_workflow_id"),
                       direction="agent_to_ceo")

            if files_result.get("written"):
                names = ", ".join(f["path"] for f in files_result["written"][:8])
                more = "" if len(files_result["written"]) <= 8 else f" (+{len(files_result['written']) - 8} more)"
                src = "deterministic delivery blueprint (agent output contained no file blocks)" if files_result.get("source") == "blueprint" else "agent-produced file blocks"
                db.task_log(tid, f"Materialized {len(files_result['written'])} deliverable file(s) into project '{files_result['project']}' via {src}: {names}{more}",
                            "success", employee["id"], {"project": files_result.get("project"), "source": files_result.get("source"), "files": files_result.get("written", [])[:50]})
                db.activity("deliverables_written", f"Task #{tid} produced project files: {files_result['project']}",
                            {"task_id": tid, "project": files_result.get("project"), "file_count": len(files_result["written"])},
                            severity="success", actor=employee["name"], entity_type="task", entity_id=tid)

            if action_reqs:
                with db.transaction() as conn:
                    conn.execute("UPDATE tasks SET progress=80, status='waiting_for_approval', "
                                 "result_text=?, updated_at=? WHERE id=?", (clean_text, db.utcnow(), tid))
                    db.task_log(tid, f"{len(action_reqs)} sensitive action(s) queued for mandatory CEO approval.",
                                "warn", employee["id"], conn=conn)
                db.execute("INSERT INTO employee_performance (employee_id, task_id, success, duration_ms, "
                           "tokens_used, cost_estimate, note) VALUES (?,?,?,?,?,?,?)",
                           (employee["id"], tid, 0, duration_ms, result.total_tokens, result.cost_estimate,
                            "Awaiting CEO approval"))
                events.publish("task_updated", {"id": tid, "status": "waiting_for_approval", "progress": 80})
                return

            self._succeed(tid, clean_text, employee["id"], t.get("parent_workflow_id"))
            db.execute("INSERT INTO employee_performance (employee_id, task_id, success, duration_ms, "
                       "tokens_used, cost_estimate, note) VALUES (?,?,?,?,?,?,?)",
                       (employee["id"], tid, 1, duration_ms, result.total_tokens, result.cost_estimate,
                        f"{result.provider_id}/{result.model}"))
            db.execute("UPDATE employees SET last_active_at=? WHERE id=?", (db.utcnow(), employee["id"]))
            self._sync_workflow(t.get("parent_workflow_id"))
        except Exception as e:  # noqa: BLE001
            err = str(e)
            retry_count = int(t.get("retry_count") or 0)
            max_retries = int(t.get("max_retries") or config.MAX_RETRIES)
            final = retry_count >= max_retries or not getattr(e, "retryable", True)
            is_rate_limit = "429" in err or "503" in err or "quota" in err.lower()
            base_backoff = (8 * (2 ** retry_count)) if is_rate_limit else (2 * (2 ** retry_count))
            backoff = min(60, base_backoff) + random.uniform(0.5, 2.5)
            with db.transaction() as conn:
                if final:
                    conn.execute("UPDATE tasks SET status='failed', error_text=?, completed_at=?, updated_at=? WHERE id=?",
                                 (err[:2000], db.utcnow(), db.utcnow(), tid))
                else:
                    nxt = (datetime.now(timezone.utc) + timedelta(seconds=backoff)).strftime("%Y-%m-%d %H:%M:%S")
                    conn.execute("UPDATE tasks SET status='pending', retry_count=retry_count+1, next_run_at=?, "
                                 "error_text=?, updated_at=? WHERE id=?",
                                 (nxt, err[:2000], db.utcnow(), tid))
                db.task_log(tid, f"Attempt {t.get('attempt', 0) + 1} failed: {err[:500]}", "error",
                            t.get("assigned_employee_id"), conn=conn)
            db.execute("INSERT INTO employee_performance (employee_id, task_id, success, duration_ms, note) "
                       "VALUES (?,?,0,?,?)",
                       (t.get("assigned_employee_id"), tid, int((time.perf_counter() - started) * 1000),
                        err[:300]))
            db.activity("task_failed", f"Task #{tid} failed: {t['title'][:80]}",
                        {"task_id": tid, "error": err[:300], "final": final},
                        severity="error", actor=t.get("employee_name", "AI Employee"),
                        entity_type="task", entity_id=tid)
            events.publish("task_updated", {"id": tid, "status": "failed" if final else "pending"})
            self._sync_workflow(t.get("parent_workflow_id"), failed=final)
        finally:
            self._active.discard(tid)

    def _build_context(self, t: dict[str, Any]) -> list[ChatMessage]:
        parts: list[str] = [f"TASK: {t['title']}", f"DESCRIPTION: {t.get('description') or ''}",
                            f"INSTRUCTIONS: {t.get('instructions') or ''}"]
        deps = db.json_loads(t.get("depends_on_json"), [])
        if deps:
            dep_rows = db.rows(f"SELECT id, title, result_text FROM tasks WHERE id IN ({','.join('?' for _ in deps)})",
                               tuple(deps))
            parts.append("UPSTREAM DEPENDENCY RESULTS:")
            for d in dep_rows:
                parts.append(f"--- Task #{d['id']} ({d['title']}) ---\n{(d.get('result_text') or '')[:12000]}")
        prior = db.rows("SELECT content, direction FROM messages WHERE task_id=? ORDER BY id DESC LIMIT 6", (t["id"],))
        if prior:
            parts.append("PRIOR TASK MESSAGES:")
            for m in reversed(prior):
                parts.append(f"[{m['direction']}] {m['content'][:4000]}")
        parts.append(
            "OUTPUT RULES: Return the completed work product directly. "
            "When the task asks you to build/create/write code, a website, app, document, or files, you MUST include the actual deliverable files as machine-readable blocks: "
            "<<FILE path=\"relative/path.ext\">>\n...full file content...\n<</FILE>> "
            "(use relative paths like index.html, src/app.tsx, README.md; include every file needed). "
            "Also include a short plain-language summary of what you built and how to run/open it. "
            "If (and only if) your work requires a sensitive external action, append: "
            "<<ACTION_REQUEST type=send_email>>{\"summary\":\"...\",\"to\":\"...\",\"subject\":\"...\",\"body\":\"...\"}<</ACTION_REQUEST>> "
            "Allowed types: send_email, spend_money, publish_content, delete_file, external_api, "
            "business_commitment, modify_production. Never claim an action was executed or deployed; local files are deliverables, deployment/publishing requires approval.")
        return [ChatMessage("user", "\n\n".join(parts)[:config.MAX_PROMPT_CHARS])]

    def _sync_workflow(self, workflow_id: int | None, failed: bool = False) -> None:
        if not workflow_id:
            return
        tasks = db.rows("SELECT status FROM tasks WHERE parent_workflow_id=?", (workflow_id,))
        if not tasks:
            return
        statuses = {x["status"] for x in tasks}
        if failed or "failed" in statuses:
            new_status = "failed"
        elif "waiting_for_approval" in statuses:
            new_status = "waiting_for_approval"
        elif statuses == {"completed"}:
            new_status = "completed"
        elif "in_progress" in statuses or "pending" in statuses or "assigned" in statuses:
            new_status = "running"
        else:
            return
        db.execute("UPDATE workflows SET status=?, updated_at=? WHERE id=?", (new_status, db.utcnow(), workflow_id))
        events.publish("workflow_updated", {"id": workflow_id, "status": new_status})
        if new_status == "completed":
            from . import orchestrator
            orchestrator.maybe_auto_synthesize(workflow_id)


runner = TaskRunner()
