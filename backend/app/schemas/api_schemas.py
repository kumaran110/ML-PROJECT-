"""Pydantic v2 API request and response schemas."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel, Field

EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255, pattern=EMAIL_PATTERN)
    password: str = Field(..., min_length=4, max_length=128)


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255, pattern=EMAIL_PATTERN)
    full_name: str = Field(..., min_length=2, max_length=120)
    password: str = Field(..., min_length=6, max_length=128)
    title: Optional[str] = "Reliability Engineer"


class UserResponse(BaseModel):
    id: int
    email: str
    full_name: str
    role: str
    title: str
    is_active: bool
    last_login_at: Optional[datetime] = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class IncidentCreateRequest(BaseModel):
    title: str = Field(..., min_length=4, max_length=240)
    description: str = ""
    severity: str = Field(..., pattern="^(critical|high|medium|low)$")
    environment: str = Field("production", pattern="^(development|staging|production)$")
    affected_service_slug: str
    assigned_to: Optional[str] = "On-Call SRE"


class IncidentUpdateRequest(BaseModel):
    status: Optional[str] = Field(None, pattern="^(open|investigating|mitigating|resolved|closed)$")
    severity: Optional[str] = Field(None, pattern="^(critical|high|medium|low)$")
    resolution_notes: Optional[str] = None
    assigned_to: Optional[str] = None
    note: Optional[str] = None


class TrainModelRequest(BaseModel):
    model_type: str = Field("xgboost", pattern="^(isolation_forest|random_forest|xgboost)$")
    dataset_id: Optional[int] = None
    version_label: Optional[str] = None
    horizon_minutes: int = Field(30, ge=5, le=180)
    contamination: float = Field(0.10, ge=0.01, le=0.35)
    notes: Optional[str] = ""


class ScenarioRequest(BaseModel):
    scenario: str = Field(..., pattern="^(normal|db_latency_cascade|cache_eviction_storm|auth_cpu_saturation)$")
    environment: str = Field("production", pattern="^(development|staging|production)$")


class GenerateSyntheticDatasetRequest(BaseModel):
    name: str = Field("Synthetic AIOps Telemetry", min_length=3, max_length=120)
    n_steps: int = Field(300, ge=60, le=1200)
    environment: str = Field("production", pattern="^(development|staging|production)$")
    seed: int = 101


class AnomalyStatusRequest(BaseModel):
    status: str = Field(..., pattern="^(open|acknowledged|investigating|resolved|false_positive)$")
