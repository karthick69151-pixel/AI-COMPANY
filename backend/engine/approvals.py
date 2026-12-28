"""Mandatory CEO approval gate and side-effect handlers."""
from __future__ import annotations

import json
import re
import smtplib
import urllib.request
from email.message import EmailMessage
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from fastapi import HTTPException

from .. import config, db
from ..security import SENSITIVE_ACTIONS, assert_approval_not_bypassed
from . import events

ACTION_MARKER = re.compile(
    r"<<ACTION_REQUEST\s+type=(?P<type>[a-z_]+)\s*>>(?P<payload>.*?)<</ACTION_REQUEST>>",
    re.DOTALL,
)

ACTION_DESCRIPTIONS = {
    "send_email": "Send an email",
    "spend_money": "Spend money / commit budget",
    "publish_content": "Publish content publicly",
    "delete_file": "Delete an important file",
    "external_api": "Call an external API",
    "business_commitment": "Make a business commitment",
    "modify_production": "Modify production systems",
}


def requires_approval(action_type: str | None, sensitivity: str = "internal",
                      explicit: bool = False) -> bool:
    return bool(explicit or action_type in SENSITIVE_ACTIONS or sensitivity in ("sensitive", "critical"))


def create_approval(task_id: int | None, action_type: str, summary: str,
                    details: dict[str, Any], requested_by: int | None = None,
                    workflow_id: int | None = None, sensitivity: str = "sensitive") -> dict[str, Any]:
    if action_type not in SENSITIVE_ACTIONS:
        raise HTTPException(status_code=400, detail=f"Unknown sensitive action type: {action_type}")
    # Avoid duplicate pending approvals for the same task + action
    existing = db.one("SELECT * FROM approvals WHERE task_id=? AND action_type=? AND status='pending'",
                      (task_id, action_type)) if task_id else None
    if existing:
        return existing
    with db.transaction() as conn:
        cur = conn.execute(
            """INSERT INTO approvals (task_id, workflow_id, requested_by_employee_id, action_type,
               action_summary, action_details_json, sensitivity) VALUES (?,?,?,?,?,?,?)""",
            (task_id, workflow_id, requested_by, action_type, summary[:400],
             json.dumps(details, default=str), sensitivity))
        aid = int(cur.lastrowid)
        conn.execute("UPDATE tasks SET status='waiting_for_approval', updated_at=? "
                     "WHERE id=? AND status IN ('in_progress','assigned','pending')",
                     (db.utcnow(), task_id)) if task_id else None
        db.activity("approval_requested", f"Approval required: {summary[:120]}",
                    {"approval_id": aid, "action_type": action_type, "task_id": task_id},
                    severity="warn", actor="Approval Gate", entity_type="approval", entity_id=aid, conn=conn)
    result = db.one("SELECT * FROM approvals WHERE id=?", (aid,))
    events.publish("approval_requested", result or {})
    return result or {}


def parse_action_requests(text: str, task_id: int | None, employee_id: int | None,
                          workflow_id: int | None = None) -> list[dict[str, Any]]:
    """Detect structured sensitive-action requests in agent output; never execute them here."""
    created = []
    for match in ACTION_MARKER.finditer(text or ""):
        action_type = match.group("type")
        if action_type not in SENSITIVE_ACTIONS:
            continue
        try:
            details = json.loads(match.group("payload"))
        except json.JSONDecodeError:
            details = {"raw": match.group("payload")[:2000]}
        if not isinstance(details, dict):
            details = {"raw": str(details)[:2000]}
        summary = details.get("summary") or f"{ACTION_DESCRIPTIONS[action_type]} requested by AI employee"
        created.append(create_approval(task_id, action_type, summary, details,
                                       employee_id, workflow_id,
                                       sensitivity="critical" if action_type in ("spend_money", "modify_production", "business_commitment") else "sensitive"))
    return created


def _send_email(details: dict[str, Any]) -> str:
    if not config.SMTP_HOST or not config.SMTP_FROM:
        return "APPROVED — no side effect executed: SMTP_HOST/SMTP_FROM are not configured in .env."
    to = str(details.get("to", ""))
    subject = str(details.get("subject", "(no subject)"))
    if any(c in to + subject for c in "\r\n") or "@" not in to:
        return "APPROVED — blocked: invalid recipient or header injection attempt."
    msg = EmailMessage()
    msg["From"] = config.SMTP_FROM
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(str(details.get("body", "")))
    with smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=20) as smtp:
        smtp.starttls()
        if config.SMTP_USER and config.SMTP_PASSWORD:
            smtp.login(config.SMTP_USER, config.SMTP_PASSWORD)
        smtp.send_message(msg)
    return "Email sent via configured SMTP."


def _external_api(details: dict[str, Any]) -> str:
    """Only ever call the explicitly configured webhook (prevents LLM-driven SSRF)."""
    if not config.ACTION_WEBHOOK_URL:
        return "APPROVED — no side effect executed: ACTION_WEBHOOK_URL not configured in .env."
    url = details.get("url") or config.ACTION_WEBHOOK_URL
    if url != config.ACTION_WEBHOOK_URL:
        return "APPROVED — blocked: target URL does not match ACTION_WEBHOOK_URL allowlist."
    parsed = urlparse(url)
    if parsed.scheme not in ("https", "http") or not parsed.hostname:
        return "APPROVED — blocked: invalid webhook URL."
    data = json.dumps({"approval": details}).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=20) as resp:
        return f"Webhook responded HTTP {resp.status}."


def _delete_file(details: dict[str, Any]) -> str:
    name = str(details.get("path", ""))
    if not name or "/" in name or "\\" in name or ".." in name or name.startswith("."):
        return "APPROVED — blocked: deletion is only allowed for a filename inside data/exports/."
    export_root = config.EXPORT_DIR.resolve()
    target: Path = (export_root / name).resolve()
    if target.parent != export_root:
        return "APPROVED — blocked: deletion path escapes data/exports/."
    if not target.is_file():
        return f"APPROVED — file not found: {name}"
    target.unlink()
    return f"Deleted {name} from data/exports/."


def _publish_content(details: dict[str, Any], approval_id: int) -> str:
    content = str(details.get("content", ""))
    if not content:
        return "APPROVED — no content supplied to publish."
    if not config.ACTION_WEBHOOK_URL:
        out = config.EXPORT_DIR / f"approved-content-{approval_id}.md"
        out.write_text(content, encoding="utf-8")
        return f"APPROVED — draft saved to {out.name}; external publishing requires ACTION_WEBHOOK_URL."
    return _external_api({"url": config.ACTION_WEBHOOK_URL, "content": content, "approval_id": approval_id})


def execute_approved_action(approval: dict[str, Any]) -> str:
    """Only callable after CEO approval has been persisted and verified."""
    assert_approval_not_bypassed(approval["action_type"], approved=True,
                                 approval_required=True)
    details = db.json_loads(approval.get("action_details_json"), {})
    atype = approval["action_type"]
    aid = approval["id"]
    try:
        if atype == "send_email":
            result = _send_email(details)
        elif atype == "external_api":
            result = _external_api(details)
        elif atype == "delete_file":
            result = _delete_file(details)
        elif atype == "publish_content":
            result = _publish_content(details, aid)
        elif atype == "spend_money":
            amount = float(details.get("amount") or 0)
            if amount > 0:
                db.execute("INSERT INTO finance_entries (kind, category, description, amount, currency, source, reference) "
                           "VALUES ('expense', ?, ?, ?, ?, 'manual', ?)",
                           (str(details.get("category") or "Approved Spend"),
                            str(details.get("description") or approval["action_summary"])[:300],
                            amount, str(details.get("currency") or "USD"), f"APPROVAL-{aid}"))
                result = f"Approved spend of {amount} recorded in finance ledger."
            else:
                result = "APPROVED — no amount specified; nothing recorded."
        else:
            result = ("APPROVED by CEO — no automated side-effect handler exists for "
                      f"'{atype}'; execute this commitment outside the platform.")
    except Exception as e:  # noqa: BLE001
        result = f"APPROVED, but side-effect execution failed: {e}"
    db.execute("UPDATE approvals SET execution_result=? WHERE id=?", (result, aid))
    return result


def decide(approval_id: int, decision: str, note: str = "", actor: str = "CEO",
           ip_address: str = "") -> dict[str, Any]:
    if decision not in ("approved", "rejected", "modification_requested"):
        raise HTTPException(status_code=400, detail="Invalid decision.")
    row = db.one("SELECT * FROM approvals WHERE id=?", (approval_id,))
    if not row:
        raise HTTPException(status_code=404, detail="Approval not found.")
    if row["status"] != "pending":
        raise HTTPException(status_code=409, detail="Approval already decided.")
    with db.transaction() as conn:
        conn.execute("UPDATE approvals SET status=?, decision_note=?, decided_by=?, decided_at=? WHERE id=?",
                     (decision, note[:1000], actor, db.utcnow(), approval_id))
        if row["task_id"]:
            if decision == "approved":
                conn.execute("UPDATE tasks SET progress=100, status='completed', completed_at=?, updated_at=? WHERE id=?",
                             (db.utcnow(), db.utcnow(), row["task_id"]))
            elif decision == "rejected":
                conn.execute("UPDATE tasks SET status='failed', error_text=?, updated_at=? WHERE id=?",
                             (f"CEO rejected approval: {note or 'no reason given'}", db.utcnow(), row["task_id"]))
            else:
                conn.execute("UPDATE tasks SET status='pending', error_text=?, updated_at=? WHERE id=?",
                             (f"CEO requested modification: {note or 'no details given'}", db.utcnow(), row["task_id"]))
        db.audit(actor, f"approval_{decision}", "approval", approval_id,
                 {"action_type": row["action_type"], "note": note}, ip_address)
        db.activity(f"approval_{decision}",
                    f"CEO {decision.replace('_', ' ')}: {row['action_summary'][:100]}",
                    {"approval_id": approval_id, "task_id": row["task_id"], "note": note},
                    severity="success" if decision == "approved" else "warn",
                    actor=actor, entity_type="approval", entity_id=approval_id, conn=conn)
    updated = db.one("SELECT * FROM approvals WHERE id=?", (approval_id,))
    if decision == "approved":
        exec_result = execute_approved_action(updated)
        db.execute("UPDATE approvals SET execution_result=? WHERE id=?", (exec_result, approval_id))
        updated = db.one("SELECT * FROM approvals WHERE id=?", (approval_id,))
    events.publish("approval_decided", updated)
    if decision == "approved" and row.get("workflow_id"):
        from . import orchestrator
        orchestrator.maybe_auto_synthesize(row["workflow_id"])
    return updated
