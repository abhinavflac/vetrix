import * as vscode from "vscode";
import type { VetrixResult } from "../types";

interface HintEntry {
  result: VetrixResult;
  /** Line numbers (0-indexed) of AI-written code to badge */
  aiBadgeLine?: number;
}

export class InlayHintsProvider
  implements vscode.InlayHintsProvider, vscode.Disposable
{
  private _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeInlayHints = this._onDidChange.event;

  private cache = new Map<string, HintEntry>();
  private registration: vscode.Disposable;

  constructor() {
    this.registration = vscode.languages.registerInlayHintsProvider(
      { language: "python" },
      this
    );
  }

  setResult(uri: vscode.Uri, result: VetrixResult, aiBadgeLine?: number): void {
    this.cache.set(uri.toString(), { result, aiBadgeLine });
    this._onDidChange.fire();
  }

  clearResult(uri: vscode.Uri): void {
    this.cache.delete(uri.toString());
    this._onDidChange.fire();
  }

  provideInlayHints(
    document: vscode.TextDocument,
    range: vscode.Range
  ): vscode.InlayHint[] {
    const entry = this.cache.get(document.uri.toString());
    if (!entry) return [];

    const { result, aiBadgeLine } = entry;
    const { trust_score, findings, parse_info } = result.backendResponse;
    const hints: vscode.InlayHint[] = [];

    // -----------------------------------------------------------------------
    // 1. ⚡ AI write badge — shown at the insertion point
    // -----------------------------------------------------------------------
    if (aiBadgeLine !== undefined) {
      const lineIdx = Math.min(aiBadgeLine, document.lineCount - 1);
      const lineLen = document.lineAt(lineIdx).text.length;
      const color =
        trust_score.overall >= 85
          ? new vscode.ThemeColor("charts.green")
          : trust_score.overall >= 70
          ? new vscode.ThemeColor("charts.yellow")
          : new vscode.ThemeColor("charts.red");

      const badge = new vscode.InlayHint(
        new vscode.Position(lineIdx, lineLen),
        [
          {
            value: `  ⚡ Vetrix: ${trust_score.overall}/100`,
            tooltip: new vscode.MarkdownString(
              `**AI Code Analysis**\n\nTrust Score: **${trust_score.overall}/100** (${trust_score.risk_level})\n\nFindings: ${findings.length}`
            ),
          } as vscode.InlayHintLabelPart,
        ],
        vscode.InlayHintKind.Type
      );
      hints.push(badge);
    }

    // -----------------------------------------------------------------------
    // 2. Per-function trust indicator — shown after "def functionName(...):"
    // -----------------------------------------------------------------------
    for (const fn of parse_info.functions) {
      const lineIdx = fn.line_start - 1;
      if (lineIdx < range.start.line || lineIdx > range.end.line) continue;

      const line = document.lineAt(lineIdx);
      const fnFindings = findings.filter(
        (f) => f.line_start >= fn.line_start && f.line_start <= fn.line_end
      );

      const icon =
        trust_score.overall >= 85 ? "✓" : trust_score.overall >= 70 ? "⚠" : "✕";
      const issueText =
        fnFindings.length > 0 ? ` · ${fnFindings.length} issue${fnFindings.length !== 1 ? "s" : ""}` : "";

      const label = `  ${icon} ${trust_score.overall}/100${issueText}`;

      const hint = new vscode.InlayHint(
        new vscode.Position(lineIdx, line.text.length),
        label,
        vscode.InlayHintKind.Parameter
      );
      hint.paddingLeft = true;
      hint.tooltip = new vscode.MarkdownString(
        `**${fn.name}** — Trust ${trust_score.overall}/100\n\nComplexity: ${fn.complexity} | ` +
          `Docstring: ${fn.has_docstring ? "✓" : "✗"} | ` +
          `Type hints: ${fn.has_type_hints ? "✓" : "✗"}` +
          (fnFindings.length > 0
            ? `\n\n${fnFindings.map((f) => `- **${f.rule_id}**: ${f.title}`).join("\n")}`
            : "")
      );

      hints.push(hint);
    }

    return hints;
  }

  dispose(): void {
    this._onDidChange.dispose();
    this.registration.dispose();
  }
}
