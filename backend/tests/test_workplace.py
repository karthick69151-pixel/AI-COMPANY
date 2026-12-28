"""Enterprise workplace: org hierarchy, meeting hall, rooms, access control and security."""
from __future__ import annotations


def test_workplace_overview_and_org_hierarchy(client):
    code, ov, _ = client.get("/api/workplace/overview")
    assert code == 200
    assert ov["employees"]["total"] == 31
    assert ov["departments"] == 11
    assert ov["pa"]["employee_id"] == "AIC-0097"
    assert ov["rooms"]["total"] >= 10
    assert any(m["code"] == "HALL-01" for m in ov["floors"]) is False  # floors are departments
    assert ov["pending_approvals"] == 0

    code, org, _ = client.get("/api/workplace/org")
    assert code == 200 and org["ceo"]["name"] == "CEO"
    top_names = {r["name"] for r in org["ceo"]["direct_reports"]}
    assert "COO Atlas" in top_names and "PA Evelyn" in top_names
    pa = next(r for r in org["employees"] if r["employee_id"] == "AIC-0097")
    assert pa["manager_id"] is None and "Floor 12" in pa["office"] and pa["badge_no"]
    gate = next(r for r in org["employees"] if r["employee_id"] == "AIC-0099")
    chief = next(r for r in org["employees"] if r["employee_id"] == "AIC-0098")
    assert gate["manager_id"] == chief["id"]


def test_rooms_meetings_and_booking_conflicts(client):
    code, rooms, _ = client.get("/api/workplace/rooms")
    assert code == 200 and len(rooms) >= 10
    hall = next(r for r in rooms if r["code"] == "HALL-01")
    assert hall["room_type"] == "meeting_hall" and hall["capacity"] == 60

    # Valid booking
    code, b1, _ = client.post("/api/workplace/bookings", {
        "room_id": hall["id"], "title": "Board Sync", "start_at": "2027-01-10T10:00:00",
        "end_at": "2027-01-10T11:00:00"})
    assert code == 201 and b1["status"] == "confirmed"
    # Overlapping booking rejected
    code, err, _ = client.post("/api/workplace/bookings", {
        "room_id": hall["id"], "title": "Clash", "start_at": "2027-01-10T10:30:00",
        "end_at": "2027-01-10T11:30:00"})
    assert code == 409
    # Back-to-back booking allowed
    code, b2, _ = client.post("/api/workplace/bookings", {
        "room_id": hall["id"], "title": "Next Session", "start_at": "2027-01-10T11:00:00",
        "end_at": "2027-01-10T12:00:00"})
    assert code == 201

    code, m, _ = client.post("/api/workplace/meetings", {
        "title": "Quarterly Planning", "room_id": hall["id"],
        "scheduled_at": "2027-01-11T15:00:00", "duration_min": 60, "agenda": "Priorities"})
    assert code == 201 and m["status"] == "scheduled"
    code, done, _ = client.post(f"/api/workplace/meetings/{m['id']}/complete", {
        "minutes": "Discovered blockers and next steps.",
        "decisions": ["Proceed with phased rollout"],
        "action_items": ["Draft the software deployment plan", "Review privacy policy update"]})
    assert code == 200 and done["status"] == "completed"
    assert len(done["created_task_ids"]) == 2
    code, t1, _ = client.get(f"/api/tasks/{done['created_task_ids'][0]}")
    assert code == 200 and "Draft the software deployment plan" in t1["title"]
    # auto-routed by department keywords (not hardcoded)
    assert t1["assigned_employee_id"] is not None


def test_access_control_incidents_and_announcements(client):
    code, entry, _ = client.post("/api/workplace/access/check-in", {
        "person_type": "visitor", "person_name": "Alex Guest", "host_employee_id": 1,
        "gate": "Main Reception", "purpose": "Partner review"})
    assert code == 201 and entry["status"] == "checked_in"
    code, out, _ = client.post("/api/workplace/access/check-out", {"log_id": entry["id"]})
    assert code == 200 and out["status"] == "checked_out"

    code, inc, _ = client.post("/api/workplace/incidents", {
        "title": "Unattended badge at reception", "severity": "medium"})
    assert code == 201 and inc["status"] == "open"
    code, resolved, _ = client.patch(f"/api/workplace/incidents/{inc['id']}",
                                     {"status": "resolved", "resolution": "Badge secured and owner verified."})
    assert code == 200 and resolved["status"] == "resolved" and resolved["resolution"]

    code, ann, _ = client.post("/api/workplace/announcements", {
        "title": "Town Hall Friday", "body": "All hands at 15:00."})
    assert code == 201 and ann["title"] == "Town Hall Friday"
    code, lst, _ = client.get("/api/workplace/announcements")
    assert code == 200 and len(lst) >= 4
