"""Employee lifecycle and department views."""
from __future__ import annotations


def test_hire_edit_pause_activate_remove(client):
    _, depts, _ = client.get("/api/departments")
    res_id = next(d["id"] for d in depts if d["code"] == "RES")
    payload = {
        "name": "Test Analyst", "designation": "Junior Researcher", "department_id": res_id,
        "job_description": "Test role", "system_prompt": "You are a test analyst.",
        "provider_id": "ollama", "model": "qwen2.5:0.5b",
        "skills": ["research"], "tools": ["web_research"],
        "action_permissions": ["read_tasks", "write_reports"],
    }
    code, emp, _ = client.post("/api/employees", payload)
    assert code == 201 and emp["employee_id"].startswith("AIC-")
    assert emp["configured"] is True

    code, updated, _ = client.patch(f"/api/employees/{emp['id']}", {"system_prompt": "Updated instructions"})
    assert code == 200 and updated["system_prompt"] == "Updated instructions"

    code, _, _ = client.post(f"/api/employees/{emp['id']}/pause")
    assert code == 200
    code, emp_detail, _ = client.get(f"/api/employees/{emp['id']}")
    assert code == 200 and emp_detail["status"] == "paused"
    assert "conversations" in emp_detail and "performance_history" in emp_detail

    code, _, _ = client.post(f"/api/employees/{emp['id']}/activate")
    assert code == 200
    code, _, _ = client.delete(f"/api/employees/{emp['id']}")
    assert code == 200
    code, emps, _ = client.get("/api/employees")
    assert all(e["id"] != emp["id"] for e in emps)


def test_coo_protection(client):
    code, emps, _ = client.get("/api/employees")
    coo = next(e for e in emps if e["is_coo"])
    assert client.post(f"/api/employees/{coo['id']}/pause")[0] == 409
    assert client.delete(f"/api/employees/{coo['id']}")[0] == 409


def test_department_detail_and_status(client):
    code, depts, _ = client.get("/api/departments")
    did = depts[0]["id"]
    code, detail, _ = client.get(f"/api/departments/{did}")
    assert code == 200 and "employees" in detail and "activity" in detail and "reports" in detail
    code, updated, _ = client.patch(f"/api/departments/{did}/status", {"status": "paused"})
    assert code == 200 and updated["status"] == "paused"
    client.patch(f"/api/departments/{did}/status", {"status": "active"})
