"""Workplace 2 (3D training floor) backend tests."""


def test_start_and_floor_state(client):
    st = client.get("/api/workplace2/state")
    assert st[0] == 200
    assert st[1]["running"] is False
    assert len(st[1]["zones"]) == 4
    assert st[1]["seniors"]

    code, body, _ = client.post("/api/workplace2/start", {"running": True})
    assert code == 200 and body["running"] is True
    assert client.get("/api/workplace2/state")[1]["running"] is True


def test_onboard_assign_train_and_complete_flow(client):
    code, onb, _ = client.post("/api/workplace2/onboard", {
        "name": "Intern Aria", "designation": "Junior Frontend Intern", "role": "intern",
    })
    assert code == 201, onb
    emp_id = onb["employee_id"]
    assert onb["role"] == "intern"
    assert onb["zone"] == "training"

    # No sensitive permissions granted on newly hired interns
    _, emp_detail, _ = client.get(f"/api/employees/{emp_id}")
    assert emp_detail["action_permissions"] == []

    # Admitting the same employee twice is rejected
    code, _, _ = client.post("/api/workplace2/onboard", {"employee_id": emp_id, "role": "intern"})
    assert code == 409

    # Assign a real job to the intern
    code, job, _ = client.post("/api/workplace2/assign", {
        "employee_id": emp_id, "title": "Build intern profile card", "priority": "high",
    })
    assert code == 201 and job["status"] in ("assigned", "pending")
    assert job["assigned_employee_id"] == emp_id

    # Non-floor employee cannot receive floor job assignment
    code, _, _ = client.post("/api/workplace2/assign", {
        "employee_id": 999999, "title": "Invalid assignment",
    })
    assert code == 404

    # Non-senior mentor rejected
    code, _, _ = client.post("/api/workplace2/training", {
        "mentor_employee_id": emp_id, "attendee_ids": [emp_id], "topic": "Self training",
    })
    assert code == 400

    # Senior starts a real training session
    senior_id = client.get("/api/workplace2/state")[1]["seniors"][0]["id"]
    code, session, _ = client.post("/api/workplace2/training", {
        "mentor_employee_id": senior_id, "attendee_ids": [emp_id],
        "topic": "UI Component Standards", "agenda": "Accessibility and code review",
    })
    assert code == 201 and session["status"] == "in_progress"
    assert session["meeting_id"]

    code, done, _ = client.post(f"/api/workplace2/training/{session['id']}/complete", {})
    assert code == 200 and done["status"] == "completed"

    st = client.get("/api/workplace2/state")[1]
    floor_entry = next(f for f in st["roster"] if f["employee_id"] == emp_id)
    assert floor_entry["trained"] == 1
    assert floor_entry["zone"] == "intern_desk"
    assert st["jobs"][0]["title"] == "Build intern profile card"


def test_admit_existing_employee_without_hiring_duplicate(client):
    existing = client.get("/api/workplace2/state")[1]["available_employees"][0]
    code, body, _ = client.post("/api/workplace2/onboard", {
        "employee_id": existing["id"], "role": "agent",
    })
    assert code == 201
    assert body["hired"] is False and body["employee_id"] == existing["id"]
    assert body["zone"] == "workstation"


def test_workplace2_requires_ceo_auth():
    from conftest import ASGIClient
    from backend.main import app
    unauth = ASGIClient(app)
    assert unauth.get("/api/workplace2/state")[0] == 401
    assert unauth.post("/api/workplace2/start", {"running": True})[0] == 401
