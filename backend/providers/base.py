"""Provider-independent AI adapter contract."""
from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


class ProviderError(Exception):
    def __init__(self, message: str, status_code: int = 0, retryable: bool = False):
        super().__init__(message)
        self.status_code = status_code
        self.retryable = retryable


@dataclass
class ProviderResult:
    text: str
    provider_id: str
    model: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    cost_estimate: float = 0.0
    usage_note: str = ""
    meta: dict[str, Any] = field(default_factory=dict)


@dataclass
class ChatMessage:
    role: str  # system | user | assistant
    content: str


class ProviderAdapter(ABC):
    provider_id: str
    label: str

    @abstractmethod
    def is_configured(self) -> bool:
        """True when credentials/endpoint needed for this provider are present."""

    @abstractmethod
    def complete(self, model: str, system_prompt: str, messages: list[ChatMessage],
                 temperature: float = 0.4, timeout: int = 120) -> ProviderResult:
        """Execute a real chat completion and return text + usage when available."""
