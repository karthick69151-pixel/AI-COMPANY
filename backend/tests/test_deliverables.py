"""MNC-style real deliverable materialization tests."""
from __future__ import annotations

from backend.engine import deliverables


def test_extract_and_write_files(monkeypatch, tmp_path):
    monkeypatch.setattr(deliverables.config, "PROJECTS_DIR", tmp_path)
    text = (
        "Built the site.\n"
        '<<FILE path="index.html">>\n'
        "<!doctype html><title>OK</title>\n"
        "<</FILE>>\n"
        '<<FILE path="src/app.js">>\n'
        "console.log('ok')\n"
        "<</FILE>>\n"
        '<<FILE path="../escape.txt">>\n'
        "must not be written\n"
        "<</FILE>>\n"
    )
    task = {"id": 42, "title": "Build Website"}
    res = deliverables.write_files_for_task(task, text)
    assert res["project"].startswith("task-42-build-website")
    assert [f["path"] for f in res["written"] if f["path"] in ("index.html", "src/app.js")] == ["index.html", "src/app.js"]
    assert not list(tmp_path.glob("escape.txt"))
    assert not list(tmp_path.parent.glob("escape.txt"))

    read = deliverables.read_project_file(res["project"], "index.html")
    assert "<!doctype html>" in (read["text"] or "")
    projects = deliverables.list_projects()
    assert any(p["name"] == res["project"] and p["file_count"] >= 2 for p in projects)
    assert any(p["name"] == res["project"] and "DELIVERY-CHARTER.md" in {f["path"] for f in p["files"]} for p in projects)


def test_read_rejects_traversal(monkeypatch, tmp_path):
    monkeypatch.setattr(deliverables.config, "PROJECTS_DIR", tmp_path)
    try:
        deliverables.read_project_file("demo", "../secret.txt")
    except (FileNotFoundError, ValueError):
        return
    raise AssertionError("Traversal did not fail")


def test_blueprint_fallback_for_website_build(monkeypatch, tmp_path):
    monkeypatch.setattr(deliverables.config, "PROJECTS_DIR", tmp_path)
    task = {"id": 77, "title": "Build Website", "description": "Landing page for executives"}
    res = deliverables.write_files_for_task(task, "Report only, no file blocks.")
    assert res["source"] == "blueprint"
    paths = {f["path"] for f in res["written"]}
    assert {"index.html", "styles.css", "app.js", "manifest.webmanifest", "README.md", "qa-report.md"} <= paths
    read = deliverables.read_project_file(res["project"], "index.html")
    assert "viewport" in (read["text"] or "") and "application/ld+json" in (read["text"] or "")


def test_bootstrap_adds_missing_package_json(monkeypatch, tmp_path):
    monkeypatch.setattr(deliverables.config, "PROJECTS_DIR", tmp_path)
    text = '<<FILE path="src/App.tsx">>import { Menu } from "lucide-react"\nexport default function App() { return <Menu /> }\n<</FILE>>'
    res = deliverables.write_files_for_task({"id": 92, "title": "Build App"}, text)
    paths = {f["path"] for f in res["written"]}
    assert {"package.json", "index.html", "src/main.tsx", "src/App.tsx"} <= paths
    pkg = deliverables.read_project_file(res["project"], "package.json")["text"]
    assert '"vite build"' in pkg and '"lucide-react"' in pkg


def test_same_line_file_blocks_and_indentation(monkeypatch, tmp_path):
    monkeypatch.setattr(deliverables.config, "PROJECTS_DIR", tmp_path)
    text = '<<FILE path="src/app.ts">export const ok = () => {\n  return true;\n};\n<</FILE>>'
    assert len(deliverables.extract_files(text)) == 1
    task = {"id": 91, "title": "Build App"}
    res = deliverables.write_files_for_task(task, text)
    assert [f["path"] for f in res["written"] if f["path"] == "src/app.ts"] == ["src/app.ts"]
    read = deliverables.read_project_file(res["project"], "src/app.ts")
    assert "  return true;" in (read["text"] or "")


def test_augment_instructions_only_for_build_tasks():
    build = deliverables.augment_instructions("Build a website", "Create a landing page")
    assert "<<FILE path=" in build
    non_build = deliverables.augment_instructions("Analyze Q2 budget", "Summarize spend")
    assert "<<FILE" not in non_build


def test_strip_file_blocks_keeps_summary():
    text = 'Done.\n<<FILE path="a.txt">>\nsecret content\n<</FILE>>\nNext steps.'
    stripped = deliverables.strip_file_blocks(text)
    assert "secret content" not in stripped
    assert "[Deliverable file saved: a.txt]" in stripped
    assert "Done." in stripped and "Next steps." in stripped
