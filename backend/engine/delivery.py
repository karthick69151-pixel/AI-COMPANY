"""MNC-grade delivery governance model and grounded, honest status reporting.

Defines the Atlas Global Technologies engagement lifecycle (G0-G4), role-based
escalation matrix, mandatory CEO approval boundaries, and client-ready delivery
documents generated from verified database state. No invented metrics, client
logos, dates or test scores.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any

from .. import db

COMPANY_NAME = "Atlas Global Technologies"

STAGES: list[dict[str, str]] = [
    {
        "code": "G0",
        "name": "Engagement & Discovery",
        "owner": "Business Analyst / Account Executive",
        "gate": "Scope, acceptance criteria, assumptions and risk register confirmed; SOW signed before external commitments",
        "artifacts": "DELIVERY-CHARTER.md, PROPOSAL-SOW.md",
    },
    {
        "code": "G1",
        "name": "Architecture & Design",
        "owner": "Solution Architect / CTO (Architecture Lead)",
        "gate": "Stack, data boundaries, security controls and approval checkpoints reviewed",
        "artifacts": "SDLC-STAGE-GATES.md, architecture notes in task plan",
    },
    {
        "code": "G2",
        "name": "Implementation",
        "owner": "Engineering Lead / ITD Build Agents",
        "gate": "Complete runnable source files materialized in data/projects/<project>/",
        "artifacts": "Source files, package.json, README.md",
    },
    {
        "code": "G3",
        "name": "QA & Assurance",
        "owner": "QA Lead (Sentinel QA)",
        "gate": "Automated local checks passed; unverified browser/deployment items explicitly disclosed",
        "artifacts": "qa-report.md",
    },
    {
        "code": "G4",
        "name": "Release & Handover",
        "owner": "Release Manager / CEO",
        "gate": "CEO approval obtained for publish/deploy/domain/external actions; handover pack issued",
        "artifacts": "RELEASE-NOTES.md, SLA-AND-ESCALATION.md, STATUS-REPORT.md",
    },
]

ESCALATION: list[dict[str, str]] = [
    {"level": "L1", "owner": "Customer Support / Ops", "response_target": "Acknowledge within 1 business day",
     "scope": "Usage questions, documentation, minor defects"},
    {"level": "L2", "owner": "IT & Development Lead", "response_target": "Initial triage within 4 business hours",
     "scope": "Functional defects, build/integration issues"},
    {"level": "L3", "owner": "COO Atlas", "response_target": "Same business day",
     "scope": "Cross-department risk, scope or schedule changes"},
    {"level": "L4", "owner": "CEO", "response_target": "Immediate for critical incidents",
     "scope": "Spend, external API/email, publishing, production changes, legal commitments"},
]

PRINCIPLES: list[str] = [
    "Real deliverables over prose reports: build tasks produce runnable files under data/projects/.",
    "Honest verification: automated checks are reported separately from browser/deployment checks that remain pending.",
    "CEO approval gate: send_email, spend_money, publish_content, delete_file, external_api, "
    "business_commitment and modify_production never execute without explicit CEO approval.",
    "Traceability: every task, approval, deliverable and status report is grounded in database records and audit history.",
]

APPROVAL_TYPES = [
    "send_email", "spend_money", "publish_content", "delete_file",
    "external_api", "business_commitment", "modify_production",
]


def company_name() -> str:
    return db.get_setting("company_name", COMPANY_NAME) or COMPANY_NAME


def model() -> dict[str, Any]:
    return {
        "company": company_name(),
        "operating_model": "MNC-style multi-department delivery (Engagement → Architecture → Build → QA → Release)",
        "stages": STAGES,
        "escalation": ESCALATION,
        "principles": PRINCIPLES,
        "approval_types": APPROVAL_TYPES,
        "delivery_root": "data/projects/",
        "note": "Local project files are deliverables, not live deployments. Publishing/deployment requires CEO approval.",
    }


def status_report() -> dict[str, Any]:
    """Grounded CEO/client status report built only from verified DB records."""
    t = db.rows("SELECT status, COUNT(*) AS n FROM tasks GROUP BY status")
    counts = {r["status"]: r["n"] for r in t}
    approvals = db.rows("SELECT status, COUNT(*) AS n FROM approvals GROUP BY status")
    approval_counts = {r["status"]: r["n"] for r in approvals}
    projects = db.rows("SELECT id, title, status, progress, updated_at FROM tasks "
                       "WHERE status IN ('in_progress','waiting_for_approval','assigned','pending') "
                       "ORDER BY id DESC LIMIT 12")
    recent_done = db.rows("SELECT id, title, completed_at FROM tasks WHERE status='completed' "
                          "ORDER BY id DESC LIMIT 12")
    recent_activity = db.rows("SELECT event_type, title, severity, created_at FROM activity_events "
                              "ORDER BY id DESC LIMIT 12")
    employees = db.one("SELECT COUNT(*) AS n FROM employees WHERE status='active'")["n"]
    departments = db.one("SELECT COUNT(*) AS n FROM departments")["n"]
    return {
        "company": company_name(),
        "generated_at": db.utcnow(),
        "organization": {"active_employees": employees, "departments": departments},
        "tasks": counts,
        "approvals": approval_counts,
        "pending_ceo_approvals": approval_counts.get("pending", 0),
        "open_work": [dict(r) for r in projects],
        "recent_completed": [dict(r) for r in recent_done],
        "recent_activity": [dict(r) for r in recent_activity],
        "delivery_root": "data/projects/",
        "disclosure": (
            "Figures above come directly from the company database. No SLA attainment percentages, "
            "client logos, Lighthouse scores or ROI claims are fabricated. Local deliverables are "
            "ready for review; deployment/publishing requires CEO approval."
        ),
    }


def markdown_status_report() -> str:
    r = status_report()
    lines = [
        f"# {r['company']} — Delivery Status Report",
        f"Generated (UTC): {r['generated_at']}",
        "",
        "## Organization (verified records)",
        f"- Active employees: {r['organization']['active_employees']}",
        f"- Departments: {r['organization']['departments']}",
        "",
        "## Task Pipeline",
    ]
    for status, n in sorted(r["tasks"].items()):
        lines.append(f"- {status}: {n}")
    lines += [
        "",
        "## CEO Approval Queue",
        f"- Pending approvals: {r['pending_ceo_approvals']}",
        "",
        "## Open Work (top 12)",
    ]
    for w in r["open_work"]:
        lines.append(f"- #{w['id']} {w['title']} — {w['status']} ({w['progress']}%)")
    if not r["open_work"]:
        lines.append("- None")
    lines += ["", "## Recently Completed (top 12)"]
    for w in r["recent_completed"]:
        lines.append(f"- #{w['id']} {w['title']} — {w['completed_at'] or ''}")
    if not r["recent_completed"]:
        lines.append("- None")
    lines += [
        "",
        "## Governance & Disclosure",
        r["disclosure"],
        "",
        f"Delivery stages: " + " → ".join(f"{s['code']} {s['name']}" for s in STAGES),
        "",
        "Escalation matrix:",
    ]
    for e in ESCALATION:
        lines.append(f"- {e['level']} {e['owner']} — {e['response_target']}: {e['scope']}")
    return "\n".join(lines) + "\n"


def _safe_text(value: Any, limit: int = 800) -> str:
    return " ".join(str(value or "").split())[:limit]


def delivery_pack(task: dict[str, Any], files: list[dict[str, Any]]) -> dict[str, str]:
    """Generate honest, grounded engagement/governance documents for a project."""
    company = company_name()
    title = _safe_text(task.get("title") or "Project", 160)
    brief = _safe_text(task.get("description") or task.get("instructions") or "No brief recorded.", 700)
    paths = sorted(f["path"] for f in files)
    path_list = "\n".join(f"- `{p}`" for p in paths) or "- (no files recorded)"

    stage_flow = " → ".join(f"{s['code']} {s['name']}" for s in STAGES)
    approval_list = ", ".join(f"`{a}`" for a in APPROVAL_TYPES)
    charter = f"""# Delivery Charter — {title}

**Company:** {company}
**Task reference:** #{task.get('id', 'n/a')}
**Brief:** {brief}

## Scope & Governance
- Delivery model: {stage_flow}
- Local workspace output: `data/projects/` (not a live production deployment).
- Sensitive actions ({approval_list}) require explicit CEO approval before execution.
- Assumptions and unverified items are documented in `qa-report.md` and `STATUS-REPORT.md`.

## Project Files (verified on disk at generation time)
{path_list}

## Approval Checkpoints
1. CEO approves scope/budget before any external spend or commitment.
2. QA Lead reviews `qa-report.md` and discloses remaining browser/deployment checks.
3. CEO approves publishing/domain/production changes in the Approval Queue.
"""

    stages_doc = f"""# SDLC Stage Gates — {company}

| Gate | Stage | Accountable Role | Exit Criteria | Evidence |
|---|---|---|---|---|
""" + "\n".join(
        f"| {s['code']} | {s['name']} | {s['owner']} | {s['gate']} | {s['artifacts']} |"
        for s in STAGES
    ) + f"""

## Principles
""" + "\n".join(f"- {p}" for p in PRINCIPLES) + """

No stage is marked complete without its exit evidence. Publishing or production changes require CEO approval.
"""

    release = f"""# Release Notes (Draft) — {title}

**Company:** {company}
**Status:** LOCAL DELIVERABLE — pending CEO approval for publish/deployment.
**Task reference:** #{task.get('id', 'n/a')}

## Included Files
""" + path_list + """

## Verified checks
- Files materialized safely inside the local project directory (path traversal blocked).
- Required bootstrap files completed where applicable for Vite/React projects.
- Detailed automated results: see `qa-report.md`.

## Pending before public release
- CEO approval for publishing, domain/TLS and production changes (if requested).
- Browser/Lighthouse/accessibility audit on the target environment.
- Backend/CRM/webhook integration approval where lead capture or external calls are required.

No deployment, domain registration or external publication has been executed by this platform.
"""

    sla = f"""# SLA & Escalation Matrix — {company}

| Level | Owner | Response Target | Scope |
|---|---|---|---|
""" + "\n".join(
        f"| {e['level']} | {e['owner']} | {e['response_target']} | {e['scope']} |"
        for e in ESCALATION
    ) + """

Response targets are operating guidelines, not verified historical attainment metrics.
Actual task/approval history is available in the CEO console and `STATUS-REPORT.md`.
"""

    qa = f"""# QA Report — {title}

## Automated local checks performed by the delivery engine
- All deliverable file paths validated as relative paths within `data/projects/`; traversal and absolute paths rejected.
- {len(paths)} file(s) written to the project directory and verified as readable.
- Bootstrap entry files added when missing for frontend projects.

## Not yet verified (requires real browser / deployment)
- Runtime rendering across target browsers and devices
- Lighthouse performance/accessibility/SEO scores
- External integrations, SMTP/CRM delivery and production security headers

Status: **Local deliverable ready for review**, not a certified production release.
"""

    return {
        "DELIVERY-CHARTER.md": charter,
        "SDLC-STAGE-GATES.md": stages_doc,
        "RELEASE-NOTES.md": release,
        "SLA-AND-ESCALATION.md": sla,
        "STATUS-REPORT.md": markdown_status_report(),
        "qa-report.md": qa,
    }


def ensure_delivery_pack(root: Path, task: dict[str, Any], written: list[dict[str, Any]]) -> list[str]:
    """Add missing governance docs to a generated project; returns added relative paths."""
    paths = {f["path"] for f in written}
    pack = delivery_pack(task, written)
    added: list[str] = []
    for rel, content in pack.items():
        if rel in paths:
            continue
        target = (root / rel).resolve()
        if target != root.resolve() and root.resolve() not in target.parents:
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content.replace("\r\n", "\n"), encoding="utf-8", newline="\n")
        written.append({"path": rel, "bytes": len(content.encode("utf-8"))})
        added.append(rel)
    return added
