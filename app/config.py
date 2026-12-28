"""Application settings loaded from environment / .env."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_API_KEY = "paintops-dev-key"


class Settings(BaseSettings):
    """Runtime configuration for the PaintOps MVP."""

    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    demo_mode: bool = True
    app_host: str = "0.0.0.0"
    app_port: int = 8000
    log_level: str = "INFO"

    database_url: str = f"sqlite:///{ROOT_DIR / 'data' / 'paintops.db'}"
    checkpoint_db_path: str = str(ROOT_DIR / "data" / "checkpoints" / "langgraph.db")

    recurrence_window_minutes: int = 60
    recurrence_action_threshold: int = 3
    high_severity_action_required: bool = True

    llm_model: str = "Qwen/Qwen2.5-3B-Instruct-AWQ"
    # OpenAI-compatible endpoint used when DEMO_MODE=false: vLLM (--profile gpu) by
    # default; Ollama's http://localhost:11434/v1 works too (set LLM_MODEL to match).
    llm_base_url: str = "http://localhost:8001/v1"
    llm_temperature: float = 0.0
    openai_api_key: str | None = None
    google_api_key: str | None = None

    # Phase 7A: where the equipment specialist runs. "local" is the LangGraph subgraph;
    # "a2a" sends the event to the Microsoft Agent Framework service at EQUIPMENT_A2A_URL.
    equipment_mode: Literal["local", "a2a"] = "local"
    equipment_a2a_url: str = "http://localhost:8010"

    # Phase 11: the vision service that classifies event images, and the confidence below
    # which a classification goes to the human labelling queue instead of being used.
    vision_url: str = "http://localhost:8002"
    # 0.9: on the test split, answers at or above it are right 99.3% of the time (97.4% of
    # images); below it 67%, 18 of 27 (vision/REPORT.md, reliability after scaling).
    vision_confidence_threshold: float = 0.9
    vision_timeout_s: float = 15.0

    sop_dir: str = str(ROOT_DIR / "data" / "sops")
    chroma_dir: str = str(ROOT_DIR / "data" / "chroma")
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    sop_top_k: int = 3
    # Phase 9: candidates each retriever (BM25, vectors) passes to fusion, and the
    # cross-encoder that reranks the fused list.
    sop_candidates: int = 20
    reranker_model: str = "cross-encoder/ms-marco-MiniLM-L6-v2"
    # Where the small ONNX copies of both models are (app/rag/onnx_models.py). Empty: PyTorch.
    onnx_dir: str = ""

    paintops_api_base: str = "http://localhost:8000"
    # Where people open the web UI; notification emails link to investigations there.
    web_base_url: str = "http://localhost:8080"

    # Shared secret for ingest and n8n-facing routes, sent as the X-PaintOps-Key header.
    # The default only exists so a fresh checkout runs; the API logs a warning while
    # it is in use. Set your own in .env.
    paintops_api_key: str = DEFAULT_API_KEY
    # Browser origins allowed to call the API (the Vite dev server from Phase 3).
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    # Phase 14: the public demo. Every request that could change something is refused
    # (403) unless it carries the API key, which only the reset job and n8n have.
    public_read_only: bool = False

    # Phase 13: "inline" runs investigations in the API process (Compose, tests); "queue"
    # puts them in the run_jobs table for worker pods (`python -m app.worker`, Kubernetes).
    run_executor: Literal["inline", "queue"] = "inline"
    # Runs one worker process does at the same time, and the port of its /metrics.
    worker_concurrency: int = 2
    worker_metrics_port: int = 9101
    # On SIGTERM a worker takes no new jobs and waits this long for its runs; what is still
    # running then goes back to the queue (keep it below terminationGracePeriodSeconds).
    worker_drain_seconds: float = 25.0

    # Phase 8: Langfuse tracing, off unless both keys are set (Compose sets them).
    langfuse_public_key: str | None = None
    langfuse_secret_key: str | None = None
    # Where this process sends spans, and where a person's browser opens a trace.
    langfuse_base_url: str = "http://localhost:3000"
    langfuse_public_url: str = "http://localhost:3000"
    # The project Compose creates at Langfuse's first start (LANGFUSE_INIT_PROJECT_ID).
    langfuse_project_id: str = "paintops"
    langfuse_environment: str = "development"
    # Links on the Observability page. Empty: no Grafana link (the public demo keeps it private).
    grafana_url: str = "http://localhost:3001"
    # The local model costs nothing per token; set a price to estimate a hosted one.
    llm_cost_per_1k_tokens: float = 0.0

    @field_validator("database_url")
    @classmethod
    def _name_the_driver(cls, url: str) -> str:
        """Hosted Postgres (Neon) gives `postgresql://...`; SQLAlchemy should use psycopg 3."""
        scheme, sep, rest = url.partition("://")
        return f"postgresql+psycopg://{rest}" if sep and scheme in ("postgres", "postgresql") else url

    @property
    def database_path(self) -> Path:
        """Filesystem path for the business SQLite database when using a file URL."""
        url = self.database_url
        if url.startswith("sqlite:///"):
            return Path(url.removeprefix("sqlite:///"))
        return ROOT_DIR / "data" / "paintops.db"


@lru_cache
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()
