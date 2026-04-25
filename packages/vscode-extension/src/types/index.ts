/**
 * Shared TypeScript types — mirrors the Python backend Pydantic schemas.
 * Keep in sync with vetrix_server/models/schemas.py
 */

export type SeverityLevel = "critical" | "high" | "medium" | "low";
export type RiskLevel = "critical" | "high" | "medium" | "medium-low" | "low";
export type FindingSource = "bandit" | "semgrep" | "ast";
export type LLMProvider = "auto" | "openai" | "anthropic" | "none";

// ---------------------------------------------------------------------------
// Backend API types
// ---------------------------------------------------------------------------

export interface Finding {
  id: string;
  rule_id: string;
  severity: SeverityLevel;
  title: string;
  description: string;
  line_start: number;
  line_end: number;
  fix_suggestion: string;
  source: FindingSource;
}

export interface FunctionInfo {
  name: string;
  line_start: number;
  line_end: number;
  complexity: number;
  has_docstring: boolean;
  has_type_hints: boolean;
  line_count: number;
}

export interface ParseInfo {
  functions: FunctionInfo[];
  imports: string[];
  total_lines: number;
  has_bare_except: boolean;
  missing_error_handling_lines: number[];
}

export interface TrustScoreDimensions {
  security: number;
  correctness: number;
  maintainability: number;
  completeness: number;
}

export interface TrustScore {
  overall: number;
  dimensions: TrustScoreDimensions;
  risk_level: RiskLevel;
}

export interface AnalysisMetadata {
  analysis_id: string;
  analyzed_at: string;
  duration_ms: number;
  language: string;
  filename: string;
  code_hash: string;
}

export interface AnalyzeResponse {
  analysis_id: string;
  trust_score: TrustScore;
  findings: Finding[];
  parse_info: ParseInfo;
  metadata: AnalysisMetadata;
}

export interface HistoryEntry {
  analysis_id: string;
  filename: string;
  language: string;
  trust_score_overall: number;
  risk_level: RiskLevel;
  finding_count: number;
  analyzed_at: string;
}

export interface HistoryResponse {
  entries: HistoryEntry[];
  total: number;
  limit: number;
  offset: number;
}

// ---------------------------------------------------------------------------
// LLM layer types (generated inside extension, not from backend)
// ---------------------------------------------------------------------------

export interface LLMExplanation {
  summary: string;
  intent: string;
  concerns: string[];
}

export interface Alternative {
  title: string;
  code: string;
  pros: string[];
  cons: string[];
}

// ---------------------------------------------------------------------------
// Full result — backend response enriched with LLM output
// ---------------------------------------------------------------------------

export interface VetrixResult {
  backendResponse: AnalyzeResponse;
  explanation: LLMExplanation | null;
  alternatives: Alternative[];
  llmProvider: LLMProvider | "vscode-lm";
}

// ---------------------------------------------------------------------------
// Extension config (mirrors contributes.configuration in package.json)
// ---------------------------------------------------------------------------

export interface VetrixConfig {
  enabled: boolean;
  llm: {
    provider: LLMProvider;
    openai: { apiKey: string; model: string };
    anthropic: { apiKey: string; model: string };
  };
  trigger: {
    onSave: boolean;
    onChange: boolean;
    onChangeDebounceMs: number;
    onOpen: boolean;
  };
  backend: {
    autoStart: boolean;
    host: string;
    pythonPath: string;
  };
  ui: {
    showStatusBar: boolean;
    showGutterIcons: boolean;
    showCodeLens: boolean;
    showDiagnostics: boolean;
  };
  analysis: {
    includeAlternatives: boolean;
    minSeverityToShow: SeverityLevel;
  };
  history: {
    enabled: boolean;
  };
}
