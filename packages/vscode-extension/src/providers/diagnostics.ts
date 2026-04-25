import * as vscode from "vscode";
import type { VetrixResult, Finding, SeverityLevel } from "../types";
import { getConfig } from "../services/configService";

const SEVERITY_ORDER: Record<SeverityLevel, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

function toVSCodeSeverity(severity: SeverityLevel): vscode.DiagnosticSeverity {
  switch (severity) {
    case "critical":
    case "high":
      return vscode.DiagnosticSeverity.Error;
    case "medium":
      return vscode.DiagnosticSeverity.Warning;
    case "low":
      return vscode.DiagnosticSeverity.Information;
  }
}

function severityAboveMin(severity: SeverityLevel, min: SeverityLevel): boolean {
  return SEVERITY_ORDER[severity] >= SEVERITY_ORDER[min];
}

export class DiagnosticsProvider implements vscode.Disposable {
  private collection: vscode.DiagnosticCollection;

  constructor() {
    this.collection = vscode.languages.createDiagnosticCollection("vetrix");
  }

  update(document: vscode.TextDocument, result: VetrixResult): void {
    const config = getConfig();
    if (!config.ui.showDiagnostics) {
      this.collection.delete(document.uri);
      return;
    }

    const min = config.analysis.minSeverityToShow;
    const diagnostics: vscode.Diagnostic[] = [];

    for (const finding of result.backendResponse.findings) {
      if (!severityAboveMin(finding.severity, min)) continue;

      const lineIndex = Math.max(0, finding.line_start - 1);
      const lineEnd = Math.max(lineIndex, finding.line_end - 1);
      const textLine = document.lineAt(Math.min(lineIndex, document.lineCount - 1));

      const range = new vscode.Range(
        lineIndex,
        textLine.firstNonWhitespaceCharacterIndex,
        lineEnd,
        textLine.text.length
      );

      const diag = new vscode.Diagnostic(
        range,
        `[${finding.rule_id}] ${finding.title} — ${finding.fix_suggestion}`,
        toVSCodeSeverity(finding.severity)
      );
      diag.source = `Vetrix (${finding.source})`;
      diag.code = finding.rule_id;
      diagnostics.push(diag);
    }

    this.collection.set(document.uri, diagnostics);
  }

  clear(uri?: vscode.Uri): void {
    if (uri) {
      this.collection.delete(uri);
    } else {
      this.collection.clear();
    }
  }

  dispose(): void {
    this.collection.dispose();
  }
}
