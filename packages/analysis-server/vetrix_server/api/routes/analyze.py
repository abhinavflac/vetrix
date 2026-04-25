"""POST /api/v1/analyze — main analysis endpoint."""

from __future__ import annotations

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
    FindingSource,
    ParseInfo,
    FunctionInfo,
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
    analysis_id = str(uuid.uuid4())

    # 1. Parse AST
    try:
        parse_result = parse_code(body.code, body.language)
    except SyntaxError as exc:
        raise HTTPException(
            status_code=422,
            detail=f"Syntax error in submitted code: {exc}",
        )
    except NotImplementedError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    # 2. Static analysis (Bandit)
    findings = await run_static_analysis(body.code, body.language)

    # 3. Trust score (deterministic)
    trust_score = compute_trust_score(findings, parse_result)

    # 4. Build response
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
            code_hash=parse_result.code_hash,
        ),
    )

    # 5. Persist (best-effort — don't fail the request on DB error)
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
