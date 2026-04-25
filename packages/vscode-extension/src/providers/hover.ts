import * as vscode from "vscode";
import type { Finding } from "../types";

export class HoverProvider implements vscode.HoverProvider, vscode.Disposable {
  private cache = new Map<string, Finding[]>();
  private registration: vscode.Disposable;

  constructor() {
    this.registration = vscode.languages.registerHoverProvider(
      { language: "python" },
      this
    );
  }

  setFindings(uri: vscode.Uri, findings: Finding[]): void {
    this.cache.set(uri.toString(), findings);
  }

  clearFindings(uri: vscode.Uri): void {
    this.cache.delete(uri.toString());
  }

  provideHover(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.Hover | null {
    const findings = this.cache.get(document.uri.toString());
    if (!findings || findings.length === 0) return null;

    const line = position.line + 1; // convert to 1-indexed
    const matches = findings.filter(
      (f) => line >= f.line_start && line <= f.line_end
    );
    if (matches.length === 0) return null;

    const md = new vscode.MarkdownString("", true);
    md.isTrusted = true;
    md.appendMarkdown("### 🛡️ Vetrix Findings\n\n");

    for (const f of matches) {
      const icon =
        f.severity === "critical" || f.severity === "high"
          ? "🔴"
          : f.severity === "medium"
          ? "🟡"
          : "🔵";
      md.appendMarkdown(
        `${icon} **[${f.rule_id}] ${f.title}** \`${f.severity.toUpperCase()}\`\n\n`
      );
      md.appendMarkdown(`${f.description}\n\n`);
      md.appendMarkdown(`💡 *${f.fix_suggestion}*\n\n`);
      if (matches.indexOf(f) < matches.length - 1) {
        md.appendMarkdown("---\n\n");
      }
    }

    return new vscode.Hover(md);
  }

  dispose(): void {
    this.registration.dispose();
  }
}
