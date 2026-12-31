"""Concrete HTTP adapters. Uses Python stdlib urllib so no extra packages are required."""
from __future__ import annotations

import json
import urllib.error
import urllib.request
from typing import Any

from .. import config
from .base import ChatMessage, ProviderAdapter, ProviderError, ProviderResult

# Reference pricing per 1M tokens (USD) — estimates only, labelled as estimates in UI.
PRICE_TABLE: dict[str, tuple[float, float]] = {
    "openai/gpt-4o-mini": (0.15, 0.60),
    "google/gemini-2.5-flash": (0.30, 2.50),
    "google/gemini-2.5-pro": (1.25, 10.00),
    "gemini-2.5-flash": (0.30, 2.50),
    "gemini-2.5-pro": (1.25, 10.00),
    "gpt-4o-mini": (0.15, 0.60),
    "deepseek/deepseek-chat": (0.27, 1.10),
    "meta-llama/llama-3.3-70b-instruct": (0.12, 0.30),
}


def estimate_cost(model: str, prompt_tokens: int, completion_tokens: int) -> tuple[float, str]:
    key = model.strip().lower()
    if key in PRICE_TABLE:
        pin, pout = PRICE_TABLE[key]
        return round((prompt_tokens * pin + completion_tokens * pout) / 1_000_000, 6), "estimated from reference rates"
    return 0.0, "cost unavailable for this model"


def _http_json(url: str, payload: dict[str, Any], headers: dict[str, str],
               timeout: int, method: str = "POST") -> dict[str, Any]:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")[:1200]
        raise ProviderError(f"HTTP {e.code}: {body}", status_code=e.code,
                            retryable=e.code in (408, 429, 500, 502, 503, 504)) from None
    except urllib.error.URLError as e:
        raise ProviderError(f"Connection failed: {e.reason}", retryable=True) from None
    except json.JSONDecodeError as e:
        raise ProviderError(f"Invalid JSON response: {e}", retryable=False) from None
    except TimeoutError:
        raise ProviderError("Provider timed out", retryable=True) from None
    except OSError as e:
        raise ProviderError(f"Network error: {e}", retryable=True) from None


def _chat_messages(system_prompt: str, messages: list[ChatMessage]) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    if system_prompt:
        out.append({"role": "system", "content": system_prompt})
    for m in messages:
        out.append({"role": m.role, "content": m.content})
    return out


def _usage_from_response(data: dict[str, Any], provider_id: str, model: str) -> ProviderResult:
    usage = data.get("usage") or {}
    pt = int(usage.get("prompt_tokens") or usage.get("input_tokens") or 0)
    ct = int(usage.get("completion_tokens") or usage.get("output_tokens") or 0)
    tt = int(usage.get("total_tokens") or (pt + ct))
    cost, note = estimate_cost(model, pt, ct)
    return ProviderResult(text="", provider_id=provider_id, model=model,
                          prompt_tokens=pt, completion_tokens=ct, total_tokens=tt,
                          cost_estimate=cost, usage_note=note)


class OpenAICompatibleAdapter(ProviderAdapter):
    """Base for any OpenAI-compatible endpoint (OpenRouter, NVIDIA, generic)."""

    def __init__(self, provider_id: str, label: str, key_env: str, base_url_env: str,
                 require_key: bool = True):
        self.provider_id = provider_id
        self.label = label
        self._key_env = key_env
        self._base_url_env = base_url_env
        self._require_key = require_key

    @property
    def api_key(self) -> str:
        return config.PROVIDER_KEYS.get(self.provider_id, "")

    @property
    def base_url(self) -> str:
        return config.PROVIDER_BASE_URLS.get(self.provider_id, "").rstrip("/")

    def is_configured(self) -> bool:
        return bool(self.base_url) and (bool(self.api_key) or not self._require_key)

    def complete(self, model: str, system_prompt: str, messages: list[ChatMessage],
                 temperature: float = 0.4, timeout: int = 120) -> ProviderResult:
        return self._complete(model, system_prompt, messages, temperature, timeout, True)

    def _complete(self, model: str, system_prompt: str, messages: list[ChatMessage],
                  temperature: float, timeout: int, send_temperature: bool) -> ProviderResult:
        if not self.is_configured():
            raise ProviderError(f"{self.label} is not configured. Set the API key in .env.")
        if not model:
            raise ProviderError(f"No model selected for {self.label}.")
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        payload: dict[str, Any] = {
            "model": model,
            "messages": _chat_messages(system_prompt, messages),
        }
        if send_temperature:
            payload["temperature"] = temperature
        result = _http_json(f"{self.base_url}/chat/completions", payload, headers, timeout)
        choices = result.get("choices") or []
        if not choices:
            raise ProviderError("Provider returned no choices.")
        text = (choices[0].get("message") or {}).get("content") or ""
        if not isinstance(text, str):
            text = json.dumps(text)
        res = _usage_from_response(result, self.provider_id, model)
        res.text = text.strip()
        return res


class OpenRouterAdapter(OpenAICompatibleAdapter):
    """OpenRouter with 4-key pool for department-level load balancing."""
    provider_id = "openrouter"
    label = "OpenRouter"
    _rr = 0

    def __init__(self) -> None:
        super().__init__("openrouter", "OpenRouter", "OPENROUTER_API_KEY", "OPENROUTER_BASE_URL")

    def _keys(self) -> list[str]:
        keys = getattr(config, "OPENROUTER_API_KEYS", None)
        if keys:
            return [k for k in keys if k]
        single = config.PROVIDER_KEYS.get("openrouter", "")
        return [single] if single else []

    def is_configured(self) -> bool:
        return bool(self._keys()) and bool(self.base_url)

    def _pick_key(self, department_code: str | None = None) -> str:
        """Select a key based on department for consistent load distribution."""
        keys = self._keys()
        if not keys:
            return ""
        # Map departments to specific keys for consistent assignment
        dept_to_key = {
            "ITD": 0,      # Key 1: Code/Dev models
            "EXEC": 1,     # Key 2: Management
            "HR": 1,
            "OPS": 1,
            "FIN": 2,      # Key 3: Business/Finance/Sales
            "SAL": 2,
            "MKT": 2,
            "RES": 3,      # Key 4: Research/Legal/Support/Security
            "LEG": 3,
            "SUP": 3,
            "SEC": 3,
        }
        if department_code and department_code in dept_to_key:
            idx = dept_to_key[department_code]
            if idx < len(keys):
                return keys[idx]
        # Fallback: round-robin
        key = keys[OpenRouterAdapter._rr % len(keys)]
        OpenRouterAdapter._rr = (OpenRouterAdapter._rr + 1) % max(len(keys), 1)
        return key

    def complete(self, model: str, system_prompt: str, messages: list[ChatMessage],
                 temperature: float = 0.4, timeout: int = 120) -> ProviderResult:
        # For backward compat with call_for_employee which doesn't pass department
        return self._complete_with_key(model, system_prompt, messages, temperature, timeout, True, None)

    def complete_for_employee(self, employee: dict[str, Any], model: str, system_prompt: str,
                              messages: list[ChatMessage], temperature: float = 0.4,
                              timeout: int = 120) -> ProviderResult:
        """Complete with department-aware key selection."""
        dept_code = employee.get("department_code")  # Will be set by caller
        return self._complete_with_key(model, system_prompt, messages, temperature, timeout, True, dept_code)

    def _complete_with_key(self, model: str, system_prompt: str, messages: list[ChatMessage],
                           temperature: float, timeout: int, send_temperature: bool,
                           department_code: str | None) -> ProviderResult:
        keys = self._keys()
        if not keys or not self.base_url:
            raise ProviderError("OpenRouter is not configured. Set OPENROUTER_API_KEY in .env.")
        if not model:
            raise ProviderError("No model selected for OpenRouter.")

        key = self._pick_key(department_code)
        if not key:
            raise ProviderError("No valid OpenRouter API key available.")

        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {key}",
        }
        if config.OPENROUTER_SITE_URL:
            headers["HTTP-Referer"] = config.OPENROUTER_SITE_URL
        headers["X-Title"] = config.OPENROUTER_APP_NAME

        payload: dict[str, Any] = {
            "model": model,
            "messages": _chat_messages(system_prompt, messages),
        }
        if send_temperature:
            payload["temperature"] = temperature

        result = _http_json(f"{self.base_url}/chat/completions", payload, headers, timeout)
        choices = result.get("choices") or []
        if not choices:
            raise ProviderError("OpenRouter returned no choices.")
        text = (choices[0].get("message") or {}).get("content") or ""
        if not isinstance(text, str):
            text = json.dumps(text)
        res = _usage_from_response(result, self.provider_id, model)
        res.text = text.strip()
        return res


class HuggingFaceAdapter(OpenAICompatibleAdapter):
    """Hugging Face Inference Providers OpenAI-compatible chat router (HF_TOKEN)."""

    def __init__(self) -> None:
        super().__init__("huggingface", "Hugging Face (Inference Providers)", "HF_TOKEN", "HF_BASE_URL")

    def complete(self, model: str, system_prompt: str, messages: list[ChatMessage],
                 temperature: float = 0.4, timeout: int = 120) -> ProviderResult:
        # Some reasoning models on the HF router reject a temperature parameter.
        return self._complete(model, system_prompt, messages, temperature, timeout, False)


class GeminiAdapter(ProviderAdapter):
    provider_id = "gemini"
    label = "Google Gemini"
    _rr = 0

    def _keys(self) -> list[str]:
        keys = getattr(config, "GEMINI_API_KEYS", None)
        if keys:
            return [k for k in keys if k]
        single = config.PROVIDER_KEYS.get("gemini", "")
        return [single] if single else []

    def is_configured(self) -> bool:
        return bool(self._keys())

    def _pick_key(self) -> str:
        keys = self._keys()
        if not keys:
            return ""
        # simple round-robin to spread load across multiple Gemini keys
        key = keys[GeminiAdapter._rr % len(keys)]
        GeminiAdapter._rr = (GeminiAdapter._rr + 1) % max(len(keys), 1)
        return key

    def complete(self, model: str, system_prompt: str, messages: list[ChatMessage],
                 temperature: float = 0.4, timeout: int = 120) -> ProviderResult:
        keys = self._keys()
        if not keys:
            raise ProviderError("Google Gemini is not configured. Set GEMINI_API_KEY in .env.")
        model = model or "gemini-2.5-flash"
        base = config.PROVIDER_BASE_URLS["gemini"].rstrip("/")
        contents = []
        for m in messages:
            role = "model" if m.role == "assistant" else "user"
            contents.append({"role": role, "parts": [{"text": m.content}]})
        payload: dict[str, Any] = {
            "contents": contents,
            "generationConfig": {"temperature": temperature},
        }
        if system_prompt:
            payload["systemInstruction"] = {"parts": [{"text": system_prompt}]}

        # Try keys in round-robin order; on 429/403 quota issues try next key if available.
        start = GeminiAdapter._rr % len(keys)
        last_err: ProviderError | None = None
        for i in range(len(keys)):
            idx = (start + i) % len(keys)
            key = keys[idx]
            GeminiAdapter._rr = (idx + 1) % len(keys)
            url = f"{base}/models/{model}:generateContent?key={key}"
            try:
                data = _http_json(url, payload, {"Content-Type": "application/json"}, timeout)
            except ProviderError as e:
                last_err = e
                if len(keys) > 1 and e.status_code in (429, 403):
                    continue
                raise
            candidates = data.get("candidates") or []
            if not candidates:
                raise ProviderError(data.get("promptFeedback", {}).get("blockReason") or "Gemini returned no candidates.")
            parts = (candidates[0].get("content") or {}).get("parts") or []
            text = "\n".join(str(p.get("text", "")) for p in parts if p.get("text")).strip()
            usage = data.get("usageMetadata") or {}
            pt = int(usage.get("promptTokenCount") or 0)
            ct = int(usage.get("candidatesTokenCount") or 0)
            tt = int(usage.get("totalTokenCount") or (pt + ct))
            cost, note = estimate_cost(model, pt, ct)
            note = (note + f"; key {idx + 1}/{len(keys)}").strip("; ")
            return ProviderResult(text=text, provider_id="gemini", model=model,
                                  prompt_tokens=pt, completion_tokens=ct, total_tokens=tt,
                                  cost_estimate=cost, usage_note=note)
        if last_err:
            raise last_err
        raise ProviderError("Gemini request failed.")


class ClaudeAdapter(ProviderAdapter):
    """Anthropic Messages API (Claude). Paid API — no free tier is offered by Anthropic."""

    provider_id = "claude"
    label = "Claude (Anthropic)"

    def is_configured(self) -> bool:
        return bool(config.PROVIDER_KEYS.get("claude"))

    def complete(self, model: str, system_prompt: str, messages: list[ChatMessage],
                 temperature: float = 0.4, timeout: int = 120) -> ProviderResult:
        if not self.is_configured():
            raise ProviderError("Claude is not configured. Set ANTHROPIC_API_KEY in .env (paid API).")
        model = model or "claude-sonnet-4-5"
        base = config.PROVIDER_BASE_URLS["claude"].rstrip("/")
        headers = {
            "Content-Type": "application/json",
            "x-api-key": config.PROVIDER_KEYS["claude"],
            "anthropic-version": "2023-06-01",
        }
        payload: dict[str, Any] = {
            "model": model,
            "max_tokens": 2048,
            "temperature": temperature,
            "messages": [{"role": m.role if m.role in ("user", "assistant") else "user",
                          "content": m.content} for m in messages],
        }
        if system_prompt:
            payload["system"] = system_prompt
        data = _http_json(f"{base}/messages", payload, headers, timeout)
        blocks = data.get("content") or []
        text = "\n".join(str(b.get("text", "")) for b in blocks
                         if isinstance(b, dict) and b.get("type") == "text" and b.get("text")).strip()
        if not text:
            raise ProviderError("Claude returned no text content.")
        res = _usage_from_response(data, self.provider_id, model)
        res.text = text
        return res


class OllamaAdapter(ProviderAdapter):
    provider_id = "ollama"
    label = "Ollama (Local)"

    def is_configured(self) -> bool:
        return bool(config.PROVIDER_BASE_URLS.get("ollama"))

    def complete(self, model: str, system_prompt: str, messages: list[ChatMessage],
                 temperature: float = 0.4, timeout: int = 120) -> ProviderResult:
        if not model:
            raise ProviderError("No Ollama model selected (e.g. qwen2.5:0.5b).")
        base = config.PROVIDER_BASE_URLS["ollama"].rstrip("/")
        headers = {"Content-Type": "application/json"}
        if config.PROVIDER_KEYS.get("ollama"):
            headers["Authorization"] = f"Bearer {config.PROVIDER_KEYS['ollama']}"
        payload = {"model": model, "messages": _chat_messages(system_prompt, messages),
                   "stream": False, "options": {"temperature": temperature}}
        data = _http_json(f"{base}/api/chat", payload, headers, timeout)
        text = ((data.get("message") or {}).get("content") or "").strip()
        pt = int(data.get("prompt_eval_count") or 0)
        ct = int(data.get("eval_count") or 0)
        return ProviderResult(text=text, provider_id="ollama", model=model,
                              prompt_tokens=pt, completion_tokens=ct,
                              total_tokens=pt + ct, cost_estimate=0.0,
                              usage_note="local model — no API cost")


ADAPTERS: dict[str, ProviderAdapter] = {
    "openrouter": OpenRouterAdapter(),
    "gemini": GeminiAdapter(),
    "openai_compatible": OpenAICompatibleAdapter(
        "openai_compatible", "OpenAI-Compatible API", "OPENAI_COMPAT_API_KEY", "OPENAI_COMPAT_BASE_URL"),
    "nvidia": OpenAICompatibleAdapter(
        "nvidia", "NVIDIA (NIM)", "NVIDIA_API_KEY", "NVIDIA_BASE_URL"),
    "ollama": OllamaAdapter(),
    "huggingface": HuggingFaceAdapter(),
    "claude": ClaudeAdapter(),
}