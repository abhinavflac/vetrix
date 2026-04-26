"""POST /api/v1/analyze — main analysis endpoint."""

from __future__ import annotations

import hashlib
import logging
import time
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from vetrix_server.core.database import get_db
from vetrix_server.models.schemas import (
    AnalysisMetadata,
    AnalyzeRequest,
    AnalyzeResponse,
    Finding,
    FunctionInfo,
    ParseInfo,
    TrustScore,
    TrustScoreDimensions,
)
from vetrix_server.services import result_store
from vetrix_server.services.parser import parse_code
from vetrix_server.services.static_analysis import run_static_analysis
from vetrix_server.services.trust_scorer import compute_trust_score

router = APIRouter()
logger = logging.getLogger(__name__)


@router.post("/analyze", response_model=AnalyzeResponse, status_code=200)
async def analyze(
    body: AnalyzeRequest,
    db: AsyncSession = Depends(get_db),
) -> AnalyzeResponse:
    start = time.perf_counter()

    # ── 0. Compute hash upfront for cache lookup ───────────────────────────
    code_hash = hashlib.sha256(body.code.encode()).hexdigest()

    # ── 1. Cache hit — same code seen recently, skip Bandit ───────────────
    cached = await result_store.get_cached_analysis(db, code_hash)
    if cached:
        duration_ms = round((time.perf_counter() - start) * 1000)
        logger.info(
            "Cache hit for %s (hash=%s…) — %dms", body.filename, code_hash[:8], duration_ms
        )
        ts_data = cached.trust_score_json
        dims = ts_data["dimensions"]
        return AnalyzeResponse(
            analysis_id=cached.id,
            trust_score=TrustScore(
                overall=ts_data["overall"],
                dimensions=TrustScoreDimensions(**dims),
                risk_level=ts_data["risk_level"],
            ),
            findings=[Finding(**f) for f in cached.findings_json],
            parse_info=ParseInfo(
                functions=[FunctionInfo(**fn) for fn in cached.parse_info_json.get("functions", [])],
                imports=cached.parse_info_json.get("imports", []),
                total_lines=cached.parse_info_json.get("total_lines", 0),
                has_bare_except=cached.parse_info_json.get("has_bare_except", False),
                missing_error_handling_lines=cached.parse_info_json.get("missing_error_handling_lines", []),
            ),
            metadata=AnalysisMetadata(
                analysis_id=cached.id,
                analyzed_at=cached.analyzed_at,
                duration_ms=duration_ms,
                language=cached.language,
                filename=body.filename,
                code_hash=code_hash,
            ),
        )

    analysis_id = str(uuid.uuid4())

    # ── 2. Parse AST ────────────────────────────────────────────────────────
    try:
        parse_result = parse_code(body.code, body.language)
    except SyntaxError as exc:
        raise HTTPException(status_code=422, detail=f"Syntax error: {exc}")
    except NotImplementedError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    # ── 3. Static analysis (Bandit) — run in parallel with nothing else yet
    findings = await run_static_analysis(body.code, body.language)

    # ── 4. Trust score ──────────────────────────────────────────────────────
    trust_score = compute_trust_score(findings, parse_result)

    duration_ms = round((time.perf_counter() - start) * 1000)

    parse_info = ParseInfo(
        functions=[
            FunctionInfo(
                name=fn.name,
                line_start=fn.line_start,
                line_end=fn.line_end,
                complexity=fn.complexity,
                has_docstring=fn.has_docstring,
                has_type_hints=fn.has_type_hints,
                line_count=fn.line_count,
            )
            for fn in parse_result.functions
        ],
        imports=parse_result.imports,
        total_lines=parse_result.total_lines,
        has_bare_except=parse_result.has_bare_except,
        missing_error_handling_lines=parse_result.missing_error_handling_lines,
    )

    response = AnalyzeResponse(
        analysis_id=analysis_id,
        trust_score=trust_score,
        findings=findings,
        parse_info=parse_info,
        metadata=AnalysisMetadata(
            analysis_id=analysis_id,
            analyzed_at=datetime.now(timezone.utc),
            duration_ms=duration_ms,
            language=parse_result.language,
            filename=body.filename,
            code_hash=code_hash,
        ),
    )

    # ── 5. Persist (best-effort) ────────────────────────────────────────────
    try:
        await result_store.save_analysis(db, response, body.code)
    except Exception:
        logger.exception("Failed to persist analysis result")

    logger.info(
        "Analyzed %s | score=%d | findings=%d | %dms",
        body.filename,
        trust_score.overall,
        len(findings),
        duration_ms,
    )
    return response
