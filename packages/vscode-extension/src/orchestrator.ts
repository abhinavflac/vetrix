import * as vscode from "vscode";
import type { VetrixResult, AnalyzeResponse } from "./types";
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
  private aiInsertionLines = new Map<string, number>();
  /** Track in-flight LLM calls per document to avoid duplication */
  private llmInFlight = new Set<string>();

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

  recordAIInsert(uri: vscode.Uri, insertionLine: number): void {
    this.aiInsertionLines.set(uri.toString(), insertionLine);
  }

  // ─── Main entry point ────────────────────────────────────────────────────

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
      // ── STEP 1: Backend only (~300ms) ─────────────────────────────────
      const backendResponse = await analyzeCode({
        code: document.getText(),
        language: "python",
        filename: document.fileName.split("/").pop() ?? "file.py",
        options: {
          include_alternatives: config.analysis.includeAlternatives,
          max_alternatives: 2,
        },
      });

      // Build partial result (no LLM yet)
      const partialResult: VetrixResult = {
        backendResponse,
        explanation: null,
        alternatives: [],
        llmProvider: "none",
      };

      const key = document.uri.toString();
      this.resultCache.set(key, partialResult);

      // ── STEP 2: Update ALL UI immediately with backend data ───────────
      this.applyToUI(document, partialResult, key);

      this.outputChannel.appendLine(
        `[Vetrix] ⚡ Backend done: ${document.fileName.split("/").pop()} — ` +
          `score=${backendResponse.trust_score.overall} ` +
          `findings=${backendResponse.findings.length} ` +
          `${backendResponse.metadata.duration_ms}ms`
      );

      // ── STEP 3: LLM in background — doesn't block UI ─────────────────
      if (!this.llmInFlight.has(key)) {
        this.llmInFlight.add(key);
        this.runLLMInBackground(document, backendResponse, key, partialResult).catch(
          (err) => this.outputChannel.appendLine(`[Vetrix] LLM error: ${err}`)
        );
      }

      return partialResult;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.outputChannel.appendLine(`[Vetrix] Error: ${msg}`);
      this.statusBar.setError(`Analysis failed: ${msg}`);
      return null;
    }
  }

  // ─── Apply backend result to all UI providers ────────────────────────────

  private applyToUI(
    document: vscode.TextDocument,
    result: VetrixResult,
    key: string
  ): void {
    const config = getConfig();
    const { findings } = result.backendResponse;

    this.diagnostics.update(document, result);
    this.hover.setFindings(document.uri, findings);
    this.codeLens.setResult(document.uri, result);
    this.codeActions.setFindings(document.uri, findings, document.getText());
    this.statusBar.setResult(result);

    const aiBadgeLine = this.aiInsertionLines.get(key);
    this.inlayHints.setResult(document.uri, result, aiBadgeLine);
    this.aiInsertionLines.delete(key);

    const editor = vscode.window.visibleTextEditors.find(
      (e) => e.document.uri.toString() === key
    );
    if (editor && config.ui.showGutterIcons) {
      this.decorations.update(editor, findings);
    }
  }

  // ─── LLM runs async — updates panel when done ────────────────────────────

  private async runLLMInBackground(
    document: vscode.TextDocument,
    backendResponse: AnalyzeResponse,
    key: string,
    partialResult: VetrixResult
  ): Promise<void> {
    try {
      const { explanation, alternatives, provider } = await getLLMAnalysis(
        document.getText(),
        backendResponse.findings
      );

      // Only update if document hasn't changed under us
      if (!this.resultCache.has(key)) return;

      const fullResult: VetrixResult = {
        ...partialResult,
        explanation,
        alternatives,
        llmProvider: provider as VetrixResult["llmProvider"],
      };

      this.resultCache.set(key, fullResult);

      // Update inlay hints and panel with LLM data
      this.inlayHints.setResult(document.uri, fullResult);
      this.codeLens.setResult(document.uri, fullResult);

      // If panel is open, refresh it
      AnalysisPanel.updateIfVisible(fullResult);

      this.outputChannel.appendLine(
        `[Vetrix] 🧠 LLM done: provider=${provider}`
      );
    } finally {
      this.llmInFlight.delete(key);
    }
  }

  // ─── Panel ───────────────────────────────────────────────────────────────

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
    this.llmInFlight.delete(key);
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
