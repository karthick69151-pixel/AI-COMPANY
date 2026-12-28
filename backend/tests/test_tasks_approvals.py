"""Tasks, approval enforcement, retries and demo dataset."""
from __future__ import annotations


def test_task_lifecycle_transfer_and_retry(client):
    _, depts, _ = client.get("/api/departments")
    _, emps, _ = client.get("/api/employees")
    fin = next(d for d in depts if d["code"] == "FIN")
    mkt = next(d for d in depts if d["code"] == "MKT")
    cfo = next(e for e in emps if e["employee_id"] == "AIC-0002")

    code, t, _ = client.post("/api/tasks", {
        "title": "Draft cost model", "instructions": "Use only supplied figures.",
        "department_id": fin["id"], "assigned_employee_id": cfo["id"], "priority": "high",
    })
    assert code == 201 and t["status"] == "assigned" and t["approval_required"] == 0

    code, transferred, _ = client.post(f"/api/tasks/{t['id']}/transfer", {"department_id": mkt["id"]})
    assert code == 200 and transferred["department_id"] == mkt["id"]
    assert transferred["assigned_employee_id"] == mkt["head_employee_id"]

    # Unconfigured model -> honest failure, no fabricated result
    import time
    for _ in range(30):
        _, detail, _ = client.get(f"/api/tasks/{t['id']}")
        if detail["status"] == "failed":
            break
        time.sleep(0.1)
    assert detail["status"] == "failed"
    assert "No AI model configured" in (detail["error_text"] or "")
    assert not detail["result_text"]
    assert len(detail["logs"]) >= 2

    code, retried, _ = client.post(f"/api/tasks/{t['id']}/retry")
    # The background worker may claim the re-queued task before the response is read.
    assert code == 200 and retried["status"] in ("pending", "assigned", "in_progress", "failed")


def test_sensitive_action_requires_ceo_approval(client):
    _, depts, _ = client.get("/api/departments")
    _, emps, _ = client.get("/api/employees")
    sal = next(d for d in depts if d["code"] == "SAL")
    sales = next(e for e in emps if e["employee_id"] == "AIC-0004")

    code, t, _ = client.post("/api/tasks", {
        "title": "Email prospect", "instructions": "Send introductory email.",
        "department_id": sal["id"], "assigned_employee_id": sales["id"],
        "action_type": "send_email", "sensitivity": "sensitive",
        "action_payload": {"to": "client@example.com", "subject": "Intro", "body": "Hello"},
    })
    assert code == 201 and t["approval_required"] == 1

    # Approval pending must be visible with full details
    code, approvals, _ = client.get("/api/approvals?status=pending")
    assert code == 200 and len(approvals) >= 1
    a = next(a for a in approvals if a["task_id"] == t["id"])
    assert a["action_type"] == "send_email" and a["details"]["to"] == "client@example.com"

    code, rejected, _ = client.post(f"/api/approvals/{a['id']}/decide",
                                    {"decision": "rejected", "note": "Hold until launch"})
    assert code == 200 and rejected["status"] == "rejected"
    _, task_after, _ = client.get(f"/api/tasks/{t['id']}")
    assert task_after["status"] == "failed" and "Hold until launch" in task_after["error_text"]
    assert "not configured" in rejected["execution_result"] or "APPROVED" not in rejected["execution_result"]

    # Re-deciding is blocked
    assert client.post(f"/api/approvals/{a['id']}/decide", {"decision": "approved"})[0] == 409

    # Modification request returns task to pending
    code, t2, _ = client.post("/api/tasks", {
        "title": "Publish launch post", "department_id": sal["id"],
        "action_type": "publish_content", "sensitivity": "sensitive",
    })
    assert code == 201 and t2["approval_required"] == 1
    code, apprs, _ = client.get("/api/approvals?status=pending")
    a2 = next(a for a in apprs if a["task_id"] == t2["id"])
    code, mod, _ = client.post(f"/api/approvals/{a2['id']}/decide",
                               {"decision": "modification_requested", "note": "Shorten copy"})
    assert code == 200 and mod["status"] == "modification_requested"


def test_approval_gate_cannot_be_bypassed_directly():
    from backend.engine import approvals as eng
    from backend.security import assert_approval_not_bypassed
    from fastapi import HTTPException
    try:
        assert_approval_not_bypassed("spend_money", approved=False, approval_required=False)
        assert False, "Should have raised"
    except HTTPException as e:
        assert e.status_code == 403
    assert eng.requires_approval("delete_file") is True
    assert eng.requires_approval(None, "internal") is False


def test_demo_dataset_and_emergency_pause(client):
    code, res, _ = client.post("/api/demo/load")
    assert code == 200 and res["loaded"] is True
    code, dash, _ = client.get("/api/dashboard/overview")
    assert code == 200 and dash["company"]["demo_mode"] is True
    assert dash["finance"]["demo_entries"] == 4

    code, _, _ = client.post("/api/system/emergency-pause")
    assert code == 200
    code, dash, _ = client.get("/api/dashboard/overview")
    assert dash["company"]["emergency_pause"] is True
    assert client.post("/api/tasks", {"title": "Blocked task", "department_id": 1})[0] == 409

    code, _, _ = client.post("/api/system/resume")
    assert code == 200
    code, res, _ = client.post("/api/demo/purge")
    assert code == 200 and res["demo_mode"] is False
    code, dash, _ = client.get("/api/dashboard/overview")
    assert dash["finance"]["demo_entries"] == 0


def test_finance_manual_entries_and_announcements(client):
    code, e, _ = client.post("/api/finance", {"kind": "revenue", "amount": 1000, "category": "Services"})
    assert code == 201 and e["source"] == "manual"
    code, fin, _ = client.get("/api/finance")
    assert fin["totals"]["revenue"] == 1000
    assert client.delete(f"/api/finance/{e['id']}")[0] == 200

    code, a, _ = client.post("/api/announcements", {"title": "Q1 Direction", "body": "Focus on research.", "pinned": True})
    assert code == 201 and a["pinned"] == 1
    code, anns, _ = client.get("/api/announcements")
    assert any(x["id"] == a["id"] for x in anns)
    assert client.delete(f"/api/announcements/{a['id']}")[0] == 200
