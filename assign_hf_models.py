"""Assign live Hugging Face Inference Providers chat models to all 26 AI employees.

Usage (with the backend running):
    python assign_hf_models.py

Reads CEO credentials from .env / environment. All model IDs below are from
https://router.huggingface.co/v1/models (verified live). No API keys are printed.
"""
from __future__ import annotations

import json
import os
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BASE = os.getenv("AIC_API_URL", "http://127.0.0.1:8000")

# employee_code -> Hugging Face router model ID (no Qwen / no fake AI)
MODEL_BY_CODE: dict[str, str] = {
    # Executive / AI COO
    "AIC-0001": "deepseek-ai/DeepSeek-V4.1-Flash",
    # Finance
    "AIC-0002": "deepseek-ai/DeepSeek-V4-Flash",
    "AIC-0003": "meta-llama/Llama-3.1-8B-Instruct",
    # Sales
    "AIC-0004": "zai-org/GLM-5.3-Flash",
    "AIC-0005": "meta-llama/Llama-3.2-3B-Instruct",
    "AIC-0006": "google/gemma-3-12b-it",
    # Marketing
    "AIC-0007": "google/gemma-4-31B-it",
    "AIC-0008": "google/gemma-3-12b-it",
    "AIC-0009": "meta-llama/Llama-3.2-3B-Instruct",
    "AIC-0010": "google/gemma-3-4b-it",
    # Customer Support
    "AIC-0011": "google/gemma-3-12b-it",
    "AIC-0012": "meta-llama/Llama-3.1-8B-Instruct",
    # HR
    "AIC-0013": "zai-org/GLM-5.3",
    "AIC-0014": "google/gemma-3-12b-it",
    "AIC-0015": "microsoft/phi-4",
    # Research
    "AIC-0016": "deepseek-ai/DeepSeek-V4.1-Flash",
    "AIC-0017": "google/gemma-4-31B-it",
    "AIC-0018": "deepseek-ai/DeepSeek-V4-Flash",
    # IT & Development
    "AIC-0019": "openai/gpt-oss-20b",
    "AIC-0020": "openai/gpt-oss-20b",
    "AIC-0021": "google/gemma-4-31B-it",
    "AIC-0022": "LiquidAI/LFM3-1.7B",
    # Operations
    "AIC-0023": "zai-org/GLM-5.3",
    "AIC-0024": "meta-llama/Llama-3.1-8B-Instruct",
    # Legal & Compliance
    "AIC-0025": "microsoft/phi-4",
    "AIC-0026": "google/gemma-3-12b-it",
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
    # Set Hugging Face default model
    req("/api/providers/huggingface",
        {"default_model": "deepseek-ai/DeepSeek-V4.1-Flash", "enabled": True},
        token, method="PATCH")

    emps = req("/api/employees", token=token)
    by_code = {e["employee_id"]: e["id"] for e in emps}
    groups: dict[str, list[int]] = defaultdict(list)
    for code, model in MODEL_BY_CODE.items():
        if code not in by_code:
            print(f"SKIP {code} (not present)")
            continue
        groups[model].append(by_code[code])

    total = 0
    for model, ids in groups.items():
        res = req("/api/providers/assign",
                  {"provider_id": "huggingface", "model": model, "employee_ids": ids},
                  token, method="POST")
        total += res["updated"]
        print(f"{res['updated']:>2} agents -> huggingface/{model}")

    status = req("/api/providers", token=token)
    hf = next(p for p in status["providers"] if p["provider_id"] == "huggingface")
    print(f"\nAssigned {total} agents to Hugging Face.")
    print(f"Provider status: {'CONFIGURED' if hf['configured'] else 'NOT CONFIGURED (set HF_TOKEN in .env and restart)'}")
    if not hf["configured"]:
        print("No real model calls will run until HF_TOKEN is set; tasks will fail honestly.")


if __name__ == "__main__":
    main()
