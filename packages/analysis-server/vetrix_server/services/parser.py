"""Python AST parser — extracts structure and complexity metrics."""

from __future__ import annotations

import ast
import hashlib
from dataclasses import dataclass, field


@dataclass
class FunctionInfo:
    name: str
    line_start: int
    line_end: int
    complexity: int
    has_docstring: bool
    has_type_hints: bool
    line_count: int


@dataclass
class ParseResult:
    language: str
    total_lines: int
    code_hash: str
    functions: list[FunctionInfo] = field(default_factory=list)
    imports: list[str] = field(default_factory=list)
    has_bare_except: bool = False
    missing_error_handling_lines: list[int] = field(default_factory=list)


# ---------------------------------------------------------------------------
# Cyclomatic complexity visitor
# ---------------------------------------------------------------------------

_BRANCH_NODES = (
    ast.If,
    ast.For,
    ast.While,
    ast.ExceptHandler,
    ast.With,
    ast.Assert,
    ast.comprehension,
    ast.BoolOp,
    ast.IfExp,
    ast.Match,
    ast.match_case,
)


def _cyclomatic_complexity(func_node: ast.FunctionDef | ast.AsyncFunctionDef) -> int:
    """Count branches inside a function. Starts at 1."""
    complexity = 1
    for node in ast.walk(func_node):
        if isinstance(node, _BRANCH_NODES):
            complexity += 1
    return complexity


# ---------------------------------------------------------------------------
# Risky-call detector (operations that should have error handling)
# ---------------------------------------------------------------------------

_RISKY_CALLS = {
    "open", "requests", "urllib", "http", "socket",
    "subprocess", "os.system", "eval", "exec",
}


def _is_risky_call(node: ast.Call) -> bool:
    if isinstance(node.func, ast.Name):
        return node.func.id in _RISKY_CALLS
    if isinstance(node.func, ast.Attribute):
        return node.func.attr in _RISKY_CALLS
    return False


def _function_has_try(func_node: ast.FunctionDef | ast.AsyncFunctionDef) -> bool:
    for node in ast.walk(func_node):
        if isinstance(node, ast.Try):
            return True
    return False


# ---------------------------------------------------------------------------
# Main parse function
# ---------------------------------------------------------------------------


def parse_python(code: str) -> ParseResult:
    """
    Parse Python source code and return structural metrics.

    Raises:
        SyntaxError: if the code cannot be parsed.
    """
    tree = ast.parse(code)
    lines = code.splitlines()
    total_lines = len(lines)
    code_hash = hashlib.sha256(code.encode()).hexdigest()

    functions: list[FunctionInfo] = []
    imports: list[str] = []
    has_bare_except = False
    missing_error_handling_lines: list[int] = []

    for node in ast.walk(tree):
        # ------------------------------------------------------------------
        # Imports
        # ------------------------------------------------------------------
        if isinstance(node, ast.Import):
            for alias in node.names:
                imports.append(alias.name)
        elif isinstance(node, ast.ImportFrom):
            if node.module:
                imports.append(node.module)

        # ------------------------------------------------------------------
        # Bare except
        # ------------------------------------------------------------------
        elif isinstance(node, ast.ExceptHandler) and node.type is None:
            has_bare_except = True

        # ------------------------------------------------------------------
        # Functions
        # ------------------------------------------------------------------
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            line_start = node.lineno
            line_end = node.end_lineno or line_start
            complexity = _cyclomatic_complexity(node)

            # Docstring check
            has_docstring = (
                isinstance(node.body[0], ast.Expr)
                and isinstance(node.body[0].value, ast.Constant)
                and isinstance(node.body[0].value.value, str)
            ) if node.body else False

            # Type hints check (returns annotation or any arg annotation)
            has_type_hints = node.returns is not None or any(
                arg.annotation is not None
                for arg in (
                    node.args.args
                    + node.args.posonlyargs
                    + node.args.kwonlyargs
                    + ([node.args.vararg] if node.args.vararg else [])
                    + ([node.args.kwarg] if node.args.kwarg else [])
                )
            )

            # Risky calls without try/except
            has_risky = any(
                _is_risky_call(n)
                for n in ast.walk(node)
                if isinstance(n, ast.Call)
            )
            if has_risky and not _function_has_try(node):
                missing_error_handling_lines.append(line_start)

            functions.append(
                FunctionInfo(
                    name=node.name,
                    line_start=line_start,
                    line_end=line_end,
                    complexity=complexity,
                    has_docstring=has_docstring,
                    has_type_hints=has_type_hints,
                    line_count=line_end - line_start + 1,
                )
            )

    return ParseResult(
        language="python",
        total_lines=total_lines,
        code_hash=code_hash,
        functions=functions,
        imports=list(dict.fromkeys(imports)),  # deduplicate, preserve order
        has_bare_except=has_bare_except,
        missing_error_handling_lines=missing_error_handling_lines,
    )


def parse_code(code: str, language: str) -> ParseResult:
    """Entry point — dispatches to language-specific parser."""
    if language == "python":
        return parse_python(code)
    raise NotImplementedError(f"Language not supported in MVP: {language!r}")
