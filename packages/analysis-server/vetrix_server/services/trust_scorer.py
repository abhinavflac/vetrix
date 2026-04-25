"""Deterministic trust scoring — no LLM involved."""

from __future__ import annotations

from vetrix_server.models.schemas import (
    Finding,
    RiskLevel,
    TrustScore,
    TrustScoreDimensions,
)
from vetrix_server.services.parser import ParseResult

# ---------------------------------------------------------------------------
# Penalty tables
# ---------------------------------------------------------------------------

_SEVERITY_PENALTIES = {
    "critical": 25,
    "high": 15,
    "medium": 8,
    "low": 3,
}

_CORRECTNESS_PENALTIES = {
    "bare_except": 10,       # per occurrence
    "missing_error_handling": 12,  # per function
}

_MAINTAINABILITY_PENALTIES = {
    "complexity_gt_10": 10,
    "complexity_gt_20": 20,   # additive on top of gt_10
    "function_gt_50_lines": 8,
    "missing_docstring": 5,
}

_COMPLETENESS_PENALTIES = {
    "missing_type_hints": 5,   # per function without hints
    "missing_error_handling": 8,  # same functions as correctness
}

# ---------------------------------------------------------------------------
# Dimension scorers
# ---------------------------------------------------------------------------


def _score_security(findings: list[Finding]) -> int:
    penalty = sum(
        _SEVERITY_PENALTIES.get(f.severity, 0)
        for f in findings
        if f.source in ("bandit", "semgrep")
    )
    return max(0, 100 - penalty)


def _score_correctness(parse: ParseResult, findings: list[Finding]) -> int:
    penalty = 0
    if parse.has_bare_except:
        penalty += _CORRECTNESS_PENALTIES["bare_except"]
    penalty += (
        len(parse.missing_error_handling_lines)
        * _CORRECTNESS_PENALTIES["missing_error_handling"]
    )
    return max(0, 100 - penalty)


def _score_maintainability(parse: ParseResult) -> int:
    penalty = 0
    for fn in parse.functions:
        if fn.complexity > 20:
            penalty += _MAINTAINABILITY_PENALTIES["complexity_gt_10"]
            penalty += _MAINTAINABILITY_PENALTIES["complexity_gt_20"]
        elif fn.complexity > 10:
            penalty += _MAINTAINABILITY_PENALTIES["complexity_gt_10"]
        if fn.line_count > 50:
            penalty += _MAINTAINABILITY_PENALTIES["function_gt_50_lines"]
        if not fn.has_docstring:
            penalty += _MAINTAINABILITY_PENALTIES["missing_docstring"]
    return max(0, 100 - penalty)


def _score_completeness(parse: ParseResult) -> int:
    penalty = 0
    for fn in parse.functions:
        if not fn.has_type_hints:
            penalty += _COMPLETENESS_PENALTIES["missing_type_hints"]
    penalty += (
        len(parse.missing_error_handling_lines)
        * _COMPLETENESS_PENALTIES["missing_error_handling"]
    )
    return max(0, 100 - penalty)


# ---------------------------------------------------------------------------
# Risk level mapping
# ---------------------------------------------------------------------------


def _risk_level(overall: int) -> RiskLevel:
    if overall >= 85:
        return "low"
    if overall >= 70:
        return "medium-low"
    if overall >= 50:
        return "medium"
    if overall >= 30:
        return "high"
    return "critical"


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


def compute_trust_score(
    findings: list[Finding],
    parse: ParseResult,
) -> TrustScore:
    """
    Compute a deterministic, reproducible trust score.

    Weights:
      Security      35%
      Correctness   30%
      Maintainability 20%
      Completeness  15%
    """
    security = _score_security(findings)
    correctness = _score_correctness(parse, findings)
    maintainability = _score_maintainability(parse)
    completeness = _score_completeness(parse)

    overall = round(
        security * 0.35
        + correctness * 0.30
        + maintainability * 0.20
        + completeness * 0.15
    )

    return TrustScore(
        overall=overall,
        dimensions=TrustScoreDimensions(
            security=security,
            correctness=correctness,
            maintainability=maintainability,
            completeness=completeness,
        ),
        risk_level=_risk_level(overall),
    )
