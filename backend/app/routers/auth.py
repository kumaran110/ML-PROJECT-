"""Authentication, RBAC, Profile & Password Recovery endpoints (/api/auth)."""
from __future__ import annotations

import hashlib
import secrets
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.database import get_db
from backend.app.core.security import (
    create_access_token,
    get_current_user,
    hash_password,
    log_audit_event,
    verify_password,
)
from backend.app.models.entities import NotificationItem, PasswordResetToken, Role, User
from backend.app.schemas.api_schemas import LoginRequest, RegisterRequest, TokenResponse, UserResponse

router = APIRouter(prefix="/auth", tags=["Authentication"])

# Lightweight in-memory rate limiter for auth endpoints (per IP)
_rate_buckets: dict[str, list[float]] = defaultdict(list)


def _check_rate_limit(key: str, max_requests: int = 12, window_sec: int = 60) -> None:
    now = time.time()
    bucket = [t for t in _rate_buckets[key] if now - t < window_sec]
    if len(bucket) >= max_requests:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests. Please wait a minute and try again.",
        )
    bucket.append(now)
    _rate_buckets[key] = bucket


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=12, max_length=200)
    new_password: str = Field(..., min_length=8, max_length=128)


class ProfileUpdateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    title: str = Field("Site Reliability Engineer", max_length=100)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=4, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


def _hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _serialize_user(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role.name if user.role else "viewer",
        title=user.title or "Engineer",
        is_active=bool(user.is_active),
        last_login_at=user.last_login_at,
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    ip = request.client.host if request.client else "local"
    _check_rate_limit(f"login:{ip}", max_requests=20, window_sec=60)

    user = db.query(User).filter(User.email == payload.email.strip().lower()).first()
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled.")

    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)

    role_name = user.role.name if user.role else "viewer"
    token = create_access_token(subject=user.email, role=role_name, user_id=user.id)
    log_audit_event(db, "USER_LOGIN", user=user, resource_type="user", resource_id=user.id, request=request)
    return TokenResponse(access_token=token, user=_serialize_user(user))


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    ip = request.client.host if request.client else "local"
    _check_rate_limit(f"register:{ip}", max_requests=10, window_sec=60)

    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    default_role = db.query(Role).filter(Role.name == "sre").first() or db.query(Role).first()
    if not default_role:
        raise HTTPException(status_code=500, detail="System roles not initialized.")

    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        hashed_password=hash_password(payload.password),
        role_id=default_role.id,
        title=payload.title or "Website Owner / Engineer",
        is_active=True,
        last_login_at=datetime.now(timezone.utc),
    )
    db.add(user)
    db.flush()
    db.add(
        NotificationItem(
            user_id=user.id,
            title="Welcome to CASCADEIQ AI",
            message="Connect your first website in Analyze Website to run your baseline assessment.",
            severity="info",
            category="onboarding",
            link_path="/app/analyze",
        )
    )
    db.commit()
    db.refresh(user)

    token = create_access_token(subject=user.email, role=default_role.name, user_id=user.id)
    log_audit_event(db, "USER_REGISTER", user=user, resource_type="user", resource_id=user.id, request=request)
    return TokenResponse(access_token=token, user=_serialize_user(user))


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, request: Request, db: Session = Depends(get_db)):
    ip = request.client.host if request.client else "local"
    _check_rate_limit(f"forgot:{ip}", max_requests=6, window_sec=60)

    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    resp: dict = {
        "status": "ok",
        "message": "If an account exists for that email, a password reset link has been prepared.",
    }
    if user:
        raw_token = secrets.token_urlsafe(32)
        db.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=_hash_token(raw_token),
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=30),
            )
        )
        db.commit()
        log_audit_event(db, "PASSWORD_RESET_REQUESTED", user=user, resource_type="user", resource_id=user.id, request=request)
        # Only expose local reset token when running in development without SMTP configured
        if settings.APP_ENV.lower() == "development":
            resp["dev_reset_token"] = raw_token
            resp["dev_notice"] = "SMTP is not configured in local development mode; use this single-use reset token to complete password recovery."
    return resp


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, request: Request, db: Session = Depends(get_db)):
    t_hash = _hash_token(payload.token.strip())
    rec = db.query(PasswordResetToken).filter(PasswordResetToken.token_hash == t_hash).first()
    if not rec or rec.used_at is not None:
        raise HTTPException(status_code=400, detail="Invalid or already-used password reset token.")
    exp = rec.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) > exp:
        raise HTTPException(status_code=400, detail="Password reset token has expired.")

    user = db.query(User).filter(User.id == rec.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    user.hashed_password = hash_password(payload.new_password)
    rec.used_at = datetime.now(timezone.utc)
    db.commit()
    log_audit_event(db, "PASSWORD_RESET_COMPLETED", user=user, resource_type="user", resource_id=user.id, request=request)
    return {"status": "ok", "message": "Password updated successfully. You can now sign in."}


@router.patch("/profile", response_model=UserResponse)
def update_profile(payload: ProfileUpdateRequest, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    user.full_name = payload.full_name.strip()
    user.title = payload.title.strip()
    db.commit()
    db.refresh(user)
    log_audit_event(db, "PROFILE_UPDATE", user=user, resource_type="user", resource_id=user.id)
    return _serialize_user(user)


@router.post("/change-password")
def change_password(payload: ChangePasswordRequest, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if not verify_password(payload.current_password, user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    user.hashed_password = hash_password(payload.new_password)
    db.commit()
    log_audit_event(db, "PASSWORD_CHANGE", user=user, resource_type="user", resource_id=user.id)
    return {"status": "ok", "message": "Password changed successfully."}


@router.get("/me", response_model=UserResponse)
def me(user: User = Depends(get_current_user)):
    return _serialize_user(user)


@router.post("/logout")
def logout(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    log_audit_event(db, "USER_LOGOUT", user=user, resource_type="user", resource_id=user.id, request=request)
    return {"status": "ok", "message": "Signed out successfully."}
