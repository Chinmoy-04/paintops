"""Chat-model factory for the specialist agents.

DEMO_MODE=true returns ScriptedChatModel: a real LangChain chat model that plays
back a fixed list of tool calls, one per turn, then says it is done. The agent loop,
tool execution, retries and streaming all run exactly as they would with a real
model; only the model's choices are pre-written. That keeps tests and the default
demo free of GPUs and API keys.

DEMO_MODE=false returns ChatOpenAI pointed at LLM_BASE_URL: any OpenAI-compatible
server (vLLM from `docker compose --profile gpu up`, or Ollama's /v1 as a fallback).

Phase 12: which model a run uses can change without a restart. vLLM serves the base
model and the fine-tuned LoRA adapter side by side, each under its own model name, so
switching is only a different `model` in the request:
- `set_default_model` (the UI's model switch) picks the model for new runs (Phase 13:
  stored in the database, shared by every pod);
- `use_model` pins one run to a model (the run manager wraps each run in it, so an A/B
  fork runs on its own model while other runs keep theirs).
"""

from __future__ import annotations

from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any

from langchain_core.callbacks import CallbackManagerForLLMRun
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, ToolMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langchain_openai import ChatOpenAI
from pydantic import Field

from app.config import get_settings

DEMO_PROVIDER = "demo_scripted"
# Seconds before a model call is abandoned. The specialist's RetryPolicy retries it.
LLM_TIMEOUT_SECONDS = 60


class ScriptedChatModel(BaseChatModel):
    """Plays back `script` as tool calls, one per model turn, then a final message."""

    script: list[dict[str, Any]] = Field(default_factory=list)
    final_text: str = "Finished gathering evidence."
    # Phase 8: the name Langfuse records on each generation (it warns when there is none).
    model_name: str = DEMO_PROVIDER

    @property
    def _llm_type(self) -> str:
        return DEMO_PROVIDER

    def bind_tools(self, tools: Sequence[Any], **kwargs: Any) -> ScriptedChatModel:
        # The script already names the tools; nothing to bind.
        return self

    def _generate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: CallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> ChatResult:
        done = sum(isinstance(m, ToolMessage) for m in messages)
        if done < len(self.script):
            step = self.script[done]
            message = AIMessage(
                content="",
                tool_calls=[
                    {
                        "name": step["name"],
                        "args": step.get("args", {}),
                        "id": f"call_{done}_{step['name']}",
                        "type": "tool_call",
                    }
                ],
            )
        else:
            message = AIMessage(content=self.final_text)
        return ChatResult(generations=[ChatGeneration(message=message)])


# The model of the run in progress (copied into the run's asyncio task and the threads
# LangGraph runs sync nodes in).
_run_model: ContextVar[str | None] = ContextVar("paintops_run_model", default=None)
# Phase 13: the default for new runs is a row in app_settings, so every API pod (and
# a restarted one) sees the same switch. None: LLM_MODEL.
DEFAULT_MODEL_KEY = "default_model"


def set_default_model(name: str | None) -> None:
    """Model for runs started from now on; None goes back to LLM_MODEL."""
    from app.database.models import AppSetting
    from app.database.session import get_session_factory

    session = get_session_factory()()
    try:
        session.merge(AppSetting(key=DEFAULT_MODEL_KEY, value=name))
        session.commit()
    finally:
        session.close()


def default_model() -> str:
    from app.database.models import AppSetting
    from app.database.session import get_session_factory

    session = get_session_factory()()
    try:
        row = session.get(AppSetting, DEFAULT_MODEL_KEY)
    finally:
        session.close()
    return (row.value if row else None) or get_settings().llm_model


def active_model() -> str:
    """The model this run uses: its pinned model, else the default."""
    return _run_model.get() or default_model()


@contextmanager
def use_model(name: str | None) -> Iterator[None]:
    """Pin the code inside (one graph run) to `name`; None keeps the default."""
    token = _run_model.set(name)
    try:
        yield
    finally:
        _run_model.reset(token)


def provider_name() -> str:
    """Label stored on findings so the UI can show which model produced them."""
    return DEMO_PROVIDER if get_settings().demo_mode else active_model()


def get_chat_model(
    *, demo_script: list[dict[str, Any]] | None = None, base: bool = False
) -> BaseChatModel:
    """Return the chat model specialists use. `demo_script` is only used in DEMO_MODE.

    `base=True` always uses LLM_MODEL, whatever the run's model: the supervisor and the
    critic, which the Phase 12 adapter was not trained for."""
    settings = get_settings()
    if settings.demo_mode:
        return ScriptedChatModel(script=list(demo_script or []))
    return ChatOpenAI(
        base_url=settings.llm_base_url,
        model=settings.llm_model if base else active_model(),
        # Local servers ignore the key, but the client requires one.
        api_key=settings.openai_api_key or "not-needed",
        temperature=settings.llm_temperature,
        timeout=LLM_TIMEOUT_SECONDS,
        # Retries belong to the graph's RetryPolicy, so they show up in one place.
        max_retries=0,
    )
