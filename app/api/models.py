"""Phase 12: which models the agents can use, and the switch for new runs."""

from __future__ import annotations

from typing import Any

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.config import get_settings
from app.services.llm import DEMO_PROVIDER, default_model, set_default_model

router = APIRouter(prefix="/api", tags=["models"])


def served_models() -> list[str] | None:
    """Model names the LLM server offers (vLLM lists the base and each LoRA adapter), or
    None when it cannot be reached."""
    settings = get_settings()
    try:
        response = httpx.get(
            settings.llm_base_url.rstrip("/") + "/models",
            headers={"Authorization": f"Bearer {settings.openai_api_key or 'not-needed'}"},
            timeout=3,
        )
        response.raise_for_status()
        return [m["id"] for m in response.json().get("data", [])]
    except (httpx.HTTPError, ValueError, KeyError):
        return None


def model_info() -> dict[str, Any]:
    if get_settings().demo_mode:
        return {"demo_mode": True, "default": DEMO_PROVIDER, "available": [DEMO_PROVIDER], "reachable": True}
    served = served_models()
    return {
        "demo_mode": False,
        "default": default_model(),
        "available": served if served is not None else [default_model()],
        "reachable": served is not None,
    }


def check_model(name: str) -> None:
    """ValueError unless `name` is a model the server offers (only with a real model)."""
    if get_settings().demo_mode:
        raise ValueError("Demo mode uses the scripted model; there is no model to choose.")
    served = served_models()
    if served is None:
        raise ValueError("The model server cannot be reached.")
    if name not in served:
        raise ValueError(f"Unknown model {name!r}. Served: {', '.join(served)}")


class ModelChoice(BaseModel):
    model: str = Field(..., min_length=1, max_length=128)


@router.get("/models")
def get_models() -> dict[str, Any]:
    """The default model for new runs and the models the server offers."""
    return model_info()


@router.post("/models/default")
def post_default_model(choice: ModelChoice) -> dict[str, Any]:
    """Switch the model new runs use. Runs already started keep their model."""
    try:
        check_model(choice.model)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    set_default_model(choice.model)
    return model_info()
