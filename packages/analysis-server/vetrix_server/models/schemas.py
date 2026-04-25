"""Pydantic schemas — request/response models for the Vetrix API."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


# ---------------------------------------------------------------------------
# Shared enums / value types
# ---------------------------------------------------------------------------

SeverityLevel = Literal["critical", "high", "medium", "low"]
RiskLevel = Literal["critical", "high", "medium", "medium-low", "low"]
FindingSource = Literal["bandit", "semgrep", "ast"]


# ---------------------------------------------------------------------------
# Request
# ---------------------------------------------------------------------------


class AnalysisOptions(BaseModel):
    include_alternatives: bool = True
    max_alternatives: int = Field(default=2, ge=1, le=3)


class AnalyzeRequest(BaseModel):
    code: str = Field(..., min_length=1, max_length=100_000)
    language: str = Field(default="python")
    filename: str = Field(default="snippet.py")
    options: AnalysisOptions = Field(default_factory=AnalysisOptions)


# ---------------------------------------------------------------------------
# Analysis sub-models
# ---------------------------------------------------------------------------


class Finding(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    rule_id: str
    severity: SeverityLevel
    title: str
    description: str
    line_start: int
    line_end: int
    fix_suggestion: str
    source: FindingSource


class FunctionInfo(BaseModel):
    name: str
    line_start: int
    line_end: int
    complexity: int
    has_docstring: bool
    has_type_hints: bool
    line_count: int


class ParseInfo(BaseModel):
    functions: list[FunctionInfo]
    imports: list[str]
    total_lines: int
    has_bare_except: bool
    missing_error_handling_lines: list[int]


class TrustScoreDimensions(BaseModel):
    security: int = Field(..., ge=0, le=100)
    correctness: int = Field(..., ge=0, le=100)
    maintainability: int = Field(..., ge=0, le=100)
    completeness: int = Field(..., ge=0, le=100)


class TrustScore(BaseModel):
    overall: int = Field(..., ge=0, le=100)
    dimensions: TrustScoreDimensions
    risk_level: RiskLevel


class AnalysisMetadata(BaseModel):
    analysis_id: str
    analyzed_at: datetime
    duration_ms: int
    language: str
    filename: str
    code_hash: str


# ---------------------------------------------------------------------------
# Response
# ---------------------------------------------------------------------------


class AnalyzeResponse(BaseModel):
    analysis_id: str
    trust_score: TrustScore
    findings: list[Finding]
    parse_info: ParseInfo
    metadata: AnalysisMetadata


class HistoryEntry(BaseModel):
    analysis_id: str
    filename: str
    language: str
    trust_score_overall: int
    risk_level: RiskLevel
    finding_count: int
    analyzed_at: datetime


class HistoryResponse(BaseModel):
    entries: list[HistoryEntry]
    total: int
    limit: int
    offset: int


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    version: str = "0.1.0"


class ErrorResponse(BaseModel):
    error: str
    detail: str | None = None
