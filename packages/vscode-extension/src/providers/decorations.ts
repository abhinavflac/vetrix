import * as vscode from "vscode";
import type { Finding, SeverityLevel } from "../types";

// SVG circles for gutter icons — colored by severity
const GUTTER_SVG: Record<SeverityLevel, string> = {
  critical: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#f14c4c"/><text x="8" y="12.5" font-size="11" font-weight="bold" text-anchor="middle" fill="white">!</text></svg>`,
  high: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#f14c4c"/><text x="8" y="12.5" font-size="11" font-weight="bold" text-anchor="middle" fill="white">!</text></svg>`,
  medium: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#cca700"/><text x="8" y="12.5" font-size="11" font-weight="bold" text-anchor="middle" fill="white">!</text></svg>`,
  low: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#3794ff"/><text x="8" y="12.5" font-size="11" font-weight="bold" text-anchor="middle" fill="white">i</text></svg>`,
};

const BORDER_COLOR: Record<SeverityLevel, string> = {
  critical: "#f14c4c",
  high: "#f14c4c",
  medium: "#cca700",
  low: "#3794ff",
};

const BG_COLOR: Record<SeverityLevel, string> = {
  critical: "#f14c4c18",
  high: "#f14c4c12",
  medium: "#cca70012",
  low: "#3794ff10",
};

function svgUri(svg: string): vscode.Uri {
  return vscode.Uri.parse(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`);
}

function makeDecorationType(severity: SeverityLevel): vscode.TextEditorDecorationType {
  return vscode.window.createTextEditorDecorationType({
    gutterIconPath: svgUri(GUTTER_SVG[severity]),
    gutterIconSize: "contain",
    backgroundColor: BG_COLOR[severity],
    borderWidth: "0 0 1px 0",
    borderStyle: "dashed",
    borderColor: BORDER_COLOR[severity],
    overviewRulerColor: BORDER_COLOR[severity],
    overviewRulerLane: vscode.OverviewRulerLane.Right,
  });
}

// One decoration type per severity (created once, reused)
const decorationTypes: Record<SeverityLevel, vscode.TextEditorDecorationType> = {
  critical: makeDecorationType("critical"),
  high: makeDecorationType("high"),
  medium: makeDecorationType("medium"),
  low: makeDecorationType("low"),
};

export class DecorationsProvider implements vscode.Disposable {
  update(editor: vscode.TextEditor, findings: Finding[]): void {
    const buckets: Record<SeverityLevel, vscode.DecorationOptions[]> = {
      critical: [],
      high: [],
      medium: [],
      low: [],
    };

    for (const f of findings) {
      const lineIndex = Math.max(0, f.line_start - 1);
      const lineEnd = Math.max(lineIndex, f.line_end - 1);
      const lineText = editor.document.lineAt(
        Math.min(lineIndex, editor.document.lineCount - 1)
      );
      const range = new vscode.Range(
        lineIndex,
        lineText.firstNonWhitespaceCharacterIndex,
        lineEnd,
        lineText.text.length
      );
      buckets[f.severity].push({
        range,
        hoverMessage: new vscode.MarkdownString(
          `**[${f.rule_id}] ${f.title}**\n\n${f.description}\n\n💡 ${f.fix_suggestion}`
        ),
      });
    }

    for (const sev of Object.keys(buckets) as SeverityLevel[]) {
      editor.setDecorations(decorationTypes[sev], buckets[sev]);
    }
  }

  clear(editor: vscode.TextEditor): void {
    for (const type of Object.values(decorationTypes)) {
      editor.setDecorations(type, []);
    }
  }

  dispose(): void {
    for (const type of Object.values(decorationTypes)) {
      type.dispose();
    }
  }
}
