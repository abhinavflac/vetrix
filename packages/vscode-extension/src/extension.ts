import * as vscode from "vscode";
import { Orchestrator } from "./orchestrator";
import { DiagnosticsProvider } from "./providers/diagnostics";
import { HoverProvider } from "./providers/hover";
import { CodeLensProvider } from "./providers/codelens";
import { DecorationsProvider } from "./providers/decorations";
import { CodeActionsProvider } from "./providers/codeActions";
import { InlayHintsProvider } from "./providers/inlayHints";
import { StatusBarItem } from "./views/statusbar";
import { BackendManager } from "./services/backendManager";
import { AIWriteDetector } from "./triggers/aiDetect";
import { getConfig, onConfigChange } from "./services/configService";

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const outputChannel = vscode.window.createOutputChannel("Vetrix");
  outputChannel.appendLine("Vetrix extension activating …");

  // -------------------------------------------------------------------------
  // Create all providers
  // -------------------------------------------------------------------------
  const diagnostics = new DiagnosticsProvider();
  const hover = new HoverProvider();
  const codeLens = new CodeLensProvider();
  const decorations = new DecorationsProvider();
  const codeActions = new CodeActionsProvider();
  const inlayHints = new InlayHintsProvider();
  const statusBar = new StatusBarItem();
  const backend = new BackendManager(outputChannel);

  const orchestrator = new Orchestrator({
    diagnostics,
    hover,
    codeLens,
    decorations,
    codeActions,
    inlayHints,
    statusBar,
    backend,
    outputChannel,
    extensionUri: context.extensionUri,
  });

  context.subscriptions.push(
    diagnostics, hover, codeLens, decorations,
    codeActions, inlayHints, statusBar, orchestrator, outputChannel
  );

  // Start backend
  statusBar.setIdle();
  statusBar.show();
  await backend.start();

  // -------------------------------------------------------------------------
  // Commands
  // -------------------------------------------------------------------------
  context.subscriptions.push(
    vscode.commands.registerCommand("vetrix.analyzeFile", async () => {
      const editor = vscode.window.activeTextEditor;
      if (editor) await orchestrator.analyze(editor.document);
    }),

    vscode.commands.registerCommand("vetrix.analyzeSelection", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.selection.isEmpty) {
        vscode.window.showInformationMessage("Vetrix: Select some code first.");
        return;
      }
      const text = editor.document.getText(editor.selection);
      const pseudo = {
        getText: () => text,
        languageId: editor.document.languageId,
        fileName: editor.document.fileName,
        uri: editor.document.uri,
        lineCount: text.split("\n").length,
        lineAt: editor.document.lineAt.bind(editor.document),
      } as unknown as vscode.TextDocument;
      await orchestrator.analyze(pseudo);
    }),

    vscode.commands.registerCommand("vetrix.openPanel", (uri?: vscode.Uri) => {
      orchestrator.openPanel(uri);
    }),

    vscode.commands.registerCommand("vetrix.clearDiagnostics", () => {
      const editor = vscode.window.activeTextEditor;
      if (editor) orchestrator.clearDocument(editor.document.uri);
      else diagnostics.clear();
      statusBar.setIdle();
    }),

    // Send finding to Copilot Chat panel with pre-filled fix message
    vscode.commands.registerCommand(
      "vetrix.fixWithCopilot",
      async (finding: import("./types").Finding, filename: string, code: string) => {
        const lines = code.split("\n");
        const start = Math.max(0, finding.line_start - 3);
        const end = Math.min(lines.length, finding.line_end + 2);
        const snippet = lines.slice(start, end).join("\n");

        const message = [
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
          `Please rewrite the code to fix this issue and explain what you changed.`,
        ].join("\n");

        await vscode.commands.executeCommand("workbench.action.chat.open", {
          query: message,
        });
      }
    ),

    // Select the flagged range and open Copilot inline chat
    vscode.commands.registerCommand(
      "vetrix.fixInline",
      async (finding: import("./types").Finding, document: vscode.TextDocument) => {
        const editor = vscode.window.visibleTextEditors.find(
          (e) => e.document.uri.toString() === document.uri.toString()
        );
        if (!editor) return;

        const startLine = Math.max(0, finding.line_start - 1);
        const endLine = Math.min(document.lineCount - 1, finding.line_end - 1);
        const endChar = document.lineAt(endLine).text.length;

        // Select the flagged code
        editor.selection = new vscode.Selection(startLine, 0, endLine, endChar);
        editor.revealRange(editor.selection);

        // Open Copilot inline chat — it will use the selection as context
        await vscode.commands.executeCommand("inlineChat.start", {
          message: `Fix: [${finding.rule_id}] ${finding.title}. ${finding.description}. Suggested fix: ${finding.fix_suggestion}`,
        });
      }
    )
  );

  // -------------------------------------------------------------------------
  // AI Write Detector — replaces raw onDidChangeTextDocument
  // -------------------------------------------------------------------------
  const aiDetector = new AIWriteDetector({
    aiDebounceMs: 500,   // fast: AI wrote a block
    normalDebounceMs: getConfig().trigger.onChangeDebounceMs,
    onAIWrite: async (event) => {
      if (!getConfig().trigger.onChange) return;
      // Record the insertion line so the badge appears there
      orchestrator.recordAIInsert(event.document.uri, event.insertionLine);
      outputChannel.appendLine(
        `[Vetrix] AI write detected: +${event.linesAdded} lines at line ${event.insertionLine + 1}`
      );
      await orchestrator.analyze(event.document);
    },
    onNormalChange: async (doc) => {
      if (getConfig().trigger.onChange) {
        await orchestrator.analyze(doc, { silent: true });
      }
    },
  });
  context.subscriptions.push(aiDetector);

  // -------------------------------------------------------------------------
  // Other triggers
  // -------------------------------------------------------------------------

  // On save
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument(async (doc) => {
      if (getConfig().trigger.onSave && doc.languageId === "python") {
        await orchestrator.analyze(doc);
      }
    })
  );

  // On open
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(async (doc) => {
      if (getConfig().trigger.onOpen && doc.languageId === "python") {
        await orchestrator.analyze(doc);
      }
    })
  );

  // On editor switch — re-apply decorations
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (!editor || editor.document.languageId !== "python") return;
      const result = orchestrator.getLatestResult(editor.document.uri);
      if (result && getConfig().ui.showGutterIcons) {
        decorations.update(editor, result.backendResponse.findings);
      }
    })
  );

  // On close
  context.subscriptions.push(
    vscode.workspace.onDidCloseTextDocument((doc) => {
      orchestrator.clearDocument(doc.uri);
    })
  );

  // Config changes
  onConfigChange(() => {
    getConfig().ui.showStatusBar ? statusBar.show() : statusBar.hide();
  }, context.subscriptions);

  // Analyze on activation if onOpen is set
  const active = vscode.window.activeTextEditor?.document;
  if (active && getConfig().trigger.onOpen && active.languageId === "python") {
    await orchestrator.analyze(active);
  }

  outputChannel.appendLine("Vetrix extension ready ✓");
}

export function deactivate(): void {
  // Timers are cleaned up by AIWriteDetector.dispose()
}
