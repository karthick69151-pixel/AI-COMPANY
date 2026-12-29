# Atlas Global Technologies — API Reference

Base URL: `http://127.0.0.1:8000` · Interactive docs: `/docs` · OpenAPI JSON: `/openapi.json`

## Authentication & common behaviour

- All endpoints except `/api/health`, `GET /api/auth/status`, `POST /api/auth/setup`, and `POST /api/auth/login` require an authenticated CEO session.
- Authenticate via the `aic_session` HttpOnly cookie (set by `/setup` and `/login`) or `Authorization: Bearer <token>`.
- On first run, when `AIC_CEO_PASSWORD` is unset, `GET /api/auth/status` reports `"configured": false` and `/api/auth/setup` creates the CEO account.
- All write endpoints validate input with Pydantic models and are protected by a sliding-window rate limiter (`429` on excess).
- Errors return `{"detail": "..."}` with standard HTTP status codes (`400`, `401`, `403`, `404`, `409`, `429`).
- Timestamps are UTC ISO-8601 strings (`YYYY-MM-DD HH:MM:SS` or ISO with offset).
- SSE stream: `GET /api/events` emits JSON `event:` frames (`queue_tick`, `task_updated`, `approval_requested`, `workflow_updated`, etc.) for live UI refresh.

---

## System & auth (14)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health` | Public health: `status`, `demo_mode`, `emergency_pause`, `configured_providers` (no filesystem paths). |
| `GET` | `/api/auth/status` | Public: whether first-run CEO setup is required, auth mode. |
| `POST` | `/api/auth/setup` | First-run CEO creation. Body: `{"username": "ceo", "password": "..."}` (≥ 12 chars, not a common password). Sets session cookie. |
| `POST` | `/api/auth/login` | Body: `{"username": "...", "password": "..."}`. Rate- and lockout-protected. Sets session cookie and returns token. |
| `POST` | `/api/auth/logout` | Revokes current session and clears cookie. |
| `GET` | `/api/auth/me` | Current CEO identity and session info. |
| `GET` | `/api/auth/sessions` | List active CEO sessions (never returns tokens). |
| `POST` | `/api/auth/revoke-sessions` | Revoke all other active CEO sessions. |
| `GET` | `/api/events` | Server-Sent Events live update stream. |
| `POST` | `/api/system/emergency-pause` | Stops workers from claiming new tasks; audit-logged. |
| `POST` | `/api/system/resume` | Lifts emergency pause; audit-logged. |
| `GET` | `/api/settings` | Returns all key/value settings. |
| `PATCH` | `/api/settings/{key}` | Update a setting. Body: `{"value": "..."}`. |
| `GET` | `/api/announcements` | CEO announcements (pinned first). |
| `POST` | `/api/announcements` | Create announcement: `{"title", "body", "pinned"}`. |
| `DELETE` | `/api/announcements/{announcement_id}` | Delete an announcement. |
| `POST` | `/api/demo/load` | Insert explicitly labelled `[DEMO DATA]` sample records (idempotent). |
| `POST` | `/api/demo/purge` | Remove all demo-labelled records. |

---

## Dashboard (1)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/dashboard/overview` | CEO Command Center payload: `company`, `employees`, `tasks`, `approvals` (pending count + first 5), `finance` (revenue/expenses/net/demo count), `usage`, `departments` (performance), `activity`, `announcements`, `week_activity`, `updated_at`. |

---

## Departments (3)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/departments` | All 11 departments with employee/task counts, head ID, accent, status. |
| `GET` | `/api/departments/{department_id}` | Department details: tasks, employees, reports, activity history. |
| `PATCH` | `/api/departments/{department_id}/status` | Set `active` / `paused`. |

---

## Employees (8)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/employees` | All employees with `employee_id` code, role, department, status, model, current task, performance stats. |
| `GET` | `/api/employees/{employee_id}` | Employee detail: job description, system prompt, skills/tools, permissions, task reports, logs, conversations. |
| `POST` | `/api/employees` | Hire employee (`201`). Body: `EmployeeCreate` (see below). |
| `PATCH` | `/api/employees/{employee_id}` | Edit any employee field (`EmployeeUpdate`). |
| `POST` | `/api/employees/{employee_id}/pause` | Pause employee (stops task claiming). |
| `POST` | `/api/employees/{employee_id}/activate` | Re-activate employee. |
| `DELETE` | `/api/employees/{employee_id}` | Remove employee (soft-remove; preserves history). |

`EmployeeCreate` / `EmployeeUpdate` fields: `name`, `designation`, `department_id`, `job_description`, `system_prompt`, `provider_id`, `model`, `temperature` (0–2), `skills[]`, `tools[]`, `action_permissions[]`, `status` (`active`/`paused`/`removed`).

---

## Tasks (8)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/tasks` | List tasks. Query: `status` (comma-separated), `department_id`, `employee_id`, `limit` (≤ 500). |
| `GET` | `/api/tasks/{task_id}` | Task detail including output/report, `logs`, `messages`, `approvals`, and `project` (real deliverable files when the agent emitted `<<FILE path="...">>` blocks). |
| `GET` | `/api/tasks/projects` | List all local deliverable projects under `data/projects/` with file listings. |
| `GET` | `/api/tasks/projects/{project_name}/file?path=...` | Read a file inside a local deliverable project (UTF-8 text plus size; traversal blocked). |
| `GET` | `/api/delivery/model` | MNC delivery governance model: G0–G4 stage gates, accountable roles, L1–L4 escalation matrix, principles, CEO approval types. |
| `GET` | `/api/delivery/status-report` | Grounded CEO/client status report built only from verified DB records (counts, open work, completions, disclosure). |
| `GET` | `/api/delivery/status-report.md` | Same status report as downloadable Markdown. |
| `POST` | `/api/tasks` | Create and queue a task (`201`). Body: `TaskCreate` (see below). |
| `PATCH` | `/api/tasks/{task_id}` | Update task fields / status (`TaskUpdate`). |
| `POST` | `/api/tasks/{task_id}/assign` | Assign to an employee (or auto-select by department). Body: `{"employee_id": int \| null}`. |
| `POST` | `/api/tasks/{task_id}/transfer` | Transfer task to another department/employee. Body: `{"department_id": int, "assigned_employee_id": int \| null}`. |
| `POST` | `/api/tasks/{task_id}/retry` | Re-queue a failed task. |
| `DELETE` | `/api/tasks/{task_id}` | Delete a task. |
| `GET` | `/api/tasks/suggest?title=...` | Predict the best-fit employee/department for a task title via the deterministic auto-router. |

`TaskCreate` fields: `title` (3–200), `description`, `instructions`, `department_id`, `assigned_employee_id`, `priority` (`low`/`medium`/`high`/`critical`), `sensitivity` (`internal`/`sensitive`/`critical`), `action_type` (one of the 7 sensitive types), `action_payload` (JSON object), `approval_required`, `depends_on[]` (task IDs), `deadline` (ISO-8601), `max_retries` (0–5), `attachments[]`.

Setting `action_type`, `sensitivity` of `sensitive`/`critical`, or `approval_required: true` creates a pending CEO approval and moves the task to `waiting_for_approval`.

---

## Approvals (3)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/approvals` | Approval queue + history. Query: `status` (comma-separated: `pending`, `approved`, `rejected`, `modification_requested`). Includes parsed `details`, `requested_by_name`, `task_title`. |
| `GET` | `/api/approvals/{approval_id}` | Single approval with full action details. |
| `POST` | `/api/approvals/{approval_id}/decide` | CEO decision. Body: `{"decision": "approved" \| "rejected" \| "modification_requested", "note": "..."}`. Only `approved` triggers the allowlisted side-effect handler. |

Sensitive action types: `send_email`, `spend_money`, `publish_content`, `delete_file`, `external_api`, `business_commitment`, `modify_production`.

---

## Workflows / AI COO orchestration (4)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/workflows` | List COO workflows with status, task count, final report. |
| `GET` | `/api/workflows/{workflow_id}` | Workflow detail including generated DAG, display plan, task statuses, and synthesis. |
| `POST` | `/api/workflows` | Launch a CEO instruction (`201`). Body: `{"instruction": "...", "title": "..."}`. The AI COO plans a dependency-aware DAG across departments and creates the tasks. |
| `POST` | `/api/workflows/{workflow_id}/synthesize` | Synthesize the completed workflow's task outputs into a final CEO report via the COO model. |

---

## Providers & usage (4)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/providers` | Provider statuses (configured vs unconfigured, default models, enabled flags) — **never** returns API keys. |
| `PATCH` | `/api/providers/{provider_id}` | Configure provider: `{"default_model": "...", "enabled": true}`. Provider IDs: `huggingface`, `openrouter`, `gemini`, `openai_compatible`, `ollama`. |
| `POST` | `/api/providers/assign` | Assign models: `{"provider_id": "...", "model": "...", "employee_ids": [1,2]}`. Empty `employee_ids` updates defaults. |
| `GET` | `/api/providers/usage` | Recent LLM usage records (employee, provider, model, prompt/completion/total tokens, latency, cost estimate, status, error). Query: `limit` (≤ 100 default). |

---

## Finance (3)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/finance` | Ledger entries + totals. Query: `limit` (≤ 200 default). |
| `POST` | `/api/finance` | Add a manual revenue/expense entry (`201`): `{"kind": "revenue" \| "expense", "category", "description", "amount" (> 0), "currency", "reference", "recorded_at"}`. |
| `DELETE` | `/api/finance/{entry_id}` | Delete an entry. |

---

## Analytics & audit (4)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/analytics/summary` | Aggregated KPIs, agent analytics, department performance, model usage. |
| `GET` | `/api/analytics/reports` | Task reports/employee performance history. |
| `GET` | `/api/analytics/activity` | Activity timeline. Query: `limit` (≤ 100 default). |
| `GET` | `/api/analytics/audit` | HMAC-chained audit log of CEO/security events. Query: `limit` (≤ 100 default). |
| `GET` | `/api/analytics/audit/verify` | Verify tamper-evident audit chain: `{ok, checked, legacy, broken_at}`. |

---

## Enterprise Workplace (18)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/workplace/overview` | HQ summary: employee/department/room counts, PA identity, upcoming meetings, pending CEO approvals, open incidents, access events today, department floors. |
| `GET` | `/api/workplace/org` | Reporting hierarchy (`CEO` → direct reports → nested `direct_reports`), managers list, all employees with `manager_id`, `job_level`, `office`, `badge_no`. |
| `GET` / `POST` | `/api/workplace/rooms` | List 12 rooms with availability/booking counts; create a room. |
| `PATCH` | `/api/workplace/rooms/{room_id}` | Update room status (`available`/`maintenance`). |
| `GET` / `POST` | `/api/workplace/bookings` | List bookings; create a reservation with overlap conflict detection (`409` on clash). |
| `DELETE` | `/api/workplace/bookings/{booking_id}` | Cancel a booking. |
| `GET` / `POST` | `/api/workplace/meetings` | List meetings; schedule a meeting + room booking + attendees. |
| `PATCH` | `/api/workplace/meetings/{meeting_id}` | Update meeting status (`in_progress`/`cancelled`/`completed`). |
| `POST` | `/api/workplace/meetings/{meeting_id}/complete` | Save minutes, decisions and action items; each action item creates a real auto-routed task. |
| `GET` / `POST` | `/api/workplace/access` / `/api/workplace/access/check-in` | Access log; employee badge or visitor check-in with host and gate. |
| `POST` | `/api/workplace/access/check-out` | Close an active check-in (`{"log_id": int}`). |
| `GET` / `POST` | `/api/workplace/incidents` | Security incident queue; report an incident. |
| `PATCH` | `/api/workplace/incidents/{incident_id}` | Update incident status/resolution. |
| `GET` / `POST` | `/api/workplace/announcements` | Company notices (pinned first); post a notice. |
| `DELETE` | `/api/workplace/announcements/{announcement_id}` | Remove a notice. |
| `POST` | `/api/workplace/pa/ask` | Ask Executive PA Evelyn (`AIC-0097`) a real model-backed question grounded in verified DB records; optional `create_task`, mandatory CEO approval gate for sensitive actions. |
| `GET` | `/api/workplace2/state` | 3D training floor state: running flag, zones, admitted agents (role, zone, open jobs, trained), available employees, seniors, jobs, training sessions. |
| `POST` | `/api/workplace2/start` | Start or pause Workplace 2 (`{"running": true|false}`); audited and published over SSE. |
| `POST` | `/api/workplace2/onboard` | Admit an existing employee (`employee_id`) or hire a new intern/agent (`name`, `designation`, `department_id`, `role`) onto the 3D floor with zero sensitive action permissions. |
| `POST` | `/api/workplace2/assign` | Assign a real CEO task (`title`, `description`, `priority`) to an intern/agent already admitted to the 3D floor. |
| `POST` | `/api/workplace2/training` | Start a senior-led training session (mentor must be a senior/lead/manager/officer; trainees must be floor members); creates a real meeting + training session record. |
| `POST` | `/api/workplace2/training/{session_id}/complete` | Complete a training session, close its meeting, mark trainees `trained=1` and move interns to the desk bay. |

---

## 3D Company Tower (2)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/tower3d/overview` | Full 14-level skyscraper model (`plaza`, `floor-1`..`floor-12`, `roof`) with real rooms, people, active tasks, Floor 2 training sessions, company KPIs, pending CEO approvals, and recent activity. |
| `POST` | `/api/tower3d/floors/{floor_key}/directive` | Dispatch a real CEO task (`201`) from inside any tower floor (validates active employee on that floor/department or auto-routes; `sensitivity="internal"`). |

---

## Total

13 routers = **78 operations**, exported from `backend/main.py`.
