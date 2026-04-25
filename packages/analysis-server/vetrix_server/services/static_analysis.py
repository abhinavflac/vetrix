"""Bandit-based static analysis — runs against a named temp file."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import sys
import tempfile
from pathlib import Path

from vetrix_server.models.schemas import Finding, SeverityLevel

logger = logging.getLogger(__name__)

# Resolve bandit from the same Python env that's running this server.
# Avoids "bandit not found" when the venv isn't activated in the shell.
_BANDIT_BIN = str(Path(sys.executable).parent / "bandit")

_BANDIT_SEVERITY_MAP: dict[str, SeverityLevel] = {
    "HIGH": "high",
    "MEDIUM": "medium",
    "LOW": "low",
}


def _resolve_severity(severity: str, confidence: str) -> SeverityLevel:
    if severity == "HIGH" and confidence == "HIGH":
        return "critical"
    return _BANDIT_SEVERITY_MAP.get(severity, "low")


async def run_bandit(code: str) -> list[Finding]:
    """
    Write code to a named .py temp file so Bandit recognises it as Python,
    then run Bandit and return normalised Finding objects.
    """
    with tempfile.NamedTemporaryFile(
        mode="w", suffix=".py", delete=False, encoding="utf-8"
    ) as f:
        f.write(code)
        tmp_path = f.name

    try:
        proc = await asyncio.create_subprocess_exec(
            _BANDIT_BIN,
            "-f", "json",
            "-ll",       # report LOW severity and above
            tmp_path,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=30)
    except FileNotFoundError:
        logger.warning("Bandit not found at %s — skipping static analysis", _BANDIT_BIN)
        return []
    except asyncio.TimeoutError:
        logger.warning("Bandit timed out")
        return []
    finally:
        os.unlink(tmp_path)

    raw = stdout.decode(errors="replace").strip()
    logger.debug("Bandit raw output: %s", raw[:500])

    if not raw:
        logger.debug("Bandit stderr: %s", stderr.decode(errors="replace")[:200])
        return []

    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        logger.warning("Could not parse Bandit JSON output: %r", raw[:200])
        return []

    findings: list[Finding] = []
    for result in data.get("results", []):
        severity = _resolve_severity(
            result.get("issue_severity", "LOW"),
            result.get("issue_confidence", "LOW"),
        )
        findings.append(
            Finding(
                rule_id=result.get("test_id", "B000"),
                severity=severity,
                title=result.get("test_name", "Unknown issue"),
                description=result.get("issue_text", ""),
                line_start=result.get("line_number", 0),
                line_end=result.get("line_range", [result.get("line_number", 0)])[-1],
                fix_suggestion=result.get("more_info", "See Bandit documentation."),
                source="bandit",
            )
        )

    logger.info("Bandit found %d issues", len(findings))
    return findings


async def run_static_analysis(code: str, language: str) -> list[Finding]:
    """Dispatch to the correct analyser(s) for the given language."""
    if language == "python":
        return await run_bandit(code)
    return []
