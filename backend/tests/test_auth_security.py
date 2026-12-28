"""Authentication, RBAC, sessions and audit tests."""
from __future__ import annotations


def test_auth_flow(client):
    code, me, _ = client.get("/api/auth/me")
    assert code == 200 and me["role"] == "CEO"

    code, bad, _ = client.post("/api/auth/login", {"username": "ceo", "password": "wrong"})
    assert code == 401
    code, ok, _ = client.post("/api/auth/login", {"username": "ceo", "password": "StrongPass123!"})
    assert code == 200 and ok["token"]

    anon = type(client)(client.app)
    code, _, _ = anon.get("/api/dashboard/overview")
    assert code == 401
    code, _, _ = anon.post("/api/auth/setup", {"username": "other", "password": "AnotherPass123!"})
    assert code == 409

    code, _, _ = client.post("/api/auth/logout")
    assert code == 200
    code, _, _ = client.get("/api/auth/me")
    assert code == 401


def test_company_structure_seeded(client):
    code, depts, _ = client.get("/api/departments")
    assert code == 200 and len(depts) == 11
    codes = {d["code"] for d in depts}
    assert {"FIN", "SAL", "MKT", "SUP", "HR", "RES", "ITD", "OPS", "LEG", "EXEC", "SEC"} <= codes
    code, emps, _ = client.get("/api/employees")
    assert code == 200 and len(emps) == 31
    assert sum(1 for e in emps if e["is_coo"]) == 1
    # No fake model configuration by default
    assert all(not e["configured"] for e in emps)


def test_audit_and_activity(client):
    code, audit, _ = client.get("/api/analytics/audit")
    assert code == 200 and any(a["action"] == "ceo_setup" for a in audit)
    code, act, _ = client.get("/api/analytics/activity")
    assert code == 200 and len(act) >= 1
