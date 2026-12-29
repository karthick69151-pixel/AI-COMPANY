"""3D Company Tower backend tests."""


def test_tower_requires_ceo_auth():
    from conftest import ASGIClient
    from backend.main import app
    anon = ASGIClient(app)
    code, _, _ = anon.get("/api/tower3d/overview")
    assert code == 401


def test_tower_overview_structure_and_real_floors(client):
    code, body, _ = client.get("/api/tower3d/overview")
    assert code == 200, body
    assert body["company"]["name"] == "Atlas Global Technologies"
    floors = body["floors"]
    assert len(floors) == 14  # Plaza + Floors 1..12 + Sky Summit
    assert [f["key"] for f in floors] == ["plaza"] + [f"floor-{i}" for i in range(1, 13)] + ["roof"]

    # Floor 1 has rooms from workplace_rooms
    f1 = floors[1]
    assert f1["floor_number"] == 1
    assert f1["rooms"], "Floor 1 should include real workplace rooms"

    # Floor 2 is the Workplace 2 training deck
    f2 = floors[2]
    assert f2["kind"] == "training_deck"
    assert "people" in f2 and "training_sessions" in f2

    # Floor 5 (IT & Development) has a department, real headcount and people
    f5 = floors[5]
    assert f5["kind"] == "department"
    assert f5["department"] and f5["department"]["code"] == "ITD"
    assert f5["stats"]["headcount"] == len(f5["people"])
    assert f5["accent"].startswith("#")

    # Rooftop exists with approval queue and summary stats
    roof = floors[-1]
    assert roof["kind"] == "roof"
    assert "approvals" in body and "activity" in body


def test_tower_floor_directive_creates_real_task_and_validates_assignee(client):
    # Auto-routed directive on Floor 5 (ITD) without specifying a person
    code, task, _ = client.post("/api/tower3d/floors/floor-5/directive", {
        "title": "Tower5 directive: write API health check summary",
        "priority": "high",
    })
    assert code == 201, task
    _, depts, _ = client.get("/api/departments")
    itd_id = next(d["id"] for d in depts if d["code"] == "ITD")
    assert task["department_id"] == itd_id

    # Specific assignee on Floor 5
    code, ov, _ = client.get("/api/tower3d/overview")
    f5 = next(f for f in ov["floors"] if f["key"] == "floor-5")
    emp_id = f5["people"][0]["id"]
    code, task2, _ = client.post("/api/tower3d/floors/floor-5/directive", {
        "title": "Targeted tower job for floor 5 engineer",
        "employee_id": emp_id,
        "priority": "medium",
    })
    assert code == 201, task2
    assert task2["assigned_employee_id"] == emp_id

    # Wrong-floor employee rejected
    code, _, _ = client.post("/api/tower3d/floors/floor-3/directive", {
        "title": "Invalid cross floor assignment",
        "employee_id": emp_id,
    })
    assert code == 400

    # Unknown floor rejected
    code, _, _ = client.post("/api/tower3d/floors/basement-99/directive", {
        "title": "Unknown floor",
    })
    assert code == 404

    # Cross-origin CSRF blocked by security middleware
    code, _, _ = client.request("POST", "/api/tower3d/floors/floor-5/directive",
                                {"title": "Cross origin attack"},
                                headers={"Origin": "https://evil.example"})
    assert code == 403
