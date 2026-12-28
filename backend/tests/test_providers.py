"""Real HTTP adapter + orchestration tests against a local test server."""
from __future__ import annotations

import asyncio
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from backend import config, db
from backend.engine import orchestrator
from backend.providers import registry
from backend.providers.adapters import ADAPTERS
from backend.providers.base import ChatMessage

STATE = {"mode": "chat", "calls": []}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _send(self, obj):
        raw = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(length) or b"{}")
        STATE["calls"].append({"path": self.path, "body": body,
                               "auth": self.headers.get("Authorization"),
                               "x_api_key": self.headers.get("x-api-key")})
        if "/chat/completions" in self.path:
            prompt_text = json.dumps(body.get("messages", []))
            if "CEO INSTRUCTION:" in prompt_text:
                text = json.dumps([
                    {"department_code": "RES", "employee_code": "AIC-0017", "title": "Research EV market",
                     "description": "Collect market signals", "instructions": "Research EV market trends.",
                     "depends_on": [], "sensitivity": "internal", "action_type": None},
                    {"department_code": "FIN", "employee_code": "AIC-0002", "title": "Estimate market costs",
                     "description": "Financial estimate", "instructions": "Estimate entry costs.",
                     "depends_on": [0], "sensitivity": "internal", "action_type": None},
                ])
            elif "DEPARTMENT CONTRIBUTIONS:" in prompt_text:
                text = "EXECUTIVE REPORT: Combined research and finance findings."
            else:
                text = "Mock provider response with 42 verified facts."
            self._send({"choices": [{"message": {"role": "assistant", "content": text}}],
                        "usage": {"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150}})
        elif "generateContent" in self.path:
            self._send({"candidates": [{"content": {"parts": [{"text": "Gemini response"}]}}],
                        "usageMetadata": {"promptTokenCount": 12, "candidatesTokenCount": 8, "totalTokenCount": 20}})
        elif "/messages" in self.path:
            self._send({"content": [{"type": "text", "text": "Claude response"}],
                        "usage": {"input_tokens": 11, "output_tokens": 7}})
        elif "/api/chat" in self.path:
            self._send({"message": {"role": "assistant", "content": "Ollama response"},
                        "prompt_eval_count": 9, "eval_count": 5})
        else:
            self.send_response(404)
            self.end_headers()


@pytest.fixture(scope="module")
def local_provider():
    srv = HTTPServer(("127.0.0.1", 0), Handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{srv.server_port}"
    old_urls = dict(config.PROVIDER_BASE_URLS)
    old_keys = dict(config.PROVIDER_KEYS)
    config.PROVIDER_BASE_URLS["openai_compatible"] = base + "/v1"
    config.PROVIDER_BASE_URLS["openrouter"] = base + "/v1"
    config.PROVIDER_BASE_URLS["gemini"] = base + "/v1beta"
    config.PROVIDER_BASE_URLS["ollama"] = base
    config.PROVIDER_BASE_URLS["huggingface"] = base + "/v1"
    config.PROVIDER_BASE_URLS["claude"] = base + "/v1"
    config.PROVIDER_KEYS["openai_compatible"] = "test-secret-key-123"
    config.PROVIDER_KEYS["gemini"] = "test-gemini-secret"
    config.PROVIDER_KEYS["openrouter"] = "test-or-secret"
    config.PROVIDER_KEYS["huggingface"] = "test-hf-secret"
    config.PROVIDER_KEYS["claude"] = "test-claude-secret"
    STATE["calls"].clear()
    yield base
    config.PROVIDER_BASE_URLS.update(old_urls)
    config.PROVIDER_KEYS.update(old_keys)
    srv.shutdown()


def test_adapters_real_http(local_provider):
    msgs = [ChatMessage("user", "Hello")]
    oai = ADAPTERS["openai_compatible"]
    assert oai.is_configured()
    r = oai.complete("gpt-4o-mini", "System", msgs)
    assert "Mock provider response" in r.text and r.total_tokens == 150 and r.cost_estimate > 0

    gem = ADAPTERS["gemini"]
    r2 = gem.complete("gemini-2.5-flash", "System", msgs)
    assert r2.text == "Gemini response" and r2.total_tokens == 20

    oll = ADAPTERS["ollama"]
    r3 = oll.complete("qwen2.5:0.5b", "System", msgs)
    assert r3.text == "Ollama response" and r3.total_tokens == 14 and r3.cost_estimate == 0

    hf = ADAPTERS["huggingface"]
    assert hf.is_configured()
    before = len(STATE["calls"])
    r4 = hf.complete("deepseek-ai/DeepSeek-V4.1-Flash", "System", msgs)
    assert "Mock provider response" in r4.text and r4.total_tokens == 150
    last_call = STATE["calls"][-1]
    assert last_call["auth"] == "Bearer test-hf-secret"
    assert last_call["body"]["model"] == "deepseek-ai/DeepSeek-V4.1-Flash"
    assert "temperature" not in last_call["body"]  # reasoning models reject it
    assert before < len(STATE["calls"])

    claude = ADAPTERS["claude"]
    assert claude.is_configured()
    before = len(STATE["calls"])
    r5 = claude.complete("claude-sonnet-4-5", "System", msgs)
    assert r5.text == "Claude response" and r5.total_tokens == 18
    last_call = STATE["calls"][-1]
    assert last_call["x_api_key"] == "test-claude-secret"
    assert last_call["body"]["model"] == "claude-sonnet-4-5"
    assert before < len(STATE["calls"])


def test_provider_status_never_exposes_keys(client, local_provider):
    code, data, _ = client.get("/api/providers")
    assert code == 200
    assert data["env_keys_present"]["openai_compatible"] is True
    assert "test-secret-key-123" not in json.dumps(data)
    assert "test-gemini-secret" not in json.dumps(data)
    assert "test-hf-secret" not in json.dumps(data)
    assert "test-claude-secret" not in json.dumps(data)
    code, usage, _ = client.get("/api/providers/usage")
    assert code == 200 and isinstance(usage, list)


def test_orchestration_plan_synthesis_and_task_execution(client, local_provider):
    # Configure COO + Research + CFO with the local OpenAI-compatible endpoint
    code, emps, _ = client.get("/api/employees")
    ids = {e["employee_id"]: e["id"] for e in emps}
    code, res, _ = client.post("/api/providers/assign", {
        "provider_id": "openai_compatible", "model": "gpt-4o-mini",
        "employee_ids": list(ids.values()),
    })
    assert code == 200 and res["updated"] == len(ids)

    code, wf, _ = client.post("/api/workflows", {
        "instruction": "Research the Indian EV market and prepare a business report",
        "title": "India EV Market Report",
    })
    assert code == 201, wf
    assert len(wf["plan"]) == 2
    assert wf["plan"][1]["depends_on"] == [0]
    assert len(wf["tasks"]) == 2

    # Wait for real provider calls to complete the task DAG
    import time
    for _ in range(50):
        _, detail, _ = client.get(f"/api/workflows/{wf['id']}")
        if detail["status"] in ("completed", "failed") and detail.get("final_report"):
            break
        time.sleep(0.1)
    assert detail["status"] == "completed" and detail.get("final_report"), detail
    assert all(t["status"] == "completed" for t in detail["tasks"])
    assert all("Mock provider response" in (t["result_text"] or "") for t in detail["tasks"])
    assert detail["final_report"] and "EXECUTIVE REPORT" in detail["final_report"]
    _, usage, _ = client.get("/api/providers/usage")
    assert len(usage) >= 3
