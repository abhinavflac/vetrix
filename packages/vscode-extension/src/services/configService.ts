import * as vscode from "vscode";
import type { VetrixConfig, SeverityLevel, LLMProvider } from "../types";

/**
 * Reads and caches Vetrix settings from VS Code configuration.
 * Call get() to get the current config snapshot.
 */
export function getConfig(): VetrixConfig {
  const cfg = vscode.workspace.getConfiguration("vetrix");

  return {
    enabled: cfg.get<boolean>("enabled", true),
    llm: {
      provider: cfg.get<LLMProvider>("llm.provider", "auto"),
      openai: {
        apiKey: cfg.get<string>("llm.openai.apiKey", ""),
        model: cfg.get<string>("llm.openai.model", "gpt-4o"),
      },
      anthropic: {
        apiKey: cfg.get<string>("llm.anthropic.apiKey", ""),
        model: cfg.get<string>(
          "llm.anthropic.model",
          "claude-3-5-sonnet-20241022"
        ),
      },
    },
    trigger: {
      onSave: cfg.get<boolean>("trigger.onSave", true),
      onChange: cfg.get<boolean>("trigger.onChange", true),
      onChangeDebounceMs: cfg.get<number>("trigger.onChangeDebounceMs", 3000),
      onOpen: cfg.get<boolean>("trigger.onOpen", false),
    },
    backend: {
      autoStart: cfg.get<boolean>("backend.autoStart", true),
      host: cfg.get<string>("backend.host", "http://127.0.0.1:8765"),
      pythonPath: cfg.get<string>("backend.pythonPath", "python3"),
    },
    ui: {
      showStatusBar: cfg.get<boolean>("ui.showStatusBar", true),
      showGutterIcons: cfg.get<boolean>("ui.showGutterIcons", true),
      showCodeLens: cfg.get<boolean>("ui.showCodeLens", true),
      showDiagnostics: cfg.get<boolean>("ui.showDiagnostics", true),
    },
    analysis: {
      includeAlternatives: cfg.get<boolean>("analysis.includeAlternatives", true),
      minSeverityToShow: cfg.get<SeverityLevel>(
        "analysis.minSeverityToShow",
        "low"
      ),
    },
    history: {
      enabled: cfg.get<boolean>("history.enabled", true),
    },
  };
}

/** Watch for config changes and call the callback. */
export function onConfigChange(
  callback: () => void,
  disposables: vscode.Disposable[]
): void {
  disposables.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("vetrix")) {
        callback();
      }
    })
  );
}
