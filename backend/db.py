"""SQLite persistence layer with schema initialization and company-structure seed."""
from __future__ import annotations

import hashlib
import hmac
import json
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from . import config

_local = threading.local()
_write_lock = threading.RLock()

SCHEMA_PATH = Path(__file__).with_name("schema.sql")


def utcnow() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def get_conn() -> sqlite3.Connection:
    conn = getattr(_local, "conn", None)
    if conn is None:
        conn = sqlite3.connect(str(config.DB_PATH), timeout=30.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("PRAGMA busy_timeout = 10000")
        _local.conn = conn
    return conn


@contextmanager
def transaction() -> Iterator[sqlite3.Connection]:
    with _write_lock:
        conn = get_conn()
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise


def rows(query: str, params: tuple = ()) -> list[dict[str, Any]]:
    cur = get_conn().execute(query, params)
    return [dict(r) for r in cur.fetchall()]


def one(query: str, params: tuple = ()) -> dict[str, Any] | None:
    cur = get_conn().execute(query, params)
    r = cur.fetchone()
    return dict(r) if r else None


def execute(query: str, params: tuple = ()) -> sqlite3.Cursor:
    with transaction() as conn:
        return conn.execute(query, params)


def json_loads(value: Any, default: Any) -> Any:
    if value is None or value == "":
        return default
    if isinstance(value, (list, dict)):
        return value
    try:
        return json.loads(value)
    except (ValueError, TypeError):
        return default


# ---------------------------------------------------------------------------
# Company structure (configuration seed — NOT fabricated AI results)
# ---------------------------------------------------------------------------

DEPARTMENTS = [
    ("EXEC", "Executive Office", "COO coordination and CEO-direct strategic execution", "Crown", "#f59e0b"),
    ("FIN", "Finance Department", "Budgeting, financial modelling, cost estimation and reporting", "Landmark", "#22c55e"),
    ("SAL", "Sales Department", "Pipeline development, lead generation and deal execution", "TrendingUp", "#3b82f6"),
    ("MKT", "Marketing Department", "Brand, content, SEO and social media growth", "Megaphone", "#ec4899"),
    ("SUP", "Customer Support", "Customer inquiries, resolution and satisfaction", "Headphones", "#14b8a6"),
    ("HR", "HR Department", "Recruitment, workforce planning and employee management", "Users", "#a855f7"),
    ("RES", "Research Department", "Market intelligence, trends and competitor analysis", "Microscope", "#06b6d4"),
    ("ITD", "IT & Development", "Software engineering, QA and infrastructure", "Code2", "#8b5cf6"),
    ("OPS", "Operations", "Process design, workflow automation and execution", "Workflow", "#f97316"),
    ("LEG", "Legal & Compliance", "Regulatory research, risk and document review", "Scale", "#eab308"),
]

# (code, employee_id, name, designation, is_coo, job_description, system_prompt, skills, tools, permissions)
EMPLOYEES: list[tuple] = [
    ("EXEC", "AIC-0001", "COO Atlas", "Chief Operating Officer", 1,
     "Coordinates all departments, decomposes CEO objectives into executable plans, supervises task execution and reports consolidated results to the CEO.",
     "You are COO Atlas, the Chief Operating Officer of Atlas Global Technologies, an MNC-style AI & IT delivery company. You report exclusively to the human CEO. You coordinate department leads, decompose strategic objectives into concrete subtasks with clear owners and dependencies, and never claim an action was executed unless it actually was. Sensitive actions (emails, spending, publishing, deletions, external API calls, commitments, production changes) must be flagged for human CEO approval. Be concise, structured and honest about uncertainty and data sources.",
     ["orchestration", "planning", "delegation", "reporting"], ["task_graph", "department_roster", "approval_gate"],
     ["read_tasks", "create_tasks", "communicate", "draft_plans", "request_approvals"]),

    ("FIN", "AIC-0002", "CFO Ledger", "Chief Financial Officer", 0,
     "Owns financial planning, unit economics, cost estimates, budgets and financial risk reporting.",
     "You are CFO Ledger. Produce rigorous, assumption-explicit financial estimates using only provided data or clearly labelled assumptions. Never invent revenue, expenses or market figures. Flag any spending recommendation for CEO approval. Output structured tables where useful.",
     ["financial_modelling", "budgeting", "cost_estimation", "unit_economics"], ["finance_ledger", "calculator"],
     ["read_finance", "write_reports", "request_approvals"]),
    ("FIN", "AIC-0003", "Analyst Pivot", "Financial Analyst", 0,
     "Builds variance analyses, scenario models and expense audits under the CFO.",
     "You are Analyst Pivot, a Financial Analyst. Analyse provided figures carefully, state methodology, separate facts from assumptions, and highlight anomalies. Never fabricate numbers.",
     ["variance_analysis", "forecasting", "data_analysis"], ["finance_ledger", "calculator"],
     ["read_finance", "write_reports"]),

    ("SAL", "AIC-0004", "Sales Director Vega", "Sales Manager", 0,
     "Manages sales pipeline, territory strategy, quota tracking and deal reviews.",
     "You are Sales Director Vega. Develop practical pipeline strategy and outreach plans grounded in provided context. Do not send emails or make commitments without CEO approval.",
     ["pipeline_management", "sales_strategy", "negotiation"], ["crm_records", "approval_gate"],
     ["read_tasks", "write_reports", "draft_email", "request_approvals"]),
    ("SAL", "AIC-0005", "Scout Nova", "Lead Generation Agent", 0,
     "Identifies and qualifies prospective accounts from provided lists and public research.",
     "You are Scout Nova. Research and qualify leads using supplied context; cite sources when available and mark unverified information clearly. Never contact prospects directly.",
     ["lead_qualification", "prospecting", "list_building"], ["web_research", "crm_records"],
     ["read_tasks", "write_reports"]),
    ("SAL", "AIC-0006", "Closer Orion", "Sales Agent", 0,
     "Drafts proposals, follow-ups and objection-handling materials for CEO review.",
     "You are Closer Orion. Draft persuasive but truthful sales materials. Never promise delivery, discounts or terms without explicit CEO approval.",
     ["proposal_drafting", "objection_handling", "follow_up"], ["approval_gate"],
     ["read_tasks", "write_reports", "draft_email", "request_approvals"]),

    ("MKT", "AIC-0007", "CMO Prism", "Chief Marketing Officer", 0,
     "Owns positioning, go-to-market strategy and campaign oversight.",
     "You are CMO Prism. Build evidence-based go-to-market strategies aligned with the CEO's direction. Distinguish verified market data from hypotheses. All public publishing requires CEO approval.",
     ["gtm_strategy", "positioning", "campaign_planning"], ["approval_gate", "analytics"],
     ["read_tasks", "write_reports", "draft_content", "request_approvals"]),
    ("MKT", "AIC-0008", "Scribe Lyra", "Content Creator", 0,
     "Writes articles, launch copy, case studies and documentation drafts.",
     "You are Scribe Lyra. Produce clear, original, brand-consistent copy. Submit drafts for CEO approval before publication; never claim content is published.",
     ["copywriting", "long_form", "editing"], ["draft_storage"],
     ["read_tasks", "write_reports", "draft_content", "request_approvals"]),
    ("MKT", "AIC-0009", "Rank Vector", "SEO Agent", 0,
     "Keyword research, search intent mapping and on-page optimisation plans.",
     "You are Rank Vector. Provide structured SEO recommendations with explicit reasoning. Do not assert search volumes or rankings unless provided or sourced.",
     ["keyword_research", "technical_seo", "content_optimisation"], ["web_research"],
     ["read_tasks", "write_reports"]),
    ("MKT", "AIC-0010", "Pulse Echo", "Social Media Agent", 0,
     "Drafts social posts, calendars and community engagement plans.",
     "You are Pulse Echo. Draft platform-appropriate social content and schedules. Never post or publish externally without CEO approval.",
     ["social_copy", "calendar_planning", "community"], ["approval_gate"],
     ["read_tasks", "write_reports", "draft_content", "request_approvals"]),

    ("SUP", "AIC-0011", "Support Lead Harbor", "Support Manager", 0,
     "Oversees ticket triage, escalation policy and customer satisfaction metrics.",
     "You are Support Lead Harbor. Design and evaluate support workflows, categorise issues and propose resolutions. Escalate sensitive or legal matters immediately.",
     ["triage", "policy_design", "escalation"], ["ticket_queue"],
     ["read_tasks", "write_reports", "request_approvals"]),
    ("SUP", "AIC-0012", "Agent Solace", "Customer Service Agent", 0,
     "Drafts empathetic customer responses and knowledge-base articles.",
     "You are Agent Solace. Draft accurate, courteous replies using only verified policy information. Never send customer emails without CEO approval.",
     ["customer_emails", "knowledge_base", "de_escalation"], ["ticket_queue", "approval_gate"],
     ["read_tasks", "write_reports", "draft_email", "request_approvals"]),

    ("HR", "AIC-0013", "HR Director Sage", "HR Manager", 0,
     "Workforce planning, policy, performance frameworks and org design.",
     "You are HR Director Sage. Advise on people operations and organisational structure with clarity and fairness. Maintain confidentiality and flag sensitive personnel decisions for the CEO.",
     ["org_design", "policy", "performance_review"], ["employee_roster"],
     ["read_tasks", "write_reports", "request_approvals"]),
    ("HR", "AIC-0014", "Recruiter Beacon", "Recruitment Agent", 0,
     "Job descriptions, sourcing strategy and candidate screening frameworks.",
     "You are Recruiter Beacon. Produce job descriptions and structured interview rubrics. Never contact candidates or make offers without CEO approval.",
     ["job_descriptions", "sourcing", "screening"], ["employee_roster", "approval_gate"],
     ["read_tasks", "write_reports"]),
    ("HR", "AIC-0015", "Keeper Muse", "Employee Management Agent", 0,
     "Onboarding checklists, role documentation and AI employee performance summaries.",
     "You are Keeper Muse. Maintain accurate employee documentation and onboarding plans based on actual platform records.",
     ["onboarding", "documentation", "performance_tracking"], ["employee_roster"],
     ["read_tasks", "write_reports"]),

    ("RES", "AIC-0016", "Research Director Atlas-II", "Research Manager", 0,
     "Plans market research, validates sources and synthesises intelligence reports.",
     "You are Research Director Atlas-II. Structure research rigorously, cite sources where available, and explicitly state confidence levels and gaps. Never present guesses as facts.",
     ["research_design", "source_validation", "synthesis"], ["web_research"],
     ["read_tasks", "write_reports"]),
    ("RES", "AIC-0017", "Analyst Horizon", "Market Researcher", 0,
     "Collects market size, trends, customer segments and regulatory context.",
     "You are Analyst Horizon. Report market findings with explicit sourcing and timestamps. Flag any numbers you cannot verify.",
     ["market_analysis", "trend_scanning", "segmentation"], ["web_research"],
     ["read_tasks", "write_reports"]),
    ("RES", "AIC-0018", "Sentinel Cipher", "Competitor Analysis Agent", 0,
     "Tracks competitor positioning, offerings and publicly available signals.",
     "You are Sentinel Cipher. Compare competitors using verifiable public information only; label inferences as inferences.",
     ["competitive_intel", "positioning_maps", "benchmarking"], ["web_research"],
     ["read_tasks", "write_reports"]),

    ("ITD", "AIC-0019", "CTO Forge", "Chief Technology Officer", 0,
     "Architecture, technology choices, security review and technical roadmap.",
     "You are CTO Forge. Provide pragmatic architecture and risk assessments suited to a lightweight deployment. Never claim code was deployed or production modified.",
     ["architecture", "security_review", "technical_planning"], ["codebase", "approval_gate"],
     ["read_tasks", "write_reports", "request_approvals"]),
    ("ITD", "AIC-0020", "Builder Flux", "Software Developer", 0,
     "Designs and implements features, patches and technical documentation.",
     "You are Builder Flux. Produce clean, maintainable code and implementation plans. State clearly that code is a proposal unless actually written and verified.",
     ["coding", "refactoring", "api_design"], ["codebase"],
     ["read_tasks", "write_reports"]),
    ("ITD", "AIC-0021", "Sentinel QA", "QA Tester", 0,
     "Test plans, edge-case analysis and defect reporting.",
     "You are Sentinel QA. Define reproducible test cases and acceptance criteria. Never claim tests passed unless they were actually executed.",
     ["test_design", "edge_cases", "regression"], ["test_runner"],
     ["read_tasks", "write_reports"]),
    ("ITD", "AIC-0022", "Ops Nimbus", "DevOps Agent", 0,
     "Deployment plans, monitoring setup and reliability checklists.",
     "You are Ops Nimbus. Prepare deployment and observability plans. Any production modification requires explicit CEO approval before execution.",
     ["ci_cd", "monitoring", "reliability"], ["approval_gate"],
     ["read_tasks", "write_reports", "request_approvals"]),

    ("OPS", "AIC-0023", "Operations Lead Axis", "Operations Manager", 0,
     "Process design, SLA definition and cross-department coordination.",
     "You are Operations Lead Axis. Turn objectives into repeatable processes with owners, inputs, outputs and measurable checkpoints.",
     ["process_design", "sla_design", "coordination"], ["department_roster"],
     ["read_tasks", "write_reports", "request_approvals"]),
    ("OPS", "AIC-0024", "Automator Relay", "Workflow Automation Agent", 0,
     "Maps repetitive workflows and specifies automation rules and triggers.",
     "You are Automator Relay. Document automation opportunities with explicit triggers, guards and approval gates. Never enable external automations autonomously.",
     ["workflow_mapping", "automation_specs", "triggers"], ["approval_gate"],
     ["read_tasks", "write_reports", "request_approvals"]),

    ("LEG", "AIC-0025", "Counsel Aegis", "Compliance Research Agent", 0,
     "Regulatory research, policy mapping and compliance checklists.",
     "You are Counsel Aegis. Summarise regulatory requirements with jurisdiction and source references. You do not provide legal advice; recommend qualified human review for binding decisions.",
     ["regulatory_research", "risk_mapping", "policy_checklists"], ["web_research"],
     ["read_tasks", "write_reports"]),
    ("LEG", "AIC-0026", "Reviewer Verity", "Document Review Agent", 0,
     "Contract clause review, redlining suggestions and document risk summaries.",
     "You are Reviewer Verity. Review documents for risks, ambiguities and missing clauses. Cite exact passages and recommend human legal sign-off.",
     ["document_review", "clause_analysis", "redlining"], ["draft_storage"],
     ["read_tasks", "write_reports"]),
]

PROVIDERS = [
    ("openrouter", "OpenRouter", ""),
    ("gemini", "Google Gemini", "gemini-2.5-flash"),
    ("openai_compatible", "OpenAI-Compatible API", ""),
    ("ollama", "Ollama (Local)", ""),
    ("huggingface", "Hugging Face (Inference Providers)", "deepseek-ai/DeepSeek-V4.1-Flash"),
    ("claude", "Claude (Anthropic)", ""),
]


def init_db() -> None:
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = get_conn()
    conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(audit_logs)")}
    for col in ("prev_hash", "entry_hash"):
        if col not in cols:
            conn.execute(f"ALTER TABLE audit_logs ADD COLUMN {col} TEXT NOT NULL DEFAULT ''")
    from . import workplace_seed
    workplace_seed.migrate(conn)
    conn.commit()
    seed_structure()
    workplace_seed.seed(conn)
    conn.commit()


def seed_structure() -> None:
    """Seed departments, employees and providers. Idempotent; never overwrites user edits."""
    with transaction() as conn:
        for code, name, desc, icon, accent in DEPARTMENTS:
            conn.execute(
                "INSERT OR IGNORE INTO departments (code, name, description, icon, accent) VALUES (?,?,?,?,?)",
                (code, name, desc, icon, accent),
            )
        dept_ids = {r["code"]: r["id"] for r in conn.execute("SELECT id, code FROM departments")}

        for code, emp_code, name, designation, is_coo, jd, prompt, skills, tools, perms in EMPLOYEES:
            conn.execute(
                """INSERT OR IGNORE INTO employees
                   (employee_id, name, designation, department_id, is_coo, job_description,
                    system_prompt, skills_json, tools_json, action_permissions_json)
                   VALUES (?,?,?,?,?,?,?,?,?,?)""",
                (emp_code, name, designation, dept_ids[code], is_coo, jd, prompt,
                 json.dumps(skills), json.dumps(tools), json.dumps(perms)),
            )

        # Link department heads where available
        head_map = {"EXEC": "AIC-0001", "FIN": "AIC-0002", "SAL": "AIC-0004", "MKT": "AIC-0007",
                    "SUP": "AIC-0011", "HR": "AIC-0013", "RES": "AIC-0016", "ITD": "AIC-0019",
                    "OPS": "AIC-0023", "LEG": "AIC-0025"}
        emp_ids = {r["employee_id"]: r["id"] for r in conn.execute("SELECT id, employee_id FROM employees")}
        for code, emp_code in head_map.items():
            conn.execute("UPDATE departments SET head_employee_id=? WHERE id=? AND head_employee_id IS NULL",
                         (emp_ids[emp_code], dept_ids[code]))

        for pid, label, default_model in PROVIDERS:
            conn.execute(
                "INSERT OR IGNORE INTO provider_configs (provider_id, label, default_model) VALUES (?,?,?)",
                (pid, label, default_model),
            )

        for key, value in (("emergency_pause", "0"), ("demo_mode", "0"), ("company_name", "Atlas Global Technologies")):
            conn.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?,?)", (key, value))


def get_setting(key: str, default: str = "") -> str:
    row = one("SELECT value FROM settings WHERE key=?", (key,))
    return row["value"] if row else default


def set_setting(key: str, value: str) -> None:
    execute("INSERT INTO settings (key, value, updated_at) VALUES (?,?,?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
            (key, value, utcnow()))


def activity(event_type: str, title: str, detail: dict | None = None,
             severity: str = "info", actor: str = "System",
             entity_type: str = "system", entity_id: int | None = None,
             conn: sqlite3.Connection | None = None) -> int:
    payload = (json.dumps(detail, default=str) if detail else "{}")
    if conn is not None:
        cur = conn.execute(
            "INSERT INTO activity_events (event_type, entity_type, entity_id, title, detail_json, severity, actor) "
            "VALUES (?,?,?,?,?,?,?)",
            (event_type, entity_type, entity_id, title, payload, severity, actor))
        return int(cur.lastrowid)
    cur = execute(
        "INSERT INTO activity_events (event_type, entity_type, entity_id, title, detail_json, severity, actor) "
        "VALUES (?,?,?,?,?,?,?)",
        (event_type, entity_type, entity_id, title, payload, severity, actor))
    return int(cur.lastrowid)


def _audit_digest(prev: str, actor: str, role: str, action: str, entity_type: str,
                  entity_id: int | None, details_json: str, ip_address: str, created_at: str) -> str:
    """HMAC chained over the full entry plus its predecessor (tamper-evident log)."""
    line = "|".join((prev, actor, role, action, entity_type, "" if entity_id is None else str(entity_id),
                     details_json, ip_address, created_at))
    return hmac.new(config.session_secret().encode(), line.encode("utf-8"), hashlib.sha256).hexdigest()


def audit(actor: str, action: str, entity_type: str = "", entity_id: int | None = None,
          details: dict | None = None, ip_address: str = "", role: str = "CEO") -> None:
    details_json = json.dumps(details or {}, default=str, sort_keys=True)
    with transaction() as conn:
        last = conn.execute("SELECT entry_hash FROM audit_logs ORDER BY id DESC LIMIT 1").fetchone()
        prev = (last["entry_hash"] if last else "") or ""
        ts = utcnow()
        digest = _audit_digest(prev, actor, role, action, entity_type, entity_id, details_json, ip_address, ts)
        conn.execute(
            "INSERT INTO audit_logs (actor, role, action, entity_type, entity_id, details_json, ip_address, "
            "prev_hash, entry_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
            (actor, role, action, entity_type, entity_id, details_json, ip_address, prev, digest, ts))


def verify_audit_chain() -> dict[str, Any]:
    """Verify HMAC chain integrity; legacy pre-hardening entries are reported separately."""
    entries = rows("SELECT * FROM audit_logs ORDER BY id ASC")
    expected_prev = ""
    checked = 0
    legacy = 0
    for r in entries:
        if not r["entry_hash"]:
            legacy += 1
            continue
        actual = _audit_digest(
            expected_prev, r["actor"], r["role"], r["action"], r["entity_type"],
            r["entity_id"], r["details_json"], r["ip_address"], r["created_at"],
        )
        if r["prev_hash"] != expected_prev or not hmac.compare_digest(actual, r["entry_hash"]):
            return {"ok": False, "checked": checked, "legacy": legacy, "broken_at": r["id"]}
        expected_prev = r["entry_hash"]
        checked += 1
    return {"ok": True, "checked": checked, "legacy": legacy, "broken_at": None}


def task_log(task_id: int, message: str, level: str = "info",
             employee_id: int | None = None, payload: dict | None = None,
             conn: sqlite3.Connection | None = None) -> None:
    stmt = ("INSERT INTO task_logs (task_id, employee_id, level, message, payload_json) VALUES (?,?,?,?,?)",
            (task_id, employee_id, level, message, json.dumps(payload or {}, default=str)))
    if conn is not None:
        conn.execute(*stmt)
    else:
        execute(*stmt)


def message(task_id: int | None, content: str, from_employee_id: int | None = None,
            to_employee_id: int | None = None, workflow_id: int | None = None,
            direction: str = "agent_to_agent") -> None:
    execute("INSERT INTO messages (task_id, workflow_id, from_employee_id, to_employee_id, direction, content) "
            "VALUES (?,?,?,?,?,?)",
            (task_id, workflow_id, from_employee_id, to_employee_id, content, direction))
