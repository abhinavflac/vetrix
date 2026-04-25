<div align="center">

# Vetrix

### Don't just trust the AI — *verify it.*

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-blue)](https://python.org)
[![VS Code 1.90+](https://img.shields.io/badge/VS%20Code-1.90%2B-blue)](https://code.visualstudio.com)

</div>

---

## What is Vetrix?

Vetrix is a VS Code extension that **automatically analyzes AI-generated Python code** the moment it appears in your editor. It gives you:

- ⚡ **Instant trust score** (0–100) based on security, correctness, maintainability, and completeness
- 🔴 **Gutter icons** on every risky line
- 💡 **Lightbulb actions** — "Ask Copilot to fix this" pre-filled with context
- 🧠 **LLM explanation** of what the code does and what concerns exist
- 📊 **Full analysis panel** with score breakdown, findings, and alternative implementations
- `✓ 94/100` **inline hints** next to every function definition

No config needed. Install → works.

---

## How It Works

```
You paste / accept AI code
        ↓ (500ms)
Vetrix detects it (large block insertion)
        ↓
Python backend runs AST parser + Bandit
        ↓
Deterministic trust score computed
        ↓
Copilot explains it in plain English
        ↓
Results appear inline — gutter icons, hints, lightbulb
```

**Key design principle:** The trust score is **100% deterministic** — same code always gets the same score. No AI involved in scoring, only in explaining.

---

## Requirements

| Dependency | Purpose |
|---|---|
| VS Code 1.90+ | Extension host |
| GitHub Copilot | LLM explanations (default, free with subscription) |
| Python 3.11+ | Analysis server |
| pip / venv | Install the analysis server |

> **No Copilot?** Set your own OpenAI or Anthropic API key in Vetrix settings — works identically.

---

## Installation

### 1. Install the analysis server

```bash
pip install vetrix-server
vetrix-server
```

Or with a virtual environment (recommended):

```bash
python -m venv ~/.venvs/vetrix
~/.venvs/vetrix/bin/pip install vetrix-server
~/.venvs/vetrix/bin/vetrix-server
```

> The server runs locally on `http://127.0.0.1:8765` — no data leaves your machine unless you configure an external LLM provider.

### 2. Install the VS Code extension

Install from the VS Code Marketplace *(coming soon)*, or manually:

```bash
# Download the latest .vsix from GitHub Releases, then:
code --install-extension vetrix-0.1.0.vsix
```

### 3. Open any Python file

That's it. Vetrix activates automatically on Python files.

---

## Configuration

All settings are under `vetrix.*` in VS Code settings (`Ctrl+,`):

| Setting | Default | Description |
|---|---|---|
| `vetrix.llm.provider` | `auto` | `auto` (Copilot), `openai`, `anthropic`, `none` |
| `vetrix.llm.openai.apiKey` | — | Your OpenAI API key |
| `vetrix.llm.anthropic.apiKey` | — | Your Anthropic API key |
| `vetrix.trigger.onSave` | `true` | Analyze on file save |
| `vetrix.trigger.onChange` | `true` | Analyze while editing (debounced) |
| `vetrix.trigger.onChangeDebounceMs` | `3000` | Debounce delay for typing |
| `vetrix.backend.host` | `http://127.0.0.1:8765` | Analysis server URL |
| `vetrix.backend.pythonPath` | `python3` | Python used to auto-start the server |
| `vetrix.ui.showCodeLens` | `true` | Show trust score above functions |
| `vetrix.ui.showGutterIcons` | `true` | Show severity icons in the gutter |
| `vetrix.ui.showDiagnostics` | `true` | Show findings in the Problems panel |

---

## Trust Score

The score is computed from four dimensions, weighted and combined:

| Dimension | Weight | What it measures |
|---|---|---|
| Security | 35% | Bandit findings — severity × confidence |
| Correctness | 30% | Bare excepts, missing error handling |
| Maintainability | 20% | Cyclomatic complexity, function length, docstrings |
| Completeness | 15% | Type hints, error handling coverage |

| Score | Risk Level |
|---|---|
| 85–100 | 🟢 Low |
| 70–84 | 🟡 Medium-Low |
| 50–69 | 🟠 Medium |
| 30–49 | 🔴 High |
| 0–29 | 🔴 Critical |

---

## Project Structure

```
vetrix/
├── packages/
│   ├── analysis-server/          # Python FastAPI backend
│   │   ├── vetrix_server/
│   │   │   ├── core/             # Config, database
│   │   │   ├── models/           # Pydantic schemas + SQLAlchemy ORM
│   │   │   ├── services/         # Parser, Bandit runner, trust scorer
│   │   │   └── api/routes/       # /analyze, /history, /health
│   │   └── pyproject.toml
│   │
│   └── vscode-extension/         # TypeScript VS Code extension
│       └── src/
│           ├── services/         # Config, backend client, LLM, backend manager
│           ├── providers/        # Diagnostics, hover, CodeLens, decorations, code actions, inlay hints
│           ├── views/            # Status bar, analysis panel (WebView)
│           ├── triggers/         # AI write detector
│           └── extension.ts      # Entry point
│
├── docker-compose.yml
└── README.md
```

---

## Development

### Backend

```bash
cd packages/analysis-server
python -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
vetrix-server
```

### Extension

```bash
cd packages/vscode-extension
npm install
npm run build

# Package
npx @vscode/vsce package --no-dependencies
code --install-extension vetrix-0.1.0.vsix
```

### API

```bash
# Test the analysis endpoint
curl -X POST http://127.0.0.1:8765/api/v1/analyze \
  -H "Content-Type: application/json" \
  -d '{"code": "import hashlib\ndef hash_pw(pw): return hashlib.md5(pw.encode()).hexdigest()", "filename": "auth.py"}'
```

---

## Contributing

Pull requests welcome. For major changes, open an issue first.

## License

MIT © 2026 Vetrix
