"""SQLAlchemy ORM models for persisting analysis results."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import JSON, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from vetrix_server.core.database import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class AnalysisRecord(Base):
    __tablename__ = "analysis_results"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    filename: Mapped[str] = mapped_column(String(512), nullable=False)
    language: Mapped[str] = mapped_column(String(32), nullable=False)
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)

    # Trust score summary (denormalized for fast list queries)
    trust_score_overall: Mapped[int] = mapped_column(Integer, nullable=False)
    risk_level: Mapped[str] = mapped_column(String(16), nullable=False)
    finding_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    # Full JSON blobs
    trust_score_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    findings_json: Mapped[list] = mapped_column(JSON, nullable=False)
    parse_info_json: Mapped[dict] = mapped_column(JSON, nullable=False)

    # Raw code (stored for dedup / history replay)
    code: Mapped[str] = mapped_column(Text, nullable=False)

    analyzed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_now
    )
    duration_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    def __repr__(self) -> str:
        return (
            f"<AnalysisRecord id={self.id!r} file={self.filename!r} "
            f"score={self.trust_score_overall}>"
        )
