"""Application configuration loaded from environment variables."""
from __future__ import annotations

import os
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parent.parent.parent.parent
DEFAULT_SQLITE = f"sqlite:///{(ROOT_DIR / 'database' / 'cascadeiq.db').as_posix()}"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    APP_NAME: str = "CASCADEIQ AI"
    APP_ENV: str = "development"
    DEBUG: bool = False
    API_PREFIX: str = "/api"

    DATABASE_URL: str = DEFAULT_SQLITE
    SECRET_KEY: str = os.getenv("CASCADEIQ_SECRET_KEY", "cascadeiq-dev-secret-change-in-production-7f9e2b")
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720

    CORS_ORIGINS: List[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "http://localhost:8010",
        "http://127.0.0.1:8010",
    ]

    MAX_UPLOAD_MB: int = 15
    TELEMETRY_TICK_SECONDS: float = 5.0
    ENABLE_LIVE_SIMULATOR: bool = True
    DEMO_SEED_ON_STARTUP: bool = True


settings = Settings()
