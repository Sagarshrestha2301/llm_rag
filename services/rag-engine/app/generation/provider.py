"""LLM provider abstraction.

The answer pipeline knows only `LLMProvider`: messages in, text (and usage) out. Ollama is
the local default; an OpenAI-compatible endpoint is the hosted option. No API key ever
reaches the browser — this module lives in the private Python service.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Protocol

import httpx

from app.config.settings import Settings
from app.generation.think import ThinkFilter


class ProviderError(RuntimeError):
    """The model provider failed or is misconfigured."""


@dataclass
class ChatResult:
    text: str = ""
    model: str = ""
    usage: dict = field(default_factory=dict)
    timings_ms: dict = field(default_factory=dict)


class LLMProvider(Protocol):
    name: str
    model: str

    def chat(self, messages: list[dict], *, temperature: float | None = None) -> ChatResult: ...

    def stream(self, messages: list[dict], on_token: Callable[[str], None],
               *, temperature: float | None = None) -> ChatResult: ...


class OllamaProvider:
    name = "ollama"

    def __init__(self, settings: Settings):
        self.base_url = settings.llm_base_url.rstrip("/")
        self.model = settings.llm_model
        self.num_ctx = settings.llm_num_ctx
        self.seed = settings.llm_seed
        self.timeout = settings.llm_timeout_seconds
        self.temperature = settings.llm_temperature
        self.max_tokens = settings.llm_max_tokens

    def _body(self, messages: list[dict], stream: bool, temperature: float | None) -> dict:
        return {
            "model": self.model,
            "messages": messages,
            "stream": stream,
            "think": False,
            "keep_alive": "30m",
            "options": {
                "temperature": self.temperature if temperature is None else temperature,
                "num_ctx": self.num_ctx,
                "seed": self.seed,
                "num_predict": self.max_tokens,
            },
        }

    @staticmethod
    def _usage(payload: dict) -> dict:
        return {
            "prompt_tokens": payload.get("prompt_eval_count"),
            "completion_tokens": payload.get("eval_count"),
            "total_ms": round((payload.get("total_duration") or 0) / 1e6, 1),
            "ttft_ms": round((payload.get("prompt_eval_duration") or 0) / 1e6, 1),
        }

    def chat(self, messages: list[dict], *, temperature: float | None = None) -> ChatResult:
        timeout = httpx.Timeout(connect=10, read=self.timeout, write=30, pool=10)
        try:
            with httpx.Client(timeout=timeout) as client:
                response = client.post(f"{self.base_url}/api/chat",
                                       json=self._body(messages, False, temperature))
        except httpx.HTTPError as exc:
            raise ProviderError(f"Ollama unreachable: {exc.__class__.__name__}") from exc
        if response.status_code != 200:
            raise ProviderError(f"Ollama {response.status_code}: {response.text[:300]}")
        payload = response.json()
        text = (payload.get("message") or {}).get("content") or ""
        return ChatResult(text=text, model=self.model, usage=self._usage(payload))

    def stream(self, messages: list[dict], on_token: Callable[[str], None],
               *, temperature: float | None = None) -> ChatResult:
        timeout = httpx.Timeout(connect=10, read=self.timeout, write=30, pool=10)
        pieces: list[str] = []
        usage: dict = {}
        cleaner = ThinkFilter()
        try:
            with httpx.Client(timeout=timeout) as client:
                with client.stream("POST", f"{self.base_url}/api/chat",
                                   json=self._body(messages, True, temperature)) as response:
                    if response.status_code != 200:
                        detail = response.read().decode("utf-8", "replace")[:300]
                        raise ProviderError(f"Ollama {response.status_code}: {detail}")
                    for line in response.iter_lines():
                        if not line.strip():
                            continue
                        chunk = json.loads(line)
                        cleaned = cleaner.feed((chunk.get("message") or {}).get("content") or "")
                        if cleaned:
                            pieces.append(cleaned)
                            on_token(cleaned)
                        if chunk.get("done"):
                            tail = cleaner.flush()
                            if tail:
                                pieces.append(tail)
                                on_token(tail)
                            usage = self._usage(chunk)
        except httpx.HTTPError as exc:
            raise ProviderError(f"Ollama stream failed: {exc.__class__.__name__}") from exc
        return ChatResult(text="".join(pieces), model=self.model, usage=usage)


class OpenAICompatibleProvider:
    """Any `/v1/chat/completions` endpoint (hosted or self-hosted)."""

    name = "openai_compatible"

    def __init__(self, settings: Settings):
        if not settings.llm_api_key:
            raise ProviderError("LLM_API_KEY is required for the hosted provider")
        base = settings.llm_base_url.rstrip("/")
        self.base_url = base if base.endswith("/v1") else f"{base}/v1"
        self.api_key = settings.llm_api_key
        self.model = settings.llm_model
        self.timeout = settings.llm_timeout_seconds
        self.temperature = settings.llm_temperature
        self.max_tokens = settings.llm_max_tokens

    def _headers(self) -> dict:
        return {"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"}

    def _body(self, messages: list[dict], stream: bool, temperature: float | None) -> dict:
        return {
            "model": self.model,
            "messages": messages,
            "temperature": self.temperature if temperature is None else temperature,
            "max_tokens": self.max_tokens,
            "stream": stream,
        }

    def chat(self, messages: list[dict], *, temperature: float | None = None) -> ChatResult:
        timeout = httpx.Timeout(connect=10, read=self.timeout, write=30, pool=10)
        try:
            with httpx.Client(timeout=timeout) as client:
                response = client.post(f"{self.base_url}/chat/completions",
                                       headers=self._headers(),
                                       json=self._body(messages, False, temperature))
        except httpx.HTTPError as exc:
            raise ProviderError(f"LLM endpoint unreachable: {exc.__class__.__name__}") from exc
        if response.status_code != 200:
            raise ProviderError(f"LLM {response.status_code}: {response.text[:300]}")
        payload = response.json()
        choices = payload.get("choices") or [{}]
        text = ((choices[0].get("message") or {}).get("content")) or ""
        usage = payload.get("usage") or {}
        return ChatResult(text=text, model=self.model, usage={
            "prompt_tokens": usage.get("prompt_tokens"),
            "completion_tokens": usage.get("completion_tokens"),
        })

    def stream(self, messages: list[dict], on_token: Callable[[str], None],
               *, temperature: float | None = None) -> ChatResult:
        timeout = httpx.Timeout(connect=10, read=self.timeout, write=30, pool=10)
        pieces: list[str] = []
        usage: dict = {}
        try:
            with httpx.Client(timeout=timeout) as client:
                with client.stream("POST", f"{self.base_url}/chat/completions",
                                   headers=self._headers(),
                                   json=self._body(messages, True, temperature)) as response:
                    if response.status_code != 200:
                        detail = response.read().decode("utf-8", "replace")[:300]
                        raise ProviderError(f"LLM {response.status_code}: {detail}")
                    for line in response.iter_lines():
                        if not line.startswith("data:"):
                            continue
                        data = line[5:].strip()
                        if data == "[DONE]":
                            break
                        try:
                            chunk = json.loads(data)
                        except json.JSONDecodeError:
                            continue
                        if chunk.get("usage"):
                            usage = {
                                "prompt_tokens": chunk["usage"].get("prompt_tokens"),
                                "completion_tokens": chunk["usage"].get("completion_tokens"),
                            }
                        for choice in chunk.get("choices") or []:
                            piece = (choice.get("delta") or {}).get("content") or ""
                            if piece:
                                pieces.append(piece)
                                on_token(piece)
        except httpx.HTTPError as exc:
            raise ProviderError(f"LLM stream failed: {exc.__class__.__name__}") from exc
        return ChatResult(text="".join(pieces), model=self.model, usage=usage)


def build_provider(settings: Settings) -> LLMProvider:
    provider = (settings.llm_provider or "ollama").strip().lower()
    if provider == "ollama":
        return OllamaProvider(settings)
    if provider in ("openai_compatible", "openai", "hosted"):
        return OpenAICompatibleProvider(settings)
    raise ProviderError(f"unknown LLM_PROVIDER {settings.llm_provider!r}")
