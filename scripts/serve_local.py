"""Detached local launcher for the Atlas Global Technologies console.

Usage:
  python scripts/serve_local.py            # spawns detached server and exits
  python scripts/serve_local.py --open     # spawns detached server and opens browser
  python scripts/serve_local.py --foreground  # runs uvicorn in this process
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_env() -> None:
    env_file = ROOT / ".env"
    if not env_file.is_file():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        t = line.strip()
        if not t or t.startswith("#") or "=" not in t:
            continue
        k, v = t.split("=", 1)
        k, v = k.strip(), v.strip().strip('"').strip("'")
        if k:
            os.environ[k] = v


def is_up(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=2) as r:
            return r.status == 200
    except Exception:
        return False


def run_foreground(port: int) -> None:
    os.chdir(ROOT)
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    load_env()
    import uvicorn

    uvicorn.run("backend.main:app", host="127.0.0.1", port=port)


def spawn_detached(port: int, open_browser: bool) -> None:
    if is_up(port):
        print(f"[ok] Server is already running at http://localhost:{port}")
        if open_browser:
            webbrowser.open(f"http://localhost:{port}")
        return

    logs_dir = ROOT / "data" / "logs"
    logs_dir.mkdir(parents=True, exist_ok=True)
    log_file = open(logs_dir / "server.log", "ab", buffering=0)  # noqa: SIM115

    flags = 0x00000008 | 0x00000200  # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    try:
        proc = subprocess.Popen(
            [sys.executable, str(Path(__file__).resolve()), "--foreground", "--port", str(port)],
            cwd=str(ROOT), stdout=log_file, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
            creationflags=flags | 0x01000000, close_fds=True,
        )
    except OSError:
        proc = subprocess.Popen(
            [sys.executable, str(Path(__file__).resolve()), "--foreground", "--port", str(port)],
            cwd=str(ROOT), stdout=log_file, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
            creationflags=flags, close_fds=True,
        )

    for _ in range(40):
        if is_up(port):
            break
        time.sleep(0.5)

    if is_up(port):
        url = f"http://localhost:{port}"
        print(f"[ok] Started detached (PID {proc.pid}) at {url}")
        print(f"[info] Logs: data/logs/server.log")
        if open_browser:
            webbrowser.open(url)
    else:
        print("[warn] Server did not become ready in 20s. Check data/logs/server.log.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--foreground", action="store_true")
    parser.add_argument("--open", action="store_true")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    if args.foreground:
        run_foreground(args.port)
    else:
        spawn_detached(args.port, args.open)
