"""MNC delivery governance model and grounded status reporting tests."""
from __future__ import annotations

from backend.engine import delivery, deliverables


def test_model_has_stages_escalation_and_approval_gate():
    m = delivery.model()
    assert m["company"] == "Atlas Global Technologies"
    assert [s["code"] for s in m["stages"]] == ["G0", "G1", "G2", "G3", "G4"]
    assert [e["level"] for e in m["escalation"]] == ["L1", "L2", "L3", "L4"]
    assert "send_email" in m["approval_types"] and "modify_production" in m["approval_types"]


def test_status_report_is_grounded_and_discloses_limits():
    r = delivery.status_report()
    assert r["company"] == "Atlas Global Technologies"
    assert r["organization"]["active_employees"] >= 0
    assert isinstance(r["tasks"], dict)
    assert "No SLA attainment" in r["disclosure"] or "no SLA" in r["disclosure"].lower()
    md = delivery.markdown_status_report()
    assert "# Atlas Global Technologies — Delivery Status Report" in md
    assert "CEO approval" in md


def test_governance_pack_added_to_project(monkeypatch, tmp_path):
    monkeypatch.setattr(deliverables.config, "PROJECTS_DIR", tmp_path)
    task = {"id": 1234, "title": "Build Website", "description": "Executive landing page"}
    res = deliverables.write_files_for_task(task, '<<FILE path="index.html">>\n<h1>OK</h1>\n<</FILE>>')
    paths = {f["path"] for f in res["written"]}
    assert {"DELIVERY-CHARTER.md", "SDLC-STAGE-GATES.md", "RELEASE-NOTES.md",
            "SLA-AND-ESCALATION.md", "STATUS-REPORT.md", "qa-report.md"} <= paths
    charter = deliverables.read_project_file(res["project"], "DELIVERY-CHARTER.md")["text"] or ""
    assert "Atlas Global Technologies" in charter
    assert "CEO approval" in charter
