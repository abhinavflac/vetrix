import * as vscode from "vscode";
import type { VetrixResult, RiskLevel } from "../types";
import { getConfig } from "../services/configService";

const RISK_ICONS: Record<RiskLevel, string> = {
  low: "$(shield) ",
  "medium-low": "$(shield) ",
  medium: "$(warning) ",
  high: "$(error) ",
  critical: "$(error) ",
};

const RISK_COLORS: Record<RiskLevel, vscode.ThemeColor> = {
  low: new vscode.ThemeColor("statusBarItem.prominentBackground"),
  "medium-low": new vscode.ThemeColor("statusBarItem.prominentBackground"),
  medium: new vscode.ThemeColor("statusBarItem.warningBackground"),
  high: new vscode.ThemeColor("statusBarItem.errorBackground"),
  critical: new vscode.ThemeColor("statusBarItem.errorBackground"),
};

export class StatusBarItem implements vscode.Disposable {
  private item: vscode.StatusBarItem;

  constructor() {
    this.item = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      100
    );
    this.item.command = "vetrix.openPanel";
    this.item.name = "Vetrix Trust Score";
  }

  show(): void {
    const config = getConfig();
    if (config.ui.showStatusBar) {
      this.item.show();
    }
  }

  hide(): void {
    this.item.hide();
  }

  setAnalyzing(): void {
    this.item.text = "$(loading~spin) Vetrix …";
    this.item.tooltip = "Vetrix is analyzing your code";
    this.item.backgroundColor = undefined;
    this.item.show();
  }

  setResult(result: VetrixResult): void {
    const config = getConfig();
    if (!config.ui.showStatusBar) return;

    const score = result.backendResponse.trust_score.overall;
    const risk = result.backendResponse.trust_score.risk_level;
    const count = result.backendResponse.findings.length;
    const icon = RISK_ICONS[risk];

    this.item.text = `${icon}Vetrix: ${score}/100`;
    this.item.tooltip = new vscode.MarkdownString(
      [
        `**Trust Score: ${score}/100** (${risk})`,
        ``,
        `Security: ${result.backendResponse.trust_score.dimensions.security}`,
        `Correctness: ${result.backendResponse.trust_score.dimensions.correctness}`,
        `Maintainability: ${result.backendResponse.trust_score.dimensions.maintainability}`,
        `Completeness: ${result.backendResponse.trust_score.dimensions.completeness}`,
        ``,
        `${count} finding${count !== 1 ? "s" : ""} — click to open panel`,
      ].join("  \n")
    );
    this.item.backgroundColor = RISK_COLORS[risk];
    this.item.show();
  }

  setError(message: string): void {
    this.item.text = "$(error) Vetrix";
    this.item.tooltip = message;
    this.item.backgroundColor = new vscode.ThemeColor("statusBarItem.errorBackground");
    this.item.show();
  }

  setIdle(): void {
    this.item.text = "$(shield) Vetrix";
    this.item.tooltip = "Vetrix — click to analyze";
    this.item.backgroundColor = undefined;
    this.item.show();
  }

  dispose(): void {
    this.item.dispose();
  }
}
