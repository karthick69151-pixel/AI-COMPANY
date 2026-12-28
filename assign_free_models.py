"""Assign free-tier Google Gemini models to all 26 AI employees.

Usage (with the backend running):
    python assign_free_models.py

Requires GEMINI_API_KEY in .env (free at https://aistudio.google.com/apikey).
Free tier is rate-limited (RPM/TPM/RPD per project) — no credit card required.
To switch all agents to Hugging Face (needs HF credits), run: python assign_hf_models.py
"""
from __future__ import annotations

import json
import os
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BASE = os.getenv("AIC_API_URL", "http://127.0.0.1:8000")

# Free Gemini API model IDs (no charge; rate-limited per project).
# Verified working for this key: gemini-3.5-flash-lite, gemini-3.1-flash-lite.
# (gemini-2.5-* is unavailable to new users on this key.)
FREE_MODELS = {
    "strategic": "gemini-3.5-flash-lite",   # COO, department heads, legal, architecture
    "professional": "gemini-3.5-flash-lite",# analysts, developers, writers, QA, reviewers
    "light": "gemini-3.1-flash-lite",       # high-volume / short-output agents
}

MODEL_BY_CODE: dict[str, str] = {
    # Executive / AI COO
    "AIC-0001": "strategic",
    # Finance
    "AIC-0002": "strategic",
    "AIC-0003": "professional",
    # Sales
    "AIC-0004": "professional",
    "AIC-0005": "light",
    "AIC-0006": "professional",
    # Marketing
    "AIC-0007": "strategic",
    "AIC-0008": "professional",
    "AIC-0009": "light",
    "AIC-0010": "light",
    # Customer Support
    "AIC-0011": "professional",
    "AIC-0012": "light",
    # HR
    "AIC-0013": "strategic",
    "AIC-0014": "professional",
    "AIC-0015": "light",
    # Research
    "AIC-0016": "strategic",
    "AIC-0017": "light",
    "AIC-0018": "professional",
    # IT & Development
    "AIC-0019": "strategic",
    "AIC-0020": "professional",
    "AIC-0021": "professional",
    "AIC-0022": "light",
    # Operations
    "AIC-0023": "strategic",
    "AIC-0024": "light",
    # Legal & Compliance
    "AIC-0025": "strategic",
    "AIC-0026": "professional",
    # Executive PA & Security / Facilities
    "AIC-0097": "strategic",
    "AIC-0098": "strategic",
    "AIC-0099": "light",
    "AIC-0100": "professional",
    "AIC-0101": "light",
}


def req(path: str, body: dict | None = None, token: str = "", method: str = "GET") -> any:
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    r = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    with urllib.request.urlopen(r, timeout=20) as resp:
        return json.loads(resp.read().decode())


def env_value(key: str) -> str:
    if os.getenv(key):
        return os.environ[key]
    env_file = ROOT / ".env"
    if env_file.is_file():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            t = line.strip()
            if t and not t.startswith("#") and "=" in t:
                k, v = t.split("=", 1)
                if k.strip() == key:
                    return v.strip().strip('"').strip("'")
    return ""


def main() -> None:
    username = env_value("AIC_CEO_USERNAME") or "ceo"
    password = env_value("AIC_CEO_PASSWORD")
    if not password:
        raise SystemExit("Set AIC_CEO_PASSWORD in .env or environment first.")

    token = req("/api/auth/login", {"username": username, "password": password}, method="POST")["token"]
    req("/api/providers/gemini",
        {"default_model": FREE_MODELS["strategic"], "enabled": True},
        token, method="PATCH")

    emps = req("/api/employees", token=token)
    by_code = {e["employee_id"]: e["id"] for e in emps}
    groups: dict[str, list[int]] = defaultdict(list)
    for code, tier in MODEL_BY_CODE.items():
        if code not in by_code:
            print(f"SKIP {code} (not present)")
            continue
        groups[FREE_MODELS[tier]].append(by_code[code])

    total = 0
    for model, ids in groups.items():
        res = req("/api/providers/assign",
                  {"provider_id": "gemini", "model": model, "employee_ids": ids},
                  token, method="POST")
        total += res["updated"]
        print(f"{res['updated']:>2} agents -> gemini/{model} (free tier)")

    status = req("/api/providers", token=token)
    gemini = next(p for p in status["providers"] if p["provider_id"] == "gemini")
    print(f"\nAssigned {total} agents to free Gemini models.")
    if gemini["configured"]:
        print("GEMINI_API_KEY is set — agents can run now (subject to free-tier rate limits).")
    else:
        print("Set GEMINI_API_KEY in .env and restart with .\\start.ps1 to enable real calls.")


if __name__ == "__main__":
    main()
