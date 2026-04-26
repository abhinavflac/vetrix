"""SQLite result store — CRUD for analysis history."""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from vetrix_server.models.db_models import AnalysisRecord
from vetrix_server.models.schemas import (
    AnalyzeResponse,
    HistoryEntry,
    HistoryResponse,
)

logger = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 300  # 5 minutes


async def get_cached_analysis(
    db: AsyncSession, code_hash: str
) -> AnalysisRecord | None:
    """
    Return a recent analysis for this exact code hash, if one exists.
    Avoids re-running Bandit on unchanged code.
    """
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=CACHE_TTL_SECONDS)
    result = await db.execute(
        select(AnalysisRecord)
        .where(AnalysisRecord.code_hash == code_hash)
        .where(AnalysisRecord.analyzed_at > cutoff)
        .order_by(AnalysisRecord.analyzed_at.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()



async def save_analysis(
    db: AsyncSession,
    response: AnalyzeResponse,
    code: str,
) -> None:
    """Persist a completed analysis. Upserts by analysis_id."""
    record = AnalysisRecord(
        id=response.analysis_id,
        filename=response.metadata.filename,
        language=response.metadata.language,
        code_hash=response.metadata.code_hash,
        trust_score_overall=response.trust_score.overall,
        risk_level=response.trust_score.risk_level,
        finding_count=len(response.findings),
        trust_score_json=response.trust_score.model_dump(),
        findings_json=[f.model_dump() for f in response.findings],
        parse_info_json=response.parse_info.model_dump(),
        code=code,
        analyzed_at=response.metadata.analyzed_at,
        duration_ms=response.metadata.duration_ms,
    )
    db.add(record)
    await db.flush()


async def get_analysis(db: AsyncSession, analysis_id: str) -> AnalysisRecord | None:
    result = await db.execute(
        select(AnalysisRecord).where(AnalysisRecord.id == analysis_id)
    )
    return result.scalar_one_or_none()


async def delete_analysis(db: AsyncSession, analysis_id: str) -> bool:
    result = await db.execute(
        delete(AnalysisRecord).where(AnalysisRecord.id == analysis_id)
    )
    return result.rowcount > 0


async def get_history(
    db: AsyncSession,
    limit: int = 20,
    offset: int = 0,
    language: str | None = None,
) -> HistoryResponse:
    query = select(AnalysisRecord).order_by(AnalysisRecord.analyzed_at.desc())
    count_query = select(func.count()).select_from(AnalysisRecord)

    if language:
        query = query.where(AnalysisRecord.language == language)
        count_query = count_query.where(AnalysisRecord.language == language)

    total = (await db.execute(count_query)).scalar_one()
    rows = (await db.execute(query.limit(limit).offset(offset))).scalars().all()

    entries = [
        HistoryEntry(
            analysis_id=r.id,
            filename=r.filename,
            language=r.language,
            trust_score_overall=r.trust_score_overall,
            risk_level=r.risk_level,  # type: ignore[arg-type]
            finding_count=r.finding_count,
            analyzed_at=r.analyzed_at,
        )
        for r in rows
    ]

    return HistoryResponse(
        entries=entries,
        total=total,
        limit=limit,
        offset=offset,
    )
