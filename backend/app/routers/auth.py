"""Authentication & RBAC endpoints (/api/auth)."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import (
    create_access_token,
    get_current_user,
    hash_password,
    log_audit_event,
    verify_password,
)
from backend.app.models.entities import Role, User
from backend.app.schemas.api_schemas import LoginRequest, RegisterRequest, TokenResponse, UserResponse

router = APIRouter(prefix="/auth", tags=["Authentication"])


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
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    viewer_role = db.query(Role).filter(Role.name == "sre").first() or db.query(Role).first()
    if not viewer_role:
        raise HTTPException(status_code=500, detail="System roles not initialized.")

    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        hashed_password=hash_password(payload.password),
        role_id=viewer_role.id,
        title=payload.title or "Site Reliability Engineer",
        is_active=True,
        last_login_at=datetime.now(timezone.utc),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(subject=user.email, role=viewer_role.name, user_id=user.id)
    log_audit_event(db, "USER_REGISTER", user=user, resource_type="user", resource_id=user.id, request=request)
    return TokenResponse(access_token=token, user=_serialize_user(user))


@router.get("/me", response_model=UserResponse)
def me(user: User = Depends(get_current_user)):
    return _serialize_user(user)


@router.post("/logout")
def logout(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    log_audit_event(db, "USER_LOGOUT", user=user, resource_type="user", resource_id=user.id, request=request)
    return {"status": "ok", "message": "Signed out successfully."}
