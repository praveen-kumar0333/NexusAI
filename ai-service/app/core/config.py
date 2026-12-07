"""
NexusAI - Core Configuration
Loads environment variables and validates system configuration.
"""

import os
from pydantic_settings import BaseSettings
from typing import List, Optional

# Resolve project root (/app/applet) reliably regardless of working directory
_PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
_DEFAULT_CHROMA_DIR = os.path.join(_PROJECT_ROOT, "chroma_data")
_DEFAULT_CHECKPOINT_DB = os.path.join(_PROJECT_ROOT, ".langgraph_data", "checkpoints.sqlite")


def _resolve_cors_origins() -> List[str]:
    origins: List[str] = []
    for key in ("CLIENT_URL", "APP_URL"):
        val = (os.getenv(key) or "").strip()
        if val and val != "MY_APP_URL" and val.startswith(("http://", "https://")):
            origins.append(val.rstrip("/"))
    extra = (os.getenv("ALLOWED_ORIGINS") or "").strip()
    if extra:
        for item in extra.split(","):
            cleaned = item.strip().rstrip("/")
            if cleaned and cleaned.startswith(("http://", "https://")):
                origins.append(cleaned)
    env = os.getenv("ENVIRONMENT", os.getenv("NODE_ENV", "development")).lower()
    if env != "production":
        origins.extend(["http://localhost:3000", "http://127.0.0.1:3000"])
    # Deduplicate preserving order
    return list(dict.fromkeys(origins))


class Settings(BaseSettings):
    APP_NAME: str = "NexusAI Autonomous AI Service"
    APP_VERSION: str = "1.0.0"
    ENVIRONMENT: str = os.getenv("ENVIRONMENT", os.getenv("NODE_ENV", "development"))
    DEBUG: bool = os.getenv("ENVIRONMENT", os.getenv("NODE_ENV", "development")).lower() != "production"

    # Network (use AI_SERVICE_PORT so Express's PORT=3000 never overrides FastAPI's port metadata)
    HOST: str = "0.0.0.0"
    PORT: int = int(os.getenv("AI_SERVICE_PORT", "8001"))

    # Inter-service Authentication Secret (Express <-> FastAPI)
    AI_SERVICE_SECRET: str = os.getenv("AI_SERVICE_SECRET", "")

    # Gemini API Configuration
    GEMINI_API_KEY: Optional[str] = os.getenv("GEMINI_API_KEY")
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    DEFAULT_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    GEMINI_EMBEDDING_MODEL: str = os.getenv("GEMINI_EMBEDDING_MODEL", "gemini-embedding-2")

    # ChromaDB & RAG Settings
    CHROMA_PERSIST_DIR: str = os.getenv("CHROMA_PERSIST_DIR", _DEFAULT_CHROMA_DIR)
    LANGGRAPH_CHECKPOINT_DB: str = os.getenv("LANGGRAPH_CHECKPOINT_DB", _DEFAULT_CHECKPOINT_DB)
    CHUNK_SIZE: int = int(os.getenv("RAG_CHUNK_SIZE", "1000"))
    CHUNK_OVERLAP: int = int(os.getenv("RAG_CHUNK_OVERLAP", "150"))
    MAX_FILE_SIZE_BYTES: int = 25 * 1024 * 1024  # 25 MB limit

    # Allowed CORS Origins (origin allowlist, never wildcard with credentials)
    CORS_ORIGINS: List[str] = _resolve_cors_origins()

    class Config:
        env_file = ".env"
        extra = "allow"


settings = Settings()
