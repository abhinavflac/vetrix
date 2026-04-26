import * as vscode from "vscode";
import type { Finding } from "../types";

/** Code actions are disabled — Copilot's native Fix/Explain handle everything. */
export class CodeActionsProvider implements vscode.Disposable {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  setFindings(_uri: vscode.Uri, _findings: Finding[], _code: string): void {}
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  clearFindings(_uri: vscode.Uri): void {}
  dispose(): void {}
}
