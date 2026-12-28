"""Materialize agent-produced deliverables into a safe local project workspace.

Agents can emit blocks:
<<FILE path="relative/path.ext">>
...file contents...
<</FILE>>

Only relative paths are allowed. Files are written under data/projects/<slug>/.
This is local workspace output (not deployment). Sensitive deploy/publish actions
still require CEO approval through the normal approval gate.
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from .. import config, db
from . import blueprints, delivery

FILE_BLOCK = re.compile(
    r"<<FILE\s+path=(?:\"(?P<dq>[^\"]+)\"|'(?P<sq>[^']+)')\s*>{1,2}\r?\n?(?P<content>.*?)<</FILE>>",
    re.DOTALL,
)


def _block_path(match: re.Match[str]) -> str:
    return (match.group("dq") or match.group("sq") or "").strip()

_SAFE_NAME = re.compile(r"[^a-zA-Z0-9._-]+")


def _slugify(value: str, fallback: str) -> str:
    s = _SAFE_NAME.sub("-", (value or "").strip().lower()).strip("-._")
    return (s[:60] or fallback)


def project_slug(task: dict[str, Any]) -> str:
    base = _slugify(task.get("title") or "project", f"task-{task.get('id','x')}")
    return f"task-{task.get('id', 'x')}-{base}"


def project_dir(task: dict[str, Any]) -> Path:
    root = config.PROJECTS_DIR.resolve()
    p = (root / project_slug(task)).resolve()
    if p != root and root not in p.parents:
        raise ValueError("Invalid project directory.")
    p.mkdir(parents=True, exist_ok=True)
    return p


def _safe_target(root: Path, rel: str) -> Path:
    rel = (rel or "").replace("\\", "/").lstrip("/")
    if not rel or rel.endswith("/"):
        raise ValueError("Invalid file path.")
    parts = []
    for part in rel.split("/"):
        if part in ("", "."):
            continue
        if part == ".." or ":" in part or part.startswith(".git"):
            raise ValueError(f"Unsafe path: {rel}")
        parts.append(part)
    if not parts:
        raise ValueError("Invalid file path.")
    target = (root / Path(*parts)).resolve()
    if target != root and root not in target.parents:
        raise ValueError(f"Path escapes project: {rel}")
    return target


def extract_files(text: str) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for m in FILE_BLOCK.finditer(text or ""):
        out.append({"path": _block_path(m), "content": m.group("content") or ""})
    return out


def strip_file_blocks(text: str) -> str:
    """Replace file payloads with compact markers for clean UI/DB/context storage."""
    return FILE_BLOCK.sub(lambda m: f"[Deliverable file saved: {_block_path(m)}]", text or "").strip()


def augment_instructions(title: str, instructions: str | None, description: str | None = None) -> str:
    """Add real-deliverable requirements to build-task instructions."""
    base = (instructions or "").strip()
    if not blueprints.is_build_task({"title": title, "description": description, "instructions": base}):
        return base
    rule = (
        "DELIVERABLE REQUIREMENT: Produce actual runnable source files as "
        "<<FILE path=\"relative/path.ext\">>...full file content...<</FILE>> blocks "
        "(e.g. index.html, styles.css, app.js, README.md). Do not return only a written report or plan. "
        "Do not claim deployment or publishing; those require CEO approval."
    )
    return (base + "\n\n" + rule).strip()


_COMMON_FRONTEND_DEPS = {
    "lucide-react": "^0.468.0",
    "framer-motion": "^11.15.0",
    "react-router-dom": "^6.28.0",
    "recharts": "^2.15.0",
    "axios": "^1.7.9",
}


def _bootstrap_package_json(root: Path, written: list[dict[str, Any]]) -> str:
    import json
    source = "\n".join((root / f["path"]).read_text(encoding="utf-8", errors="ignore") for f in written)
    imported = set(re.findall(r"(?:from|import)\s+['\"]([^'\"]+)['\"]", source))
    deps = {"react": "^18.3.1", "react-dom": "^18.3.1"}
    for pkg, version in _COMMON_FRONTEND_DEPS.items():
        if pkg in imported:
            deps[pkg] = version
    return json.dumps({
        "name": "ai-company-deliverable",
        "private": True,
        "version": "1.0.0",
        "type": "module",
        "scripts": {"dev": "vite", "build": "vite build", "preview": "vite preview"},
        "dependencies": deps,
        "devDependencies": {
            "@types/react": "^18.3.12",
            "@types/react-dom": "^18.3.1",
            "@vitejs/plugin-react": "^4.3.4",
            "autoprefixer": "^10.4.20",
            "postcss": "^8.4.49",
            "tailwindcss": "^3.4.17",
            "typescript": "^5.7.2",
            "vite": "^6.0.5",
        },
    }, indent=2) + "\n"


_BOOTSTRAP_INDEX_HTML = """<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Generated Deliverable</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
"""

_BOOTSTRAP_MAIN_TSX = """import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'

createRoot(document.getElementById('root')!).render(<App />)
"""


def _ensure_runnable(root: Path, written: list[dict[str, Any]]) -> list[str]:
    """Add missing minimal entry files so agent-produced frontend projects can actually run."""
    paths = {f["path"] for f in written}
    has_frontend = any(p.startswith("src/") and p.endswith((".tsx", ".jsx")) for p in paths)
    if not has_frontend:
        return []
    extras: list[tuple[str, str]] = []
    if "package.json" not in paths:
        extras.append(("package.json", _bootstrap_package_json(root, written)))
    if "index.html" not in paths:
        extras.append(("index.html", _BOOTSTRAP_INDEX_HTML))
    if "src/main.tsx" not in paths and "src/main.jsx" not in paths:
        extras.append(("src/main.tsx", _BOOTSTRAP_MAIN_TSX))
    added = []
    for rel, content in extras:
        target = _safe_target(root, rel)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content.replace("\r\n", "\n"), encoding="utf-8", newline="\n")
        written.append({"path": rel, "bytes": len(content.encode("utf-8"))})
        added.append(rel)
    return added


def write_files_for_task(task: dict[str, Any], text: str) -> dict[str, Any]:
    files = extract_files(text)
    source = "agent_files"
    if not files and blueprints.ensure_blueprint(task, text):
        files = [{"path": k, "content": v} for k, v in blueprints.website_files(task, text).items()]
        source = "blueprint"
    if not files:
        return {"written": [], "project": None, "source": None}
    root = project_dir(task)
    written: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in files:
        rel = item["path"]
        try:
            target = _safe_target(root, rel)
        except ValueError:
            continue
        rel_norm = str(target.relative_to(root)).replace("\\", "/")
        if rel_norm in seen:
            continue
        seen.add(rel_norm)
        target.parent.mkdir(parents=True, exist_ok=True)
        data = item["content"]
        target.write_text(data.replace("\r\n", "\n"), encoding="utf-8", newline="\n")
        written.append({"path": rel_norm, "bytes": len(data.encode("utf-8"))})
    bootstrap = _ensure_runnable(root, written)
    governance = delivery.ensure_delivery_pack(root, task, written)
    manifest = {
        "task_id": task.get("id"),
        "title": task.get("title"),
        "project": root.name,
        "source": source,
        "bootstrap_files": bootstrap,
        "governance_files": governance,
        "files": written,
        "updated_at": db.utcnow(),
    }
    (root / ".aic-project.json").write_text(__import__("json").dumps(manifest, indent=2), encoding="utf-8")
    return {"written": written, "project": root.name, "dir": str(root), "source": source}


def list_projects() -> list[dict[str, Any]]:
    root = config.PROJECTS_DIR.resolve()
    root.mkdir(parents=True, exist_ok=True)
    projects = []
    for p in sorted(root.iterdir(), key=lambda x: x.stat().st_mtime, reverse=True):
        if not p.is_dir():
            continue
        manifest = p / ".aic-project.json"
        meta: dict[str, Any] = {}
        if manifest.exists():
            try:
                meta = __import__("json").loads(manifest.read_text(encoding="utf-8"))
            except Exception:
                meta = {}
        files = []
        for f in p.rglob("*"):
            if not f.is_file() or f.name == ".aic-project.json":
                continue
            rel = str(f.relative_to(p)).replace("\\", "/")
            try:
                size = f.stat().st_size
            except OSError:
                size = 0
            files.append({"path": rel, "bytes": size})
        projects.append({
            "name": p.name,
            "path": str(p),
            "task_id": meta.get("task_id"),
            "title": meta.get("title") or p.name,
            "updated_at": meta.get("updated_at"),
            "file_count": len(files),
            "files": sorted(files, key=lambda x: x["path"])[:200],
        })
    return projects


def read_project_file(project: str, rel: str) -> dict[str, Any]:
    root = config.PROJECTS_DIR.resolve()
    pdir = (root / _slugify(project, project)).resolve()
    if not pdir.exists():
        candidate = (root / project).resolve()
        if candidate.exists() and candidate.is_dir() and (candidate == root or root in candidate.parents):
            pdir = candidate
    if not pdir.exists() or not pdir.is_dir() or (pdir != root and root not in pdir.parents):
        raise FileNotFoundError("Project not found.")
    target = _safe_target(pdir, rel)
    if not target.exists() or not target.is_file():
        raise FileNotFoundError("File not found.")
    data = target.read_bytes()
    text = None
    if len(data) <= 300000:
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            text = None
    return {"project": pdir.name, "path": str(target.relative_to(pdir)).replace("\\", "/"), "bytes": len(data), "text": text}
