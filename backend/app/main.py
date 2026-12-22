"""CASCADEIQ AI — FastAPI Application Entry Point."""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from backend.app.core.config import settings
from backend.app.core.database import Base, SessionLocal, engine
from backend.app.routers import (
    anomalies,
    auth,
    datasets,
    dependencies,
    incidents,
    logs,
    models,
    overview,
    predictions,
    resolve,
    root_cause,
    sentinel,
    services,
    settings as settings_router,
    telemetry,
    url_analyzer,
    websites,
)
from backend.app.services.bootstrap import bootstrap_database
from backend.app.services.telemetry_loop import runtime, telemetry_background_loop


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    if settings.DEMO_SEED_ON_STARTUP:
        db = SessionLocal()
        try:
            bootstrap_database(db)
        finally:
            db.close()

    bg_task = asyncio.create_task(telemetry_background_loop())
    try:
        yield
    finally:
        bg_task.cancel()
        try:
            await bg_task
        except asyncio.CancelledError:
            pass


app = FastAPI(
    title="CASCADEIQ AI API",
    description="Predictive Software Failure Intelligence & Root-Cause Analysis Platform API",
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

for router in [
    auth.router,
    overview.router,
    services.router,
    telemetry.router,
    logs.router,
    anomalies.router,
    predictions.router,
    dependencies.router,
    root_cause.router,
    incidents.router,
    models.router,
    datasets.router,
    settings_router.router,
    url_analyzer.router,
    sentinel.router,
    resolve.router,
    websites.router,
]:
    app.include_router(router, prefix=settings.API_PREFIX)


@app.get("/api/health", tags=["Health"])
def health_check():
    return {
        "status": "healthy",
        "service": "CASCADEIQ AI",
        "version": "1.0.0",
        "models_loaded": {
            "anomaly_detector": runtime.anomaly_bundle.version if runtime.anomaly_bundle else None,
            "failure_predictor": runtime.predictor_bundle.version if runtime.predictor_bundle else None,
        },
        "simulated_telemetry": settings.ENABLE_LIVE_SIMULATOR,
    }


# ---------------------------------------------------------------------------
# Serve built React SPA (frontend/dist) + favicon directly from FastAPI
# so http://127.0.0.1:8010/ works as a single unified full-stack app.
# ---------------------------------------------------------------------------
ROOT_DIR = Path(__file__).resolve().parent.parent.parent
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"
ASSETS_DIR = FRONTEND_DIST / "assets"
FAVICON_SVG = FRONTEND_DIST / "favicon.svg"

if ASSETS_DIR.is_dir():
    app.mount("/assets", StaticFiles(directory=str(ASSETS_DIR)), name="frontend-assets")


@app.get("/favicon.svg", include_in_schema=False)
def serve_favicon_svg():
    if FAVICON_SVG.is_file():
        return FileResponse(str(FAVICON_SVG), media_type="image/svg+xml")
    return Response(status_code=204)


@app.get("/favicon.ico", include_in_schema=False)
def serve_favicon_ico():
    if FAVICON_SVG.is_file():
        return FileResponse(str(FAVICON_SVG), media_type="image/svg+xml")
    return Response(status_code=204)


@app.get("/{full_path:path}", include_in_schema=False)
def serve_spa(full_path: str):
    if full_path == "api" or full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="API endpoint not found.")

    if FRONTEND_DIST.is_dir():
        candidate = (FRONTEND_DIST / full_path).resolve()
        # Prevent path traversal outside frontend/dist
        if (
            full_path
            and candidate.is_file()
            and FRONTEND_DIST.resolve() in candidate.parents
        ):
            return FileResponse(str(candidate))
        index_html = FRONTEND_DIST / "index.html"
        if index_html.is_file():
            return FileResponse(str(index_html))

    return {
        "service": "CASCADEIQ AI API",
        "status": "running",
        "docs": "/api/docs",
        "note": "Frontend build not found at frontend/dist. Run 'npm --prefix frontend run build'.",
    }
