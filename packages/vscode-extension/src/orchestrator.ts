import * as vscode from "vscode";
import type { VetrixResult } from "../types";
import { analyzeCode } from "./services/backendClient";
import { getLLMAnalysis } from "./services/llmService";
import { getConfig } from "./services/configService";
import { DiagnosticsProvider } from "./providers/diagnostics";
import { HoverProvider } from "./providers/hover";
import { CodeLensProvider } from "./providers/codelens";
import { DecorationsProvider } from "./providers/decorations";
import { CodeActionsProvider } from "./providers/codeActions";
import { InlayHintsProvider } from "./providers/inlayHints";
import { StatusBarItem } from "./views/statusbar";
import { AnalysisPanel } from "./views/panel";
import { BackendManager } from "./services/backendManager";

export class Orchestrator implements vscode.Disposable {
  private diagnostics: DiagnosticsProvider;
  private hover: HoverProvider;
  private codeLens: CodeLensProvider;
  private decorations: DecorationsProvider;
  private codeActions: CodeActionsProvider;
  private inlayHints: InlayHintsProvider;
  private statusBar: StatusBarItem;
  private backend: BackendManager;
  private outputChannel: vscode.OutputChannel;
  private extensionUri: vscode.Uri;

  private resultCache = new Map<string, VetrixResult>();
  /** Line of the last AI-written block per document URI */
  private aiInsertionLines = new Map<string, number>();

  constructor(options: {
    diagnostics: DiagnosticsProvider;
    hover: HoverProvider;
    codeLens: CodeLensProvider;
    decorations: DecorationsProvider;
    codeActions: CodeActionsProvider;
    inlayHints: InlayHintsProvider;
    statusBar: StatusBarItem;
    backend: BackendManager;
    outputChannel: vscode.OutputChannel;
    extensionUri: vscode.Uri;
  }) {
    this.diagnostics = options.diagnostics;
    this.hover = options.hover;
    this.codeLens = options.codeLens;
    this.decorations = options.decorations;
    this.codeActions = options.codeActions;
    this.inlayHints = options.inlayHints;
    this.statusBar = options.statusBar;
    this.backend = options.backend;
    this.outputChannel = options.outputChannel;
    this.extensionUri = options.extensionUri;
  }

  /** Called by AIWriteDetector when a big block was inserted */
  recordAIInsert(uri: vscode.Uri, insertionLine: number): void {
    this.aiInsertionLines.set(uri.toString(), insertionLine);
  }

  async analyze(
    document: vscode.TextDocument,
    opts?: { silent?: boolean }
  ): Promise<VetrixResult | null> {
    const config = getConfig();
    if (!config.enabled) return null;
    if (document.languageId !== "python") return null;
    if (!this.backend.isReady) {
      this.statusBar.setError("Analysis server not running");
      return null;
    }

    if (!opts?.silent) this.statusBar.setAnalyzing();

    try {
      // 1. Backend: static analysis + trust score
      const backendResponse = await analyzeCode({
        code: document.getText(),
        language: "python",
        filename: document.fileName.split("/").pop() ?? "file.py",
        options: {
          include_alternatives: config.analysis.includeAlternatives,
          max_alternatives: 2,
        },
      });

      // 2. LLM: explanation + alternatives
      const { explanation, alternatives, provider } = await getLLMAnalysis(
        document.getText(),
        backendResponse.findings
      );

      const result: VetrixResult = {
        backendResponse,
        explanation,
        alternatives,
        llmProvider: provider as VetrixResult["llmProvider"],
      };

      // 3. Cache
      const key = document.uri.toString();
      this.resultCache.set(key, result);

      // 4. Update all UI components
      this.diagnostics.update(document, result);
      this.hover.setFindings(document.uri, backendResponse.findings);
      this.codeLens.setResult(document.uri, result);
      this.codeActions.setFindings(document.uri, backendResponse.findings, document.getText());
      this.statusBar.setResult(result);

      // 5. Inlay hints — pass AI insertion line if present
      const aiBadgeLine = this.aiInsertionLines.get(key);
      this.inlayHints.setResult(document.uri, result, aiBadgeLine);
      this.aiInsertionLines.delete(key); // badge shown once

      // 6. Decorations on active/visible editor
      const editor = vscode.window.visibleTextEditors.find(
        (e) => e.document.uri.toString() === key
      );
      if (editor && config.ui.showGutterIcons) {
        this.decorations.update(editor, backendResponse.findings);
      }

      this.outputChannel.appendLine(
        `[Vetrix] ${document.fileName.split("/").pop()} — ` +
          `score=${backendResponse.trust_score.overall} ` +
          `findings=${backendResponse.findings.length} ` +
          `llm=${provider} ` +
          `${backendResponse.metadata.duration_ms}ms`
      );

      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.outputChannel.appendLine(`[Vetrix] Error: ${msg}`);
      this.statusBar.setError(`Analysis failed: ${msg}`);
      return null;
    }
  }

  openPanel(uri?: vscode.Uri): void {
    const key =
      uri?.toString() ??
      vscode.window.activeTextEditor?.document.uri.toString();
    if (!key) return;
    const result = this.resultCache.get(key);
    if (!result) {
      vscode.window.showInformationMessage(
        "Vetrix: No analysis yet — save the file to trigger analysis."
      );
      return;
    }
    AnalysisPanel.show(result, this.extensionUri);
  }

  getLatestResult(uri: vscode.Uri): VetrixResult | undefined {
    return this.resultCache.get(uri.toString());
  }

  clearDocument(uri: vscode.Uri): void {
    const key = uri.toString();
    this.resultCache.delete(key);
    this.aiInsertionLines.delete(key);
    this.diagnostics.clear(uri);
    this.hover.clearFindings(uri);
    this.codeLens.clearResult(uri);
    this.codeActions.clearFindings(uri);
    this.inlayHints.clearResult(uri);

    const editor = vscode.window.visibleTextEditors.find(
      (e) => e.document.uri.toString() === key
    );
    if (editor) this.decorations.clear(editor);
  }

  dispose(): void {
    this.diagnostics.dispose();
    this.hover.dispose();
    this.codeLens.dispose();
    this.decorations.dispose();
    this.codeActions.dispose();
    this.inlayHints.dispose();
    this.statusBar.dispose();
  }
}
