"""FastAPI application — entry point."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from vetrix_server.api.routes import analyze, health, history
from vetrix_server.core.config import settings
from vetrix_server.core.database import init_db

logging.basicConfig(level=settings.log_level.upper())
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Vetrix server starting — initialising database …")
    await init_db()
    logger.info("Database ready. Listening on %s:%d", settings.host, settings.port)
    yield
    logger.info("Vetrix server shutting down.")


app = FastAPI(
    title="Vetrix Analysis Server",
    description="Deterministic trust scoring for AI-generated code.",
    version="0.1.0",
    lifespan=lifespan,
)

# CORS — allow VS Code WebViews and localhost dev
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=r"vscode-webview://.*",
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["*"],
)

# Routes
PREFIX = "/api/v1"
app.include_router(health.router, prefix=PREFIX, tags=["health"])
app.include_router(analyze.router, prefix=PREFIX, tags=["analyze"])
app.include_router(history.router, prefix=PREFIX, tags=["history"])


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url)
    return JSONResponse(
        status_code=500,
        content={"error": "Internal server error", "detail": str(exc)},
    )


def run() -> None:
    """Entry point for `vetrix-server` CLI command."""
    uvicorn.run(
        "vetrix_server.main:app",
        host=settings.host,
        port=settings.port,
        log_level=settings.log_level,
        reload=False,
    )


if __name__ == "__main__":
    run()
