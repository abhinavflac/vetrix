import * as vscode from "vscode";
import type { VetrixResult, RiskLevel, SeverityLevel } from "../types";

const SCORE_COLOR: Record<RiskLevel, string> = {
  low: "#4ec94e",
  "medium-low": "#89d185",
  medium: "#cca700",
  high: "#f14c4c",
  critical: "#f14c4c",
};

const SEV_BADGE: Record<SeverityLevel, string> = {
  critical: `<span class="badge critical">CRITICAL</span>`,
  high: `<span class="badge high">HIGH</span>`,
  medium: `<span class="badge medium">MEDIUM</span>`,
  low: `<span class="badge low">LOW</span>`,
};

function scoreArc(score: number, color: string): string {
  // SVG arc for the score gauge
  const r = 54;
  const cx = 70;
  const cy = 70;
  const full = 2 * Math.PI * r;
  const dash = (score / 100) * full;
  return `
    <svg width="140" height="140" viewBox="0 0 140 140">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#2a2a2a" stroke-width="12"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="12"
        stroke-dasharray="${dash} ${full}" stroke-dashoffset="${full / 4}"
        stroke-linecap="round" transform="rotate(-90 ${cx} ${cy})"/>
      <text x="${cx}" y="${cy + 8}" text-anchor="middle" font-size="28" font-weight="bold" fill="${color}">${score}</text>
      <text x="${cx}" y="${cy + 26}" text-anchor="middle" font-size="11" fill="#888">/100</text>
    </svg>`;
}

function dimBar(label: string, value: number): string {
  const color =
    value >= 85 ? "#4ec94e" : value >= 70 ? "#cca700" : "#f14c4c";
  return `
    <div class="dim-row">
      <span class="dim-label">${label}</span>
      <div class="dim-bar-wrap">
        <div class="dim-bar" style="width:${value}%;background:${color}"></div>
      </div>
      <span class="dim-value">${value}</span>
    </div>`;
}

function renderResult(result: VetrixResult): string {
  const { trust_score, findings, parse_info, metadata } = result.backendResponse;
  const { explanation, alternatives, llmProvider } = result;
  const color = SCORE_COLOR[trust_score.risk_level];

  const findingsHtml =
    findings.length === 0
      ? `<p class="no-findings">✅ No issues found</p>`
      : findings
          .map(
            (f) => `
          <div class="finding ${f.severity}">
            <div class="finding-header">
              ${SEV_BADGE[f.severity]}
              <span class="finding-rule">${f.rule_id}</span>
              <span class="finding-title">${f.title}</span>
              <span class="finding-line">Line ${f.line_start}</span>
            </div>
            <p class="finding-desc">${f.description}</p>
            <div class="fix-box">💡 ${f.fix_suggestion}</div>
          </div>`
          )
          .join("");

  const explanationHtml = explanation
    ? `
      <section class="section">
        <h2>🧠 Explanation <span class="provider-tag">${llmProvider}</span></h2>
        <p>${explanation.summary}</p>
        ${explanation.intent ? `<p class="intent"><em>Intent: ${explanation.intent}</em></p>` : ""}
        ${
          explanation.concerns.length > 0
            ? `<div class="concerns">
                <strong>Additional concerns:</strong>
                <ul>${explanation.concerns.map((c) => `<li>${c}</li>`).join("")}</ul>
               </div>`
            : ""
        }
      </section>`
    : `<section class="section"><h2>🧠 Explanation</h2><p class="muted">No LLM provider configured. Set up Copilot or add an API key in settings.</p></section>`;

  const alternativesHtml =
    alternatives.length > 0
      ? `
      <section class="section">
        <h2>🔄 Alternatives</h2>
        ${alternatives
          .map(
            (alt) => `
          <div class="alt-card">
            <h3>${alt.title}</h3>
            <pre><code>${escapeHtml(alt.code)}</code></pre>
            <div class="alt-meta">
              <div class="pros"><strong>✅ Pros</strong><ul>${alt.pros.map((p) => `<li>${p}</li>`).join("")}</ul></div>
              <div class="cons"><strong>⚠️ Cons</strong><ul>${alt.cons.map((c) => `<li>${c}</li>`).join("")}</ul></div>
            </div>
          </div>`
          )
          .join("")}
      </section>`
      : "";

  return `
    <div class="header">
      <div class="score-wrap">
        ${scoreArc(trust_score.overall, color)}
        <div class="risk-badge" style="color:${color}">${trust_score.risk_level.toUpperCase()}</div>
      </div>
      <div class="header-meta">
        <h1>Vetrix Analysis</h1>
        <p class="filename">📄 ${metadata.filename}</p>
        <p class="meta-row">⏱ ${metadata.duration_ms}ms &nbsp;·&nbsp; ${metadata.analyzed_at.split("T")[0]}</p>
        <p class="meta-row">🔤 ${parse_info.total_lines} lines &nbsp;·&nbsp; ${parse_info.functions.length} functions</p>
      </div>
    </div>

    <section class="section">
      <h2>📊 Score Breakdown</h2>
      <div class="dims">
        ${dimBar("Security", trust_score.dimensions.security)}
        ${dimBar("Correctness", trust_score.dimensions.correctness)}
        ${dimBar("Maintainability", trust_score.dimensions.maintainability)}
        ${dimBar("Completeness", trust_score.dimensions.completeness)}
      </div>
    </section>

    <section class="section">
      <h2>⚠️ Findings <span class="count">${findings.length}</span></h2>
      ${findingsHtml}
    </section>

    ${explanationHtml}
    ${alternativesHtml}
  `;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function getStyles(): string {
  return `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: var(--vscode-font-family, -apple-system, sans-serif);
      font-size: 13px;
      color: var(--vscode-foreground);
      background: var(--vscode-editor-background);
      padding: 20px;
      line-height: 1.6;
    }
    h1 { font-size: 20px; margin-bottom: 4px; }
    h2 { font-size: 14px; font-weight: 600; margin-bottom: 12px; color: var(--vscode-foreground); display: flex; align-items: center; gap: 8px; }
    h3 { font-size: 13px; font-weight: 600; margin-bottom: 8px; }
    .header { display: flex; align-items: flex-start; gap: 20px; margin-bottom: 24px; padding-bottom: 20px; border-bottom: 1px solid var(--vscode-panel-border, #333); }
    .score-wrap { display: flex; flex-direction: column; align-items: center; gap: 4px; }
    .risk-badge { font-size: 11px; font-weight: 700; letter-spacing: 1px; }
    .header-meta { padding-top: 8px; }
    .filename { color: var(--vscode-descriptionForeground); margin: 4px 0; }
    .meta-row { color: var(--vscode-descriptionForeground); font-size: 11px; margin-top: 2px; }
    .section { margin-bottom: 24px; }
    .dims { display: flex; flex-direction: column; gap: 8px; }
    .dim-row { display: flex; align-items: center; gap: 10px; }
    .dim-label { width: 110px; font-size: 12px; color: var(--vscode-descriptionForeground); }
    .dim-bar-wrap { flex: 1; background: #2a2a2a; border-radius: 4px; height: 6px; overflow: hidden; }
    .dim-bar { height: 100%; border-radius: 4px; transition: width 0.4s ease; }
    .dim-value { width: 30px; text-align: right; font-size: 12px; font-weight: 600; }
    .finding { border-left: 3px solid; padding: 10px 12px; margin-bottom: 8px; border-radius: 0 6px 6px 0; background: var(--vscode-editor-inactiveSelectionBackground, #2a2a2a); }
    .finding.critical, .finding.high { border-color: #f14c4c; }
    .finding.medium { border-color: #cca700; }
    .finding.low { border-color: #3794ff; }
    .finding-header { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; flex-wrap: wrap; }
    .finding-title { font-weight: 600; flex: 1; }
    .finding-rule { font-family: var(--vscode-editor-font-family, monospace); font-size: 11px; color: var(--vscode-descriptionForeground); }
    .finding-line { font-size: 11px; color: var(--vscode-descriptionForeground); margin-left: auto; }
    .finding-desc { color: var(--vscode-descriptionForeground); margin-bottom: 8px; font-size: 12px; }
    .fix-box { background: var(--vscode-textBlockQuote-background, #1e1e1e); border-left: 2px solid #4ec94e; padding: 6px 10px; font-size: 12px; border-radius: 0 4px 4px 0; }
    .badge { font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 3px; letter-spacing: 0.5px; }
    .badge.critical, .badge.high { background: #f14c4c22; color: #f14c4c; border: 1px solid #f14c4c44; }
    .badge.medium { background: #cca70022; color: #cca700; border: 1px solid #cca70044; }
    .badge.low { background: #3794ff22; color: #3794ff; border: 1px solid #3794ff44; }
    .no-findings { color: #4ec94e; }
    .muted { color: var(--vscode-descriptionForeground); }
    .count { background: var(--vscode-badge-background, #4d4d4d); color: var(--vscode-badge-foreground, #fff); font-size: 11px; padding: 1px 7px; border-radius: 10px; font-weight: 600; }
    .provider-tag { background: #3794ff22; color: #3794ff; font-size: 10px; padding: 1px 6px; border-radius: 3px; border: 1px solid #3794ff44; font-weight: normal; }
    .intent { margin-top: 8px; color: var(--vscode-descriptionForeground); }
    .concerns { margin-top: 10px; }
    .concerns ul { margin-top: 4px; padding-left: 18px; }
    .alt-card { background: var(--vscode-editor-inactiveSelectionBackground, #2a2a2a); border-radius: 6px; padding: 14px; margin-bottom: 12px; }
    .alt-card pre { background: var(--vscode-textBlockQuote-background, #1e1e1e); padding: 10px; border-radius: 4px; overflow-x: auto; font-size: 12px; margin: 8px 0 12px; }
    .alt-meta { display: flex; gap: 16px; }
    .pros, .cons { flex: 1; font-size: 12px; }
    .pros ul, .cons ul { padding-left: 16px; margin-top: 4px; }
  `;
}

export class AnalysisPanel {
  private static currentPanel: AnalysisPanel | undefined;
  private panel: vscode.WebviewPanel;
  private disposables: vscode.Disposable[] = [];

  private constructor(panel: vscode.WebviewPanel) {
    this.panel = panel;
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
  }

  static updateIfVisible(result: VetrixResult): void {
    if (AnalysisPanel.currentPanel) {
      AnalysisPanel.currentPanel.update(result);
    }
  }

  static show(result: VetrixResult, extensionUri: vscode.Uri): AnalysisPanel {
    if (AnalysisPanel.currentPanel) {
      AnalysisPanel.currentPanel.panel.reveal(vscode.ViewColumn.Beside);
      AnalysisPanel.currentPanel.update(result);
      return AnalysisPanel.currentPanel;
    }

    const panel = vscode.window.createWebviewPanel(
      "vetrixAnalysis",
      "Vetrix Analysis",
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
      }
    );

    AnalysisPanel.currentPanel = new AnalysisPanel(panel);
    AnalysisPanel.currentPanel.update(result);
    return AnalysisPanel.currentPanel;
  }

  update(result: VetrixResult): void {
    const score = result.backendResponse.trust_score.overall;
    const risk = result.backendResponse.trust_score.risk_level;
    this.panel.title = `Vetrix: ${score}/100 (${risk})`;
    this.panel.webview.html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1.0"/>
  <title>Vetrix Analysis</title>
  <style>${getStyles()}</style>
</head>
<body>
  ${renderResult(result)}
</body>
</html>`;
  }

  dispose(): void {
    AnalysisPanel.currentPanel = undefined;
    this.panel.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }
}
