"""Environment-driven configuration.

Every path and every model is configurable. Nothing here is allowed to be a hard-coded
absolute path: the service must run from a checkout, from Docker, and from CI with the
same code. Defaults are development-safe and contain no secrets.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

SERVICE_ROOT = Path(__file__).resolve().parents[2]
REPO_ROOT = SERVICE_ROOT.parents[1]


def _default_data_dir() -> Path:
    return SERVICE_ROOT / "data"


def _default_storage_root() -> Path:
    return REPO_ROOT / "storage"


class Settings(BaseSettings):
    """All runtime configuration for the RAG engine.

    Values are read from environment variables (and a local `.env` when present).
    `SecretStr` is deliberately avoided so the service can pass the token to an
    authorization comparison; the token is never logged.
    """

    model_config = SettingsConfigDict(
        env_file=(SERVICE_ROOT / ".env", REPO_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    environment: str = "development"
    log_level: str = "INFO"

    # --- service boundary ---
    service_token: str = Field(default="dev-internal-token-change-me", alias="RAG_SERVICE_TOKEN")
    allowed_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # --- storage ---
    data_dir: Path = Field(default_factory=_default_data_dir, alias="RAG_DATA_DIR")
    storage_root: Path = Field(default_factory=_default_storage_root, alias="STORAGE_ROOT")
    max_upload_bytes: int = Field(default=25 * 1024 * 1024, alias="MAX_UPLOAD_BYTES")

    # --- vector store ---
    qdrant_mode: str = Field(default="local", alias="QDRANT_MODE")  # local|server|memory
    qdrant_url: str = Field(default="http://127.0.0.1:6333", alias="QDRANT_URL")
    qdrant_api_key: str = Field(default="", alias="QDRANT_API_KEY")
    qdrant_collection: str = Field(default="documind_chunks", alias="QDRANT_COLLECTION")

    # --- embeddings ---
    embedding_provider: str = Field(default="sentence-transformers", alias="EMBEDDING_PROVIDER")
    embedding_model: str = Field(default="BAAI/bge-small-en-v1.5", alias="EMBEDDING_MODEL")
    embedding_model_path: str = Field(default="", alias="EMBEDDING_MODEL_PATH")
    embedding_dim: int = Field(default=384, alias="EMBEDDING_DIM")
    embedding_batch_size: int = Field(default=16, alias="EMBEDDING_BATCH_SIZE")
    ollama_embed_model: str = Field(default="nomic-embed-text", alias="OLLAMA_EMBED_MODEL")

    # --- generation ---
    llm_provider: str = Field(default="ollama", alias="LLM_PROVIDER")  # ollama|openai_compatible
    llm_model: str = Field(default="qwen3.5:4b", alias="LLM_MODEL")
    llm_base_url: str = Field(default="http://127.0.0.1:11434", alias="LLM_BASE_URL")
    llm_api_key: str = Field(default="", alias="LLM_API_KEY")
    llm_num_ctx: int = Field(default=4096, alias="LLM_NUM_CTX")
    llm_temperature: float = Field(default=0.0, alias="LLM_TEMPERATURE")
    llm_max_tokens: int = Field(default=1024, alias="LLM_MAX_TOKENS")
    llm_timeout_seconds: float = Field(default=300.0, alias="LLM_TIMEOUT_SECONDS")
    llm_seed: int = Field(default=0, alias="LLM_SEED")

    # --- retrieval ---
    retrieval_top_k: int = Field(default=5, alias="RETRIEVAL_TOP_K")
    retrieval_candidates: int = Field(default=40, alias="RETRIEVAL_CANDIDATES")
    retrieval_min_score: float = Field(default=0.0, alias="RETRIEVAL_MIN_SCORE")
    hybrid_bm25_weight: float = Field(default=1.0, alias="HYBRID_BM25_WEIGHT")
    hybrid_dense_weight: float = Field(default=0.7, alias="HYBRID_DENSE_WEIGHT")
    rrf_k: int = Field(default=60, alias="RRF_K")
    # A BM25 floor calibrated on one corpus is not portable: with a handful of
    # documents, an excellent match scores in single digits. The default is therefore 0
    # ("let verification decide"), and any non-zero floor must come from a measured
    # evaluation on the deployment's own data.
    gate_floor: float = Field(default=0.0, alias="GATE_FLOOR")
    max_context_chars: int = Field(default=9000, alias="MAX_CONTEXT_CHARS")

    # --- reranking ---
    rerank_enabled: bool = Field(default=False, alias="RERANK_ENABLED")
    rerank_model: str = Field(default="cross-encoder/ms-marco-MiniLM-L-6-v2", alias="RERANK_MODEL")
    rerank_model_path: str = Field(default="", alias="RERANK_MODEL_PATH")
    rerank_depth: int = Field(default=20, alias="RERANK_DEPTH")

    # --- cache ---
    cache_enabled: bool = Field(default=True, alias="RAG_CACHE_ENABLED")

    parser_version: str = "documind-parser-v1"
    chunker_version: str = "documind-chunker-v1"

    @field_validator("data_dir", "storage_root", mode="after")
    @classmethod
    def _absolute(cls, value: Path) -> Path:
        return value.expanduser().resolve()

    @property
    def workspaces_dir(self) -> Path:
        return self.data_dir / "workspaces"

    @property
    def qdrant_local_path(self) -> Path:
        return self.data_dir / "qdrant"

    def ensure_dirs(self) -> None:
        self.workspaces_dir.mkdir(parents=True, exist_ok=True)
        if self.qdrant_mode == "local":
            self.qdrant_local_path.mkdir(parents=True, exist_ok=True)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    settings = Settings()  # type: ignore[call-arg]
    settings.ensure_dirs()
    return settings


def reset_settings_cache() -> None:
    """Test helper: re-read the environment after monkeypatching it."""
    get_settings.cache_clear()
