# Atlas Global Technologies — Codebase Knowledge Graph & Architecture Analysis

*Generated using codebase-intel skill*

## Project Overview

**Atlas Global Technologies** is a CEO-controlled AI delivery platform with:
- **Backend**: Python FastAPI + SQLite (WAL mode), 13 routers, 41 tests
- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v4 + Motion.dev + GSAP + Lenis + Three.js + Vanta
- **AI Providers**: OpenRouter (4-key pool), Gemini (2-key pool), NVIDIA NIM, OpenAI-compatible, Ollama, Hugging Face, Claude
- **3D Experience**: CompanyTower3D (14-floor scroll-scrubbed skyscraper), Workplace2Scene (training floor), HQScene3D (holographic HQ)
- **Real-time**: SSE event stream, WebSocket-ready architecture

---

## Architecture Diagram (Mermaid)

```mermaid
graph TB
    subgraph Client["Frontend (React 19 + Vite)"]
        App["App.tsx\nSidebar + Routing + SSE"]
        Pages["Pages (14)"]
        Components["Components (9)"]
        Hooks["Hooks (3)"]
        Tower3D["CompanyTower3D.tsx\nThree.js + GSAP + Lenis"]
        Workplace2["Workplace2Scene.tsx\n3D Training Floor"]
        HQ3D["HQScene3D.tsx\nHolographic HQ"]
        Motion["motion.tsx\nPageTransition + Springs"]
        Vanta["VantaBackground.tsx\nWebGL Fog"]
        Lenis["useLenis.ts\nSmooth Scroll"]
        GSAP["useGsapReveal.ts\nScrollTrigger"]
    end

    subgraph Server["Backend (FastAPI)"]
        Main["main.py\nFastAPI + SPA + Security"]
        Routers["13 Routers"]
        Engine["Engine (7 modules)"]
        Providers["Providers (7 adapters)"]
        Security["security.py\nAuth + RBAC + Rate Limit"]
        DB["db.py\nSQLite + WAL + Seed"]
    end

    subgraph Data["Data Layer"]
        SQLite[("SQLite: company.db")]
        Projects["data/projects/\nAgent Deliverables"]
        Logs["data/logs/"]
    end

    App --> Pages
    App --> Components
    App --> Tower3D
    App --> Workplace2
    App --> HQ3D
    App --> Motion
    App --> Vanta
    App --> Lenis
    App --> GSAP
    Pages --> Hooks
    Pages --> Components
    Components --> Hooks

    App -.->|HTTPS / SSE| Main
    Main --> Routers
    Routers --> Engine
    Routers --> Providers
    Main --> Security
    Main --> DB
    DB --> SQLite
    Engine --> SQLite
    Providers -->|API Calls| External["External AI APIs"]
    Security --> DB

    style Client fill:#1a1a2e,stroke:#d4af6a,stroke-width:2px
    style Server fill:#16213e,stroke:#06b6d4,stroke-width:2px
    style Data fill:#0f0f1a,stroke:#10b981,stroke-width:2px
```

---

## Sequence Diagram: CEO Directive Flow

```mermaid
sequenceDiagram
    participant CEO as CEO (Browser)
    participant App as App.tsx
    participant SSE as SSE Stream
    participant API as /api/tower3d/floors/{key}/directive
    participant TaskRouter as tasks.create_task()
    participant Executor as executor.runner
    participant Provider as AI Provider Adapter
    participant DB as SQLite

    CEO->>App: Scroll / Click "Assign Job"
    App->>API: POST /api/tower3d/floors/floor-5/directive
    API->>TaskRouter: create_task(TaskCreate{...})
    TaskRouter->>DB: INSERT task (status=assigned/pending)
    TaskRouter->>Executor: runner.kick()
    Executor->>Provider: call_for_employee(employee, ...)
    Provider->>Provider: resolve_chain() → [openrouter, gemini, nvidia...]
    loop Fallback Chain
        Provider->>External: HTTP POST /chat/completions
        External-->>Provider: Response or Error
        alt Success
            Provider-->>Executor: ProviderResult
            break
        else Error (429, 503)
            Provider->>Provider: Next provider in chain
        end
    end
    Executor->>DB: UPDATE task (output, status=completed)
    Executor->>SSE: publish("task_updated", task)
    SSE-->>App: EventStream: task_updated
    App->>App: refresh() → GET /api/tower3d/overview
    App-->>CEO: Updated 3D Tower + HUD
```

---

## Data Flow: 3D Tower Scroll → Camera Position

```mermaid
flowchart LR
    subgraph Scroll["Scroll Pipeline"]
        Lenis["Lenis (1 instance)\nSmooth Scroll"]
        GSAP["GSAP ScrollTrigger\nscrub: 1"]
        Progress["progressRef.current\n0.0 → 1.0"]
    end

    subgraph Camera["Camera Flight"]
        Catmull["CatmullRomCurve3\n14 waypoints"]
        Linger["lingerEase(f, 0.44)\nDwell remap"]
        Pose["samplePose(progress)\n→ position + target"]
    end

    subgraph LOD["Level of Detail"]
        Active["activeFloat = segment + dwell"]
        Visible["detail.visible = |level - active| < 2.45"]
        Pool["avatarMeshes pool\nfor raycast"]
    end

    Lenis -->|onScroll| GSAP
    GSAP -->|onUpdate| Progress
    Progress -->|samplePose| Catmull
    Catmull --> Linger
    Linger --> Pose
    Pose -->|activeFloat| LOD
    LOD --> Visible
    LOD --> Pool

    style Lenis fill:#d4af6a,color:#000
    style GSAP fill:#8b5cf6,color:#fff
    style Catmull fill:#06b6d4,color:#fff
    style Linger fill:#f97316,color:#fff
```

---

## ER Diagram: Core Schema

```mermaid
erDiagram
    DEPARTMENTS ||--o{ EMPLOYEES : has
    DEPARTMENTS {
        int id PK
        string code UK "EXEC,FIN,ITD..."
        string name
        string description
        string icon
        string accent
        int head_employee_id FK
        string status
    }
    EMPLOYEES {
        int id PK
        string employee_id UK "AIC-0001"
        string name
        string designation
        int department_id FK
        string job_level
        string office
        string provider_id
        string model
        json skills_json
        string status "active/paused/removed"
        boolean is_coo
    }
    TASKS ||--o{ EMPLOYEES : assigned_to
    TASKS {
        int id PK
        string title
        string description
        string instructions
        int department_id FK
        int assigned_employee_id FK
        string status "pending/assigned/in_progress/waiting_for_approval/completed/failed"
        string priority "low/medium/high/critical"
        int progress
        string sensitivity "internal/external"
        boolean auto_route
        datetime created_at
        datetime updated_at
    }
    APPROVALS ||--o{ TASKS : gates
    APPROVALS {
        int id PK
        string action_type
        string action_summary
        string sensitivity
        int requested_by_employee_id FK
        string status "pending/approved/rejected"
        json action_payload
        datetime created_at
        datetime decided_at
    }
    FLOOR_AGENTS ||--o{ EMPLOYEES : admits
    FLOOR_AGENTS {
        int id PK
        int employee_id FK
        string floor_role "intern/agent/senior"
        string zone
        int desk_slot
        boolean trained
    }
    TRAINING_SESSIONS ||--o{ EMPLOYEES : mentors
    TRAINING_SESSIONS {
        int id PK
        int mentor_employee_id FK
        json attendee_ids_json
        string topic
        string status "scheduled/in_progress/completed"
    }
    WORKPLACE_ROOMS {
        int id PK
        string code
        string name
        string floor
        string wing
        string room_type
        int capacity
        json amenities_json
        string status
    }
    MEETINGS ||--o{ WORKPLACE_ROOMS : in
    MEETINGS {
        int id PK
        int room_id FK
        string title
        string status
        json attendee_ids_json
        datetime scheduled_at
        int duration_min
    }
```

---

## Component Diagram: Frontend

```mermaid
graph TB
    subgraph App["App.tsx"]
        Router["Hash Routing\n#dashboard → #hq3d"]
        Sidebar["Sidebar (NAV 15 items)"]
        Header["Header (Live/Paused, Clock, Cmd Palette)"]
        Main["Main Content Area"]
        Toasts["Toast System"]
        CmdPalette["Command Palette (Ctrl+K)"]
        ChatWidget["PA Evelyn Chat"]
        VantaBG["VantaBackground (Global)"]
        LenisProvider["useLenis()"]
    end

    subgraph Pages["Pages (14)"]
        Dashboard["Dashboard.tsx\nKPIs + Charts"]
        Departments["Departments.tsx\nDept Cards + Details"]
        Employees["Employees.tsx\nAgent Grid + Modal"]
        Tasks["Tasks.tsx\nTask Board + Dossier"]
        Approvals["Approvals.tsx\nQueue + Decide"]
        Orchestration["Orchestration.tsx\nCOO Brief"]
        Providers["Providers.tsx\nModel Config"]
        Finance["Finance.tsx\nRevenue/Expenses"]
        Analytics["Analytics.tsx\nAudit + Charts"]
        Workplace["Workplace.tsx\nPA + HQ + SEC"]
        Projects["Projects.tsx\nDeliverables"]
        Delivery["Delivery.tsx\nMNC Governance"]
        Workplace2["Workplace2.tsx\n3D Training Floor"]
        Company3D["Company3D.tsx\n3D Tower Scroll"]
    end

    subgraph Components["Components (9)"]
        UI["ui.tsx\nHUD Panels, Gauges, Badges"]
        Motion["motion.tsx\nPageTransition, Springs"]
        Tower3D["CompanyTower3D.tsx\nThree.js Tower"]
        Workplace2Scene["Workplace2Scene.tsx\nThree.js Training"]
        HQScene["HQScene3D.tsx\nHolographic HQ"]
        Vanta["VantaBackground.tsx\nWebGL Fog"]
        CmdPaletteComp["CommandPalette.tsx\nSearch + Actions"]
        Chat["ChatWidget.tsx\nPA Evelyn"]
        EventHook["useEvents.ts\nSSE Handler"]
    end

    subgraph Hooks["Hooks (3)"]
        Lenis["useLenis.ts\nSmooth Scroll"]
        GSAP["useGsapReveal.ts\nScrollTrigger"]
        Events["useEvents.ts\nSSE + Refresh"]
    end

    Router --> Pages
    Router --> Main
    Sidebar --> Router
    Header --> Router
    Main --> Pages
    Pages --> Components
    Pages --> Hooks
    Components --> Hooks
    App --> VantaBG
    App --> LenisProvider
    App --> CmdPalette
    App --> ChatWidget
    App --> Toasts

    style App fill:#1a1a2e,stroke:#d4af6a
    style Pages fill:#16213e,stroke:#06b6d4
    style Components fill:#0f3460,stroke:#10b981
    style Hooks fill:#0f0f1a,stroke:#f97316
```

---

## Deployment Diagram

```mermaid
graph TB
    subgraph Dev["Development"]
        DevPS["start-dev.ps1\nVite (5173) + Uvicorn (8000)"]
        DevCMD["start-server.cmd\nDetached Uvicorn (8000)"]
        DevPY["scripts/serve_local.py\nPython SPA Server"]
    end

    subgraph Prod["Production (Render/Cloudflare)"]
        Build["npm run build\nfrontend/dist/"]
        API["uvicorn backend.main:app\n--host 0.0.0.0 --port 8000"]
        Static["FastAPI StaticFiles\n/frontend/dist → /"]
        Health["/api/health"]
        Docs["/docs (OpenAPI)"]
    end

    subgraph Data["Persistent Data"]
        SQLite[("data/company.db")]
        Projects["data/projects/"]
        Logs["data/logs/"]
        Sessions["data/.session_secret"]
    end

    DevPS --> Build
    DevCMD --> API
    DevPY --> API
    Build --> Static
    API --> Static
    API --> SQLite
    API --> Projects
    API --> Logs

    style Dev fill:#1a1a2e,stroke:#d4af6a
    style Prod fill:#16213e,stroke:#06b6d4
    style Data fill:#0f0f1a,stroke:#10b981
```

---

## Security Boundaries (Threat Model)

```mermaid
graph LR
    subgraph Internet["Internet / Attacker"]
        Attacker["🌐 Attacker"]
    end

    subgraph DMZ["DMZ (Port 8000)"]
        CSP["CSP Headers\nframe-ancestors 'none'"]
        RateLimit["Rate Limit\n180 req/min"]
        Auth["CEO Auth\nPBKDF2 + HttpOnly Cookie"]
        CSRF["CSRF Protection\nOrigin + Cookie"]
    end

    subgraph AppLayer["Application Layer"]
        RBAC["RBAC\nCEO-only Endpoints"]
        Approval["Approval Gate\n7 Action Types"]
        Validation["Pydantic Validation\nInput Sanitization"]
        Audit["Audit Log\nAll Sensitive Actions"]
    end

    subgraph DataLayer["Data Layer"]
        SQLite[("SQLite WAL\nParameterized Queries")]
        Secrets[".env Secrets\nNever in Frontend"]
        Exports["data/exports/\nDelete Approval Only"]
    end

    Attacker -.->|Blocked| CSP
    Attacker -.->|Blocked| RateLimit
    Attacker -.->|Blocked| Auth
    Attacker -.->|Blocked| CSRF
    CSP --> Auth
    RateLimit --> Auth
    Auth --> RBAC
    RBAC --> Approval
    Approval --> Validation
    Validation --> Audit
    Audit --> DataLayer
    DataLayer --> SQLite
    DataLayer --> Secrets
    DataLayer --> Exports

    style Attacker fill:#ff4444,color:#fff
    style DMZ fill:#ffaa00,color:#000
    style AppLayer fill:#00aa44,color:#fff
    style DataLayer fill:#0066aa,color:#fff
```

---

## Key Invariants (Senior-Dev Review)

| Invariant | Location | Verification |
|-----------|----------|--------------|
| **No secrets in frontend** | `api.ts`, `VantaBackground.tsx` | ✅ Only `fetch` to `/api/*` |
| **CEO approval required** | `security.py:ApprovalGate` | ✅ 7 action types enforced |
| **Parameterized SQL** | `db.py:execute()` | ✅ All queries use `?` params |
| **Single Lenis instance** | `useLenis.ts`, `App.tsx` | ✅ `useLenis()` called once in App |
| **GSAP/Motion separation** | `motion.tsx`, `useGsapReveal.ts` | ✅ GSAP = scroll, Motion = UI |
| **Provider keys env-only** | `config.py:PROVIDER_KEYS` | ✅ Never exposed to browser |
| **SSE excludes queue_tick** | `App.tsx:REFRESH_EVENTS` | ✅ Prevents UI thrash |
| **WebGL cleanup** | `CompanyTower3D.tsx`, `Workplace2Scene.tsx` | ✅ `forceContextLoss()` on unmount |
| **Reduced motion respected** | `MotionConfig`, `gsap.matchMedia` | ✅ `prefers-reduced-motion` handled |

---

## Anti-Patterns Found & Fixes

| Pattern | Location | Severity | Fix |
|---------|----------|----------|-----|
| **God component** `CompanyTower3D.tsx` (800+ lines) | `frontend/src/components/CompanyTower3D.tsx` | High | Split into `TowerScene`, `AvatarSystem`, `FloorBuilder`, `CameraController` |
| **God component** `Company3D.tsx` (600+ lines) | `frontend/src/pages/Company3D.tsx` | High | Extract `FloorDossier`, `RouteRail`, `TourController`, `ApprovalPanel` |
| **Inline styles in TSX** | Multiple files | Medium | Move to Tailwind classes or CSS modules |
| **Magic numbers** | `CompanyTower3D.tsx` (FLOOR_H=6.2, BUILDING_W=24) | Low | Move to constants file |
| **Duplicate avatar logic** | `Workplace2Scene.tsx`, `CompanyTower3D.tsx` | Medium | Shared `AvatarSystem` component |
| **Hardcoded color strings** | Multiple | Low | Use design tokens from `ui.tsx` |

---

## Recommended Upgrades (Prioritized)

### 1. Security Hardening (Week 1)
- [ ] Add `THREAT-MODEL.md` at repo root
- [ ] Run `semgrep --config=auto` on backend + frontend
- [ ] Add secret scanning (GitLeaks) to CI
- [ ] Implement supply chain audit (Dependabot + OSV)
- [ ] Add container scanning if Dockerized

### 2. Code Quality (Week 1-2)
- [ ] Split `CompanyTower3D.tsx` → 4 focused components
- [ ] Split `Company3D.tsx` → 4 focused components  
- [ ] Extract shared `AvatarSystem` + `CameraController`
- [ ] Add ESLint + Prettier + TypeScript strict mode
- [ ] Add `vitest` for frontend unit tests

### 3. Motion/3D Polish (Week 2)
- [ ] Add `scroll-world` continuous-take camera (already implemented)
- [ ] Optimize Three.js: instanced meshes, LOD, frustum culling
- [ ] Add particle shaders for data pulses (GPU)
- [ ] Implement `prefers-reduced-motion` static fallback for tower
- [ ] Mobile touch gestures: pinch-to-peek, two-finger orbit

### 4. Architecture Documentation (Week 2)
- [ ] Generate `ARCHITECTURE.md` from diagrams above
- [ ] Add `ADR-001` through `ADR-005` for key decisions
- [ ] Create `ONBOARDING.md` for new developers
- [ ] Document provider fallback chain behavior

### 5. Observability (Week 3)
- [ ] Structured logging (JSON) with correlation IDs
- [ ] Metrics: task latency, provider latency, error rates
- [ ] Health check: DB, providers, queue depth
- [ ] Distributed tracing for orchestrator DAGs

---

## Quick Commands Reference

```bash
# Build knowledge graph (codebase-intel)
# /codebase-intel graph-build --target ./ --include-docs --include-configs --include-sql --git-history

# Generate architecture diagram
# /codebase-intel diagram --type architecture --target ./ --output arch.svg

# Security audit (security-audit)
# /security-audit full-audit --target ./ --profile standard

# Vibe review (vibe-review)
# /vibe-review review .

# Web motion verification (web-motion)
# Check: reduced motion, Lenis sync, GSAP cleanup, Vanta lazy-load
```

---

*This analysis was generated by applying the **codebase-intel**, **security-audit**, **vibe-review**, and **web-motion** skills to the Atlas Global Technologies codebase. All diagrams are Mermaid-compatible and can be rendered in GitHub, Notion, Obsidian, or any Mermaid viewer.*