import * as vscode from "vscode";
import type { Finding, VetrixResult } from "../types";

const VETRIX_QUICKFIX = vscode.CodeActionKind.QuickFix.append("vetrix");
const VETRIX_INFO = vscode.CodeActionKind.Empty.append("vetrix.info");

function buildCopilotMessage(finding: Finding, filename: string, code: string): string {
  // Extract the relevant lines for context
  const lines = code.split("\n");
  const start = Math.max(0, finding.line_start - 3);
  const end = Math.min(lines.length, finding.line_end + 2);
  const snippet = lines.slice(start, end).join("\n");

  return [
    `Fix the following security issue in \`${filename}\`:`,
    ``,
    `**Issue:** [${finding.rule_id}] ${finding.title} (${finding.severity.toUpperCase()})`,
    `**Line ${finding.line_start}:** ${finding.description}`,
    `**Suggested fix:** ${finding.fix_suggestion}`,
    ``,
    `\`\`\`python`,
    snippet,
    `\`\`\``,
    ``,
    `Please rewrite the relevant code to fix this issue, explaining what you changed and why.`,
  ].join("\n");
}

export class CodeActionsProvider
  implements vscode.CodeActionProvider, vscode.Disposable
{
  private cache = new Map<string, { findings: Finding[]; code: string }>();
  private registration: vscode.Disposable;

  static readonly metadata: vscode.CodeActionProviderMetadata = {
    providedCodeActionKinds: [VETRIX_QUICKFIX, VETRIX_INFO],
  };

  constructor() {
    this.registration = vscode.languages.registerCodeActionsProvider(
      { language: "python" },
      this,
      CodeActionsProvider.metadata
    );
  }

  setFindings(uri: vscode.Uri, findings: Finding[], code: string): void {
    this.cache.set(uri.toString(), { findings, code });
  }

  clearFindings(uri: vscode.Uri): void {
    this.cache.delete(uri.toString());
  }

  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range | vscode.Selection
  ): vscode.CodeAction[] {
    const entry = this.cache.get(document.uri.toString());
    if (!entry || entry.findings.length === 0) return [];

    const cursorLine = range.start.line + 1; // 1-indexed
    const matches = entry.findings.filter(
      (f) => cursorLine >= f.line_start && cursorLine <= f.line_end
    );
    if (matches.length === 0) return [];

    const actions: vscode.CodeAction[] = [];
    const filename = document.fileName.split("/").pop() ?? "file.py";

    for (const f of matches) {
      const sevIcon =
        f.severity === "critical" || f.severity === "high"
          ? "$(error)"
          : f.severity === "medium"
          ? "$(warning)"
          : "$(info)";

      // --- 1. Info: what is the issue ---
      const infoAction = new vscode.CodeAction(
        `${sevIcon} [${f.rule_id}] ${f.title} (${f.severity.toUpperCase()})`,
        VETRIX_INFO
      );
      infoAction.isPreferred = false;
      infoAction.command = {
        command: "vetrix.openPanel",
        title: "Open Vetrix Analysis",
      };
      actions.push(infoAction);

      // --- 2. Fix with Copilot Chat ---
      const copilotChatAction = new vscode.CodeAction(
        "$(copilot) Ask Copilot to fix this",
        VETRIX_QUICKFIX
      );
      copilotChatAction.isPreferred =
        f.severity === "critical" || f.severity === "high";
      copilotChatAction.command = {
        command: "vetrix.fixWithCopilot",
        title: "Fix with Copilot",
        arguments: [f, filename, entry.code],
      };
      actions.push(copilotChatAction);

      // --- 3. Fix inline with Copilot inline chat ---
      const inlineAction = new vscode.CodeAction(
        "$(sparkle) Fix here (Copilot inline)",
        VETRIX_QUICKFIX
      );
      inlineAction.command = {
        command: "vetrix.fixInline",
        title: "Fix inline with Copilot",
        arguments: [f, document],
      };
      actions.push(inlineAction);

      // --- 4. Open docs ---
      if (f.fix_suggestion.startsWith("http")) {
        const docsAction = new vscode.CodeAction(
          "$(link-external) View Bandit rule documentation",
          VETRIX_INFO
        );
        docsAction.command = {
          command: "vscode.open",
          title: "Open docs",
          arguments: [vscode.Uri.parse(f.fix_suggestion)],
        };
        actions.push(docsAction);
      }
    }

    // --- Open full panel ---
    const panelAction = new vscode.CodeAction(
      "$(graph) Open Vetrix full analysis",
      VETRIX_INFO
    );
    panelAction.command = {
      command: "vetrix.openPanel",
      title: "Open Vetrix Analysis Panel",
    };
    actions.push(panelAction);

    return actions;
  }

  dispose(): void {
    this.registration.dispose();
  }
}
