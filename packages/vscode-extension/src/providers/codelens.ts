import * as vscode from "vscode";
import type { VetrixResult } from "../types";
import { getConfig } from "../services/configService";

export class CodeLensProvider
  implements vscode.CodeLensProvider, vscode.Disposable
{
  private _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this._onDidChange.event;

  private cache = new Map<string, VetrixResult>();
  private registration: vscode.Disposable;

  constructor() {
    this.registration = vscode.languages.registerCodeLensProvider(
      { language: "python" },
      this
    );
  }

  setResult(uri: vscode.Uri, result: VetrixResult): void {
    this.cache.set(uri.toString(), result);
    this._onDidChange.fire();
  }

  clearResult(uri: vscode.Uri): void {
    this.cache.delete(uri.toString());
    this._onDidChange.fire();
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    if (!getConfig().ui.showCodeLens) return [];

    const result = this.cache.get(document.uri.toString());
    if (!result) return [];

    const { trust_score, findings, parse_info } = result.backendResponse;
    const lenses: vscode.CodeLens[] = [];

    for (const fn of parse_info.functions) {
      const lineIndex = fn.line_start - 1;
      const range = new vscode.Range(lineIndex, 0, lineIndex, 0);

      const fnFindings = findings.filter(
        (f) => f.line_start >= fn.line_start && f.line_start <= fn.line_end
      );

      const scoreIcon =
        trust_score.overall >= 85
          ? "$(shield)"
          : trust_score.overall >= 70
          ? "$(warning)"
          : "$(error)";

      const findingText =
        fnFindings.length > 0
          ? ` · ${fnFindings.length} issue${fnFindings.length !== 1 ? "s" : ""}`
          : "";

      const label = `${scoreIcon} Vetrix: ${trust_score.overall}/100 (${trust_score.risk_level})${findingText} — view analysis`;

      lenses.push(
        new vscode.CodeLens(range, {
          title: label,
          command: "vetrix.openPanel",
          tooltip: "Open Vetrix full analysis panel",
          arguments: [document.uri],
        })
      );
    }

    return lenses;
  }

  dispose(): void {
    this._onDidChange.dispose();
    this.registration.dispose();
  }
}
