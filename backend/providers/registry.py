"""Provider registry, model resolution, fallback chain and usage accounting."""
from __future__ import annotations

import asyncio
from typing import Any

from .. import config, db
from .adapters import ADAPTERS
from .base import ChatMessage, ProviderError, ProviderResult


def provider_status() -> list[dict[str, Any]]:
    """Return public provider metadata. NEVER include API keys or secret values."""
    rows = db.rows("SELECT provider_id, label, default_model, enabled, updated_at FROM provider_configs ORDER BY provider_id")
    out = []
    for r in rows:
        adapter = ADAPTERS.get(r["provider_id"])
        configured = bool(adapter and adapter.is_configured())
        out.append({
            **r,
            "configured": configured,
            "enabled": bool(r["enabled"]),
            "env_var": {
                "openrouter": "OPENROUTER_API_KEY",
                "gemini": "GEMINI_API_KEY",
                "openai_compatible": "OPENAI_COMPAT_API_KEY",
                "nvidia": "NVIDIA_API_KEY",
                "ollama": "OLLAMA_BASE_URL",
                "huggingface": "HF_TOKEN",
                "claude": "ANTHROPIC_API_KEY",
            }.get(r["provider_id"], ""),
            "base_url": config.PROVIDER_BASE_URLS.get(r["provider_id"], ""),
            "adapter": r["provider_id"],
        })
    return out


def configured_providers() -> list[str]:
    return [pid for pid, a in ADAPTERS.items() if a.is_configured()]


def set_provider_config(provider_id: str, default_model: str = "", enabled: bool = True) -> dict[str, Any]:
    if provider_id not in ADAPTERS:
        raise ValueError("Unknown provider")
    db.execute("UPDATE provider_configs SET default_model=?, enabled=?, updated_at=? WHERE provider_id=?",
               (default_model.strip(), 1 if enabled else 0, db.utcnow(), provider_id))
    return next(p for p in provider_status() if p["provider_id"] == provider_id)


def resolve_chain(employee: dict[str, Any]) -> list[tuple[str, str]]:
    """Build ordered (provider_id, model) candidates for an employee."""
    chain: list[tuple[str, str]] = []
    pid, model = employee.get("provider_id"), employee.get("model")
    if pid and model and pid in ADAPTERS and ADAPTERS[pid].is_configured():
        chain.append((pid, model))
    else:
        # Unconfigured employee: fail honestly, do not silently impersonate another model
        # unless a global fallback model is explicitly configured.
        pass
    if config.DEFAULT_FALLBACK_MODEL:
        for cand in configured_providers():
            if (cand, config.DEFAULT_FALLBACK_MODEL) not in chain:
                chain.append((cand, config.DEFAULT_FALLBACK_MODEL))
    for r in db.rows("SELECT provider_id, default_model FROM provider_configs WHERE enabled=1 ORDER BY provider_id"):
        cp, cm = r["provider_id"], r["default_model"]
        if cp in ADAPTERS and ADAPTERS[cp].is_configured() and cm and (cp, cm) not in chain:
            chain.append((cp, cm))
    # Cross-model fallback within Gemini to survive per-model 429/503 quota bursts
    if "gemini" in configured_providers():
        for alt in ("gemini-3.1-flash-lite", "gemini-3.5-flash-lite"):
            if ("gemini", alt) not in chain and any(p == "gemini" for p, _ in chain):
                chain.append(("gemini", alt))
    return chain


def record_usage(employee: dict[str, Any] | None, task_id: int | None, result: ProviderResult | None,
                 status: str = "success", error: str = "",
                 provider_id: str | None = None, model: str | None = None) -> None:
    employee = employee or {}
    employee_id = employee.get("id") if isinstance(employee, dict) else employee
    if result is None:
        db.execute("INSERT INTO usage_records (employee_id, task_id, provider_id, model, status, error) "
                   "VALUES (?,?,?,?,?,?)",
                   (employee_id, task_id, provider_id or employee.get("provider_id") or "unknown",
                    model if model is not None else (employee.get("model") or ""), status, error[:600]))
    else:
        db.execute("INSERT INTO usage_records "
                   "(employee_id, task_id, provider_id, model, prompt_tokens, completion_tokens, "
                   "total_tokens, cost_estimate, status, error) VALUES (?,?,?,?,?,?,?,?,?,?)",
                   (employee_id, task_id, result.provider_id, result.model, result.prompt_tokens,
                    result.completion_tokens, result.total_tokens, result.cost_estimate, status, error[:600]))


async def call_for_employee(employee: dict[str, Any], system_prompt: str,
                            messages: list[ChatMessage], task_id: int | None = None,
                            temperature: float | None = None,
                            max_chain: int = 3) -> ProviderResult:
    """Call a real model for an employee with bounded provider/model fallback."""
    chain = resolve_chain(employee)
    if not chain:
        if not employee.get("provider_id") or not employee.get("model"):
            raise ProviderError(
                f"No AI model configured for {employee['name']} ({employee['employee_id']}). "
                "Assign a configured provider + model in Employees or Settings before running AI tasks.")
        raise ProviderError(
            f"Provider '{employee['provider_id']}' for {employee['name']} is not configured. "
            "Add the API key to .env and restart the server.")
    errors = []
    temp = employee.get("temperature", 0.4) if temperature is None else temperature
    for pid, model in chain[:max_chain]:
        adapter = ADAPTERS[pid]
        try:
            # OpenRouter adapter supports department-aware key selection
            if pid == "openrouter" and hasattr(adapter, "complete_for_employee"):
                # Attach department_code for key selection
                dept_code = employee.get("department_code") or employee.get("department_code_cached")
                if not dept_code:
                    # Lookup department code from departments table
                    dept = db.one("SELECT code FROM departments WHERE id=?", (employee.get("department_id"),))
                    if dept:
                        dept_code = dept["code"]
                        employee["department_code_cached"] = dept_code
                result = await asyncio.to_thread(
                    adapter.complete_for_employee, employee, model,
                    system_prompt or employee.get("system_prompt", ""),
                    messages, float(temp), config.TASK_TIMEOUT_SECONDS)
            else:
                result = await asyncio.to_thread(
                    adapter.complete, model, system_prompt or employee.get("system_prompt", ""),
                    messages, float(temp), config.TASK_TIMEOUT_SECONDS)
            result.meta["fallback_used"] = bool(errors)
            record_usage(employee, task_id, result)
            return result
        except ProviderError as e:
            errors.append(f"{pid}/{model}: {e}")
            record_usage(employee, task_id, None, "error", str(e), provider_id=pid, model=model)
            if not e.retryable:
                break
    raise ProviderError(" | ".join(errors), retryable=True)
