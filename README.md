# Atlas Global Technologies — Executive Command Console

An MNC-style, CEO-controlled AI delivery platform branded as **Atlas Global Technologies**, with a floating **PA Evelyn chatbot** (mobile & desktop) grounded in verified company records: **you are the CEO**, and 101 AI employees — coordinated by an **AI COO**, supported by an **Executive PA** and a **Security & Facilities** department — work across 11 departments in a full virtual headquarters (12 rooms, Jarvis Meeting Hall, access control). Real LLM calls, a real dependency-aware task queue, **real project deliverables**, stage-gated MNC delivery governance, and a **backend-enforced approval gate** for every sensitive action.

Built for ordinary Windows laptops (tested target: Windows 10, Intel i3-5005U, 4 GB RAM, no Docker). Backend is Python + FastAPI + SQLite; frontend is React 19 + TypeScript + Vite + Tailwind CSS v4. Zero heavy runtime dependencies.

---

## Quick start (Windows PowerShell)

```powershell
cd "D:\ai company"

# 1. (Optional) connect a real AI provider
Copy-Item .env.example .env
#    Edit .env and set e.g. OPENROUTER_API_KEY=... or GEMINI_API_KEY=...
#    Or leave all keys empty to explore the console without AI execution.

# 2. Build frontend + start backend (first run installs npm packages)
.\start.ps1

# Or force a frontend rebuild:
.\start.ps1 -Build

# One-click detached start (double-click start-server.cmd or run it in cmd):
#   start-server.cmd
# Runs the server outside PowerShell so it keeps running even if the terminal closes.
# Direct Python equivalent: python scripts/serve_local.py --open
```

Open **http://localhost:8000** or **http://127.0.0.1:8000** on desktop or mobile — port **8000** serves both the API and the built frontend. Port **5173** is only for the Vite dev server (`.\start-dev.ps1`); opening 5173 without `start-dev.ps1` running will not load the app. Also avoid opening `frontend/dist/index.html` directly as a `file://` path — always serve it via port 8000.

The site is responsive, installable as a PWA via `manifest.webmanifest`, loads Google Fonts non-blockingly (slow or blocked font CDN never causes a white screen), and shows a floating **PA Evelyn** chat launcher on every screen after CEO login. On first launch (when `AIC_CEO_PASSWORD` is not set) the browser shows **CEO Setup** — choose a username and a strong password (≥ 12 chars, not a common password). All subsequent visits require login.

Interactive OpenAPI/Swagger docs: **http://127.0.0.1:8000/docs**.

Other scripts:

```powershell
.\start-dev.ps1   # Vite dev server (5173) + API (8000) with HMR
.\run-tests.ps1   # Backend pytest suite + frontend TypeScript/Vite build
```

Manual equivalent:

```powershell
cd frontend; npm install --no-audit --no-fund; npm run build; cd ..
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Python 3.10+ (3.12 tested), `fastapi`, `uvicorn`, `pydantic`; Node 18+ (Node 24 tested). `requirements.txt` lists the Python packages; `pytest` is only needed for tests.

---

## Important honesty notes

- **No provider key by default → no fake AI.** All 101 seeded employees can be pre-assigned real provider model IDs, but **no inference runs until a provider key is set in `.env`**. Until then, tasks fail visibly with a clear "not configured" error rather than returning canned text. Gemini AI Studio offers a real free/no-card tier (rate-limited); Claude API and Hugging Face Inference Providers require paid credits/PRO; Ollama is free with a local daemon.
- **Free tiers are not unlimited.** OpenRouter free models, Gemini free quota, and Groq free tier all have rate limits and changing model availability. Verify current model IDs with your provider. For fully offline use, [Ollama](https://ollama.com) with a small model (`qwen2.5:0.5b`, `llama3.2:1b`, `phi3:mini`) works within 4 GB RAM — quality will be modest.
- **Approved side effects are honest.** Sending email, webhook calls, and file deletion execute only if the matching integration is configured in `.env`; otherwise the approval log states clearly that no side effect was executed. There is no simulation of external actions.
- **Demo data is opt-in and labelled.** `POST /api/demo/load` inserts `[DEMO DATA]` records (tasks, reports, finance, approvals, activity) for exploring charts. `POST /api/demo/purge` removes them. Demo data is never generated automatically.

---

## Architecture

```
D:\ai company
├── backend/
│   ├── main.py               # FastAPI app, lifespan, SPA serving, security headers
│   ├── config.py             # Env-only configuration (keys never reach browser)
│   ├── db.py                 # sqlite3 schema init, transactions, 11-dept / 101-employee seed
│   ├── workplace_seed.py     # Idempotent workplace seed & migration (PA, SEC, rooms, meetings)
│   ├── schema.sql            # Full relational schema
│   ├── security.py           # PBKDF2 auth, hashed sessions, RBAC, rate limit, approval gate
│   ├── models.py             # Pydantic request validation
│   ├── providers/
│   │   ├── base.py           # ChatMessage / ProviderError abstractions
│   │   ├── adapters.py       # OpenRouter, Gemini, OpenAI-compatible, Ollama HTTP adapters
│   │   └── registry.py       # Provider config, fallback chain, usage/token accounting
│   ├── engine/
│   │   ├── events.py         # Server-Sent Events hub (/api/events)
│   │   ├── executor.py       # 2-worker queue, dependencies, retries, deadlines, CLI-style tools
│   │   ├── orchestrator.py   # AI COO planning → DAG → final synthesis
│   │   └── approvals.py      # Approval creation, action-request parsing, allowlisted side effects
│   ├── routers/              # 12 routers, incl. /api/workplace (PA, org, hall, security)
│   └── tests/                # 24 automated integration tests (zero extra HTTP test deps)
├── frontend/
│   ├── src/App.tsx           # JARVIS-style dark shell, sidebar, SSE live refresh
│   ├── src/pages/            # 11 pages (Dashboard, Departments, Employees, Tasks,
│   │                         #   Approvals, Orchestration, Providers, Finance, Analytics,
│   │                         #   Workplace + PA Desk, Auth)
│   ├── src/components/
│   │   ├── ui.tsx            # HUD panels, gauges, badges, modals, progress bars
│   │   ├── motion.tsx        # Motion.dev springs, GSAP 3D tilt, spotlight, sliders
│   │   ├── VantaBackground.tsx # Vanta.js FOG + Three.js volumetric WebGL backdrop
│   │   ├── CommandPalette.tsx # CEO quick-command palette (Ctrl/Cmd+K)
│   │   └── HQScene3D.tsx     # Interactive Three.js 3D holographic HQ digital twin
│   ├── src/hooks/            # Lenis smooth scroll + GSAP ScrollTrigger & 3D reveal
│   └── dist/                 # Built SPA served by FastAPI
├── docs/API.md               # Complete endpoint reference
├── data/
│   ├── company.db            # SQLite database (created on first start)
│   ├── exports/              # Only directory where delete_file approvals may delete
│   └── logs/                 # Runtime log directory
├── .env.example
├── start.ps1 / start-server.cmd / scripts/serve_local.py / start-dev.ps1 / run-tests.ps1
└── requirements.txt
```

**All data lives in `data/company.db` (SQLite WAL mode)** — no external database, no Redis, no Docker.

---

## Phases 1–7 implemented

| Phase | Capability | Where |
|---|---|---|
| **1. Foundation** | CEO authentication, SQLite schema, 11 seeded departments, 101 employees, dark JARVIS UI shell | `db.py`, `security.py`, `App.tsx` |
| **2. CEO Dashboard** | KPIs, agent counts, department performance, pending approvals, completed tasks, manual/connected revenue & expenses, task progress, activity timeline, CEO announcements, emergency pause, analytics | `Dashboard.tsx`, `routers/dashboard.py` |
| **3. Employee system** | Unique employee code + name, designation, department, job description, system prompt, model, temperature, skills/tools, current task, status, performance history, task reports/output; hire, edit, assign, transfer, pause/activate, remove, conversations & logs | `Employees.tsx`, `routers/employees.py` |
| **4. Orchestration** | AI COO parses a CEO instruction into a dependency-aware DAG, dispatches tasks across departments, monitors progress, synthesizes a final CEO report; retries, deadlines, error handling, controlled inter-agent messages | `orchestrator.py`, `executor.py`, `Orchestration.tsx` |
| **5. Mandatory approvals** | Backend-enforced gate for `send_email`, `spend_money`, `publish_content`, `delete_file`, `external_api`, `business_commitment`, `modify_production`; pending queue, full details, approve / reject / request modification, complete audit history, no bypass | `security.py`, `approvals.py`, `Approvals.tsx` |
| **6. Provider independence** | OpenRouter, Gemini, OpenAI-compatible, Ollama; per-employee model assignment, free-tier support (with caveats), env-only keys, fallback chain, token/usage tracking, honest failure when unconfigured | `providers/`, `Providers.tsx` |
| **7. Hardening & delivery** | CEO auth + RBAC, PBKDF2 + HttpOnly session cookies, rate limiting, input validation, audit log, emergency pause, tests, README, `.env.example`, `docs/API.md`, PowerShell scripts | `security.py`, `tests/`, scripts |
| **8. Enterprise Workplace** | Executive PA (`AIC-0097`), Security & Facilities department (`SEC`, 4 staff), manager/reporting hierarchy, floor & badge assignments, 12 rooms incl. Jarvis Meeting Hall, conflict-checked bookings, meetings with minutes/decisions/auto-routed action items, visitor/employee access control, security incidents, company notices | `workplace_seed.py`, `routers/workplace.py`, `Workplace.tsx` |
| **9. 3D Spatial Console** | Interactive Three.js holographic HQ digital twin built from live departments, rooms and employee records (orbit, hover, click-to-navigate, room beacons, employee nodes, data pulses); Vanta FOG WebGL backdrop; GSAP 3D tilt/perspective reveals; Motion.dev spring transitions; Lenis smooth scroll; CEO quick-command palette (Ctrl/Cmd+K); reduced-motion & offscreen/4 GB RAM guards | `HQScene3D.tsx`, `VantaBackground.tsx`, `CommandPalette.tsx`, `motion.tsx`, `useGsapReveal.ts`, `useLenis.ts` |
| **10. MNC Delivery Mode** | Build requests produce **real local project files**, not just prose reports: agents emit `<<FILE path="...">>` blocks (materialized under `data/projects/`), and for website build tasks with no file blocks the delivery engine generates an honest, runnable static-site blueprint (HTML/CSS/JS/PWA/README/QA checklist) from the brief. The delivery engine also completes missing minimal Vite/React entry files (`package.json`, `index.html`, `src/main.tsx`) and detects imported frontend packages so agent-generated projects can actually build locally. Task Dossier shows file list, content viewer and download; a dedicated **Project Deliverables** view lists all generated projects. COO orchestration routes build work to ITD with requirements → architecture → implementation → QA style steps. Deployment/publishing still requires CEO approval. | `deliverables.py`, `blueprints.py`, `executor.py`, `orchestrator.py`, `Tasks.tsx`, `Projects.tsx` |
| **11. MNC Delivery Governance** | Atlas Global Technologies operating model: G0 Discovery → G1 Architecture → G2 Implementation → G3 QA & Assurance → G4 Release & Handover, role owners, exit criteria, L1–L4 escalation matrix, CEO approval boundaries, and grounded client-ready status reports (`DELIVERY-CHARTER.md`, `SDLC-STAGE-GATES.md`, `RELEASE-NOTES.md`, `SLA-AND-ESCALATION.md`, `STATUS-REPORT.md`, `qa-report.md`) added to every generated project. No fabricated SLA attainment, client logos or benchmark scores. | `delivery.py`, `routers/delivery.py`, `Delivery.tsx` |
| **12. Workplace 2 — Fully 3D Training Floor** | Interactive WebGL 3D campus with a cinematic **Start** fly-in, opening gate, intern desks, small senior training pod, agent workstations and animated avatars. Click 3D zones/avatars to assign jobs, start senior-led training (real meeting + session records), and hire/admit new agents (zero sensitive action permissions). Live telemetry from real DB state; WebGL fallback and mobile/low-RAM performance guards. | `routers/workplace2.py`, `Workplace2Scene.tsx`, `Workplace2.tsx` |
| **13. 3D Company Tower** | Full 14-level 3D skyscraper modeling the entire company (`Ground Plaza`, Floors 1–12 by department incl. Floor 2 Workplace 2 Training Deck, and `Sky Summit` helipad). Scroll continuously flies the camera up through every floor (GSAP ScrollTrigger + scoped Lenis + Catmull-Rom + `lingerEase`), showing real rooms, people, monitors glowing on active work, mentor→intern knowledge orbs, elevator cab, Motion dossier HUD, floor-level job dispatch, and rooftop CEO approvals. | `routers/tower3d.py`, `CompanyTower3D.tsx`, `Company3D.tsx` |

---

## 3D frontend stack

- **Three.js + Vanta.js** (`vanta`, `three`): volumetric FOG WebGL background plus a real interactive 3D headquarters scene on the Command Center and Company Workplace. Floor slabs, department crystals, room blocks (with a pulsing Jarvis Meeting Hall beacon), employee nodes, orbital rings and activity pulses are generated from verified database records — not decorative filler.
- **GSAP** (`gsap`): pointer-driven 3D card tilt (`gsap.quickTo`), perspective entrance reveals (`gsap.matchMedia`), and ScrollTrigger synchronized with Lenis.
- **Motion** (`motion` / motion.dev): spring physics for page transitions, tab indicators, spotlight cards, animated KPI numbers and staggered grids.
- **Lenis** (`lenis`): buttery wheel/touch smooth scrolling. The 3D scene never hijacks wheel scrolling.
- **CEO Command Palette** (`Ctrl/Cmd+K` or header search icon): keyboard-first jump to any view or executive action (pause/resume, approvals, COO brief, PA desk), filtered search, arrow/Enter/Escape navigation.
- **Performance & accessibility**: DPR capped at 1.5, animation paused when the tab is hidden or the 3D canvas is offscreen, ~160 ambient particles max, full WebGL resource disposal, WebGL-unavailable fallback, `prefers-reduced-motion: reduce` static rendering, stable WebGL lifecycle (no context recreation on parent re-renders), SSE `queue_tick` excluded from UI refresh, and code-split vendor chunks (`vendor-three`, `vendor-vanta`, `vendor-motion`, `vendor-react`).

---

## Departments & AI COO

Departments (seeded with accent colors and performance metrics):

1. `EXEC` — Executive Office (AI COO + Executive PA)
2. `FIN` — Finance
3. `SAL` — Sales
4. `MKT` — Marketing
5. `SUP` — Customer Support
6. `HR` — Human Resources
7. `RES` — Research
8. `ITD` — IT & Development
9. `OPS` — Operations
10. `LEG` — Legal & Compliance
11. `SEC` — Security & Facilities (Security Chief, Access Officer, Facilities Manager, Receptionist)

Each department has its own dashboard view (tasks, active/removed employees, reports, activity history) and each employee has a role-specific system prompt, skills, tools, and allowed action permissions. The **AI COO** (`is_coo=1`) is the only employee that decomposes CEO instructions into cross-department workflows.

---

## How the approval gate works

Every sensitive action is decided by the **backend**, never by the browser or an LLM:

1. A CEO-created task with `action_type` (or `sensitivity` = `sensitive`/`critical`, or `approval_required=true`) creates a pending approval immediately and sets the task to `waiting_for_approval`.
2. An agent may emit `<<ACTION_REQUEST type=spend_money>>{"summary": "...", ...}<</ACTION_REQUEST>>` in its output. The executor parses this into a pending approval only — the side effect does **not** run.
3. The CEO reviews the full action type, summary, JSON details, requesting employee, task/workflow, and sensitivity in **Approvals**, then chooses **Approve**, **Reject**, or **Request modification**.
4. Only an authenticated CEO `POST /api/approvals/{id}/decide` with `decision: "approved"` triggers an allowlisted side-effect handler. `assert_approval_not_bypassed()` verifies an approved record exists before any handler executes; the decision is written to the audit log and activity timeline.
5. Emergency pause (`POST /api/system/emergency-pause`) stops the task workers from claiming new work; `POST /api/system/resume` re-enables them.

**Action types:** `send_email`, `spend_money`, `publish_content`, `delete_file`, `external_api`, `business_commitment`, `modify_production`.

---

## Connecting AI providers

Copy `.env.example` → `.env` and set at least one provider. Keys are read by Python only and **never** returned to the frontend (the Providers page shows configured status only).

| Provider | Env vars | Notes |
|---|---|---|
| **Hugging Face** | `HF_TOKEN` (or `HUGGINGFACEHUB_API_TOKEN`), `HF_BASE_URL` | Inference Providers router at `https://router.huggingface.co/v1`; 108 live chat models listed at `/v1/models`; token needs "Make calls to Inference Providers" permission; free tier credits are limited |
| OpenRouter | `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL` | Many models incl. free-tier; check current free model availability |
| Google Gemini | `GEMINI_API_KEY`, `GEMINI_BASE_URL` | e.g. `gemini-2.5-flash` |
| OpenAI-compatible | `OPENAI_COMPAT_API_KEY`, `OPENAI_COMPAT_BASE_URL` | OpenAI, Groq, Together, LM Studio, etc. |
| Ollama | `OLLAMA_BASE_URL`, optional `OLLAMA_API_KEY` | Local/offline; pull a small model first |

Then in **Providers** (or via `PATCH /api/providers/{id}` and `POST /api/providers/assign`):
- Set a default model per provider, and/or assign a specific `provider_id` + `model` to individual employees.
- Optionally set `AIC_FALLBACK_MODEL` for a global fallback model (used only when a provider is configured).
- Monitor **Usage** for per-employee token counts, latency, cost estimates (where the provider reports them), and errors.

Resource limits for 4 GB RAM: `AIC_MAX_WORKERS=2`, `AIC_TASK_TIMEOUT=120`, `AIC_MAX_RETRIES=2`, `AIC_RATE_LIMIT=180`, `AIC_MAX_PROMPT_CHARS=24000` — all configurable in `.env`.

---

## Security model

- **CEO-only RBAC:** every API route except `/api/health` and `/api/auth/{status,setup,login}` requires an authenticated CEO session (`security.CEO` dependency). AI employees have no API credentials or session tokens.
- **Password storage:** PBKDF2-HMAC-SHA256, 210,000 iterations, random salt; constant-time comparison; minimum 12 characters and common-password rejection on setup; timing-equalised checks for unknown usernames.
- **Login brute-force protection:** per IP+username failure window with automatic lockout (`AIC_LOGIN_MAX_FAILURES`, `AIC_LOGIN_LOCKOUT_SECONDS`), audited as `login_lockout` / `login_throttled`.
- **Sessions:** 256-bit random tokens stored as HMAC-SHA256 hashes in SQLite, `HttpOnly` + `SameSite=Lax` cookie (`Secure` on HTTPS or when `AIC_COOKIE_SECURE=true`), expiry `AIC_SESSION_HOURS`; also accepts `Authorization: Bearer` for API clients. `GET /api/auth/sessions` lists active sessions and `POST /api/auth/revoke-sessions` revokes all other sessions.
- **Session signing key:** `AIC_SECRET_KEY` (32+ chars) if provided, otherwise a random 256-bit key generated once and stored in gitignored `data/.session_secret` — no static default pepper.
- **CSRF defence:** state-changing browser requests with a session cookie must carry an allowed `Origin` (or `Referer`) matching the request host, `AIC_CORS_ORIGINS`, or `AIC_ALLOWED_ORIGINS`; rejected attempts are audited as `csrf_blocked`. Bearer-authenticated API clients are exempt. CORS is restricted to configured origins and explicit methods/headers.
- **Validation & side-effect guards:** Pydantic models on all write endpoints; `delete_file` resolves symlinks inside `data/exports/`; `external_api` only ever calls the configured `ACTION_WEBHOOK_URL` (no agent-supplied URLs, preventing SSRF); `send_email` rejects header-injection characters.
- **Tamper-evident audit trail:** `audit_logs` entries are HMAC-SHA256 chained to their predecessor using the session secret; `GET /api/analytics/audit/verify` (and the **Analytics → Security** tab) verifies chain integrity and flags any modified or deleted historical row. `activity` feed records logins, lockouts, CSRF blocks, session revocations, task state changes, CEO decisions, settings, announcements, and demo operations.
- **Rate limiting:** sliding-window per client + path (429 on excess).
- **Response headers:** `Content-Security-Policy` (strict, no unsafe-eval), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, HSTS on HTTPS, `Cache-Control: no-store` on `/api/`, and SPA path-traversal containment.

For an exposed deployment, serve behind TLS, set `AIC_SECRET_KEY`, `AIC_COOKIE_SECURE=true`, and `AIC_ALLOWED_ORIGINS=https://your-domain`.

---

## Demo mode (optional)

From the **Dashboard** (or API):

```
POST /api/demo/load     # inserts explicitly tagged [DEMO DATA] sample records
POST /api/demo/purge    # deletes those records
```

Useful for inspecting the charts, finance panel, and approvals history before connecting an AI provider. Demo data is flagged in `/api/health` as `demo_mode: true` and is never confused with real agent output.

---

## Testing & verification

```powershell
.\run-tests.ps1
```

Runs `python -m pytest backend/tests -q` (24 integration tests covering auth/RBAC/audit chain, CSRF, login lockout, session revocation, side-effect SSRF guards, real HTTP provider calls via a local stub server, usage accounting, COO planning/DAG/display/synthesis, approval gate enforcement, emergency pause, demo load/purge, workplace/PA/security desk, and employee/department CRUD) followed by `npm run build` (TypeScript strict check + Vite production bundle).

## Secure deployment (Render)

`render.yaml` provisions the web service with a persistent disk and secure defaults. Secrets are **not** in the blueprint — set them in the Render dashboard:

- `AIC_CEO_PASSWORD` (12+ chars), `AIC_SECRET_KEY` (32+ random chars), `GEMINI_API_KEY` (comma-separated keys), `AIC_ALLOWED_ORIGINS=https://<your-service>.onrender.com`
- `AIC_COOKIE_SECURE=true`, `AIC_DB_PATH=/var/data/company.db`, attach the `aic-data` disk at `/var/data`
- Start command: `uvicorn backend.main:app --host 0.0.0.0 --port $PORT --proxy-headers`
- Render persistent disks require a paid instance (`starter` in `render.yaml`); on the free tier the SQLite DB is ephemeral and will reset on redeploy.
- Never commit `.env`, `data/*.db`, or `data/.session_secret`.

See [`docs/API.md`](docs/API.md) for the complete endpoint reference.
