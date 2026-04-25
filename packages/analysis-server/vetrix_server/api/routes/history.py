"""GET /api/v1/history and GET /api/v1/analysis/{id} and DELETE."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from vetrix_server.core.database import get_db
from vetrix_server.models.schemas import (
    AnalyzeResponse,
    Finding,
    HistoryResponse,
    ParseInfo,
    FunctionInfo,
    TrustScore,
    TrustScoreDimensions,
    AnalysisMetadata,
)
from vetrix_server.services import result_store

router = APIRouter()


@router.get("/history", response_model=HistoryResponse)
async def list_history(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    language: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> HistoryResponse:
    return await result_store.get_history(db, limit=limit, offset=offset, language=language)


@router.get("/analysis/{analysis_id}", response_model=AnalyzeResponse)
async def get_analysis(
    analysis_id: str,
    db: AsyncSession = Depends(get_db),
) -> AnalyzeResponse:
    record = await result_store.get_analysis(db, analysis_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Analysis not found")

    ts_data = record.trust_score_json
    dims = ts_data["dimensions"]

    return AnalyzeResponse(
        analysis_id=record.id,
        trust_score=TrustScore(
            overall=ts_data["overall"],
            dimensions=TrustScoreDimensions(**dims),
            risk_level=ts_data["risk_level"],
        ),
        findings=[Finding(**f) for f in record.findings_json],
        parse_info=ParseInfo(
            functions=[FunctionInfo(**fn) for fn in record.parse_info_json.get("functions", [])],
            imports=record.parse_info_json.get("imports", []),
            total_lines=record.parse_info_json.get("total_lines", 0),
            has_bare_except=record.parse_info_json.get("has_bare_except", False),
            missing_error_handling_lines=record.parse_info_json.get("missing_error_handling_lines", []),
        ),
        metadata=AnalysisMetadata(
            analysis_id=record.id,
            analyzed_at=record.analyzed_at,
            duration_ms=record.duration_ms,
            language=record.language,
            filename=record.filename,
            code_hash=record.code_hash,
        ),
    )


@router.delete("/analysis/{analysis_id}", status_code=204)
async def delete_analysis(
    analysis_id: str,
    db: AsyncSession = Depends(get_db),
) -> None:
    deleted = await result_store.delete_analysis(db, analysis_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Analysis not found")
