import * as vscode from "vscode";

export interface AIWriteEvent {
  document: vscode.TextDocument;
  /** First line of the inserted block (0-indexed) */
  insertionLine: number;
  /** How many lines were inserted */
  linesAdded: number;
  /** The actual inserted text */
  insertedText: string;
}

type AIWriteHandler = (event: AIWriteEvent) => void;

const AI_LINE_THRESHOLD = 3; // ≥ this many new lines = treat as AI write
const AI_CHAR_THRESHOLD = 80; // or ≥ this many chars in one change

/**
 * Returns true when a document change looks like an AI / Copilot insertion
 * (large block, not single-character typing).
 */
function isLikelyAIWrite(
  changes: readonly vscode.TextDocumentContentChangeEvent[]
): { isAI: boolean; insertionLine: number; linesAdded: number; text: string } {
  if (changes.length === 0) return { isAI: false, insertionLine: 0, linesAdded: 0, text: "" };

  // Sum up total lines added across all changes
  let totalLines = 0;
  let totalChars = 0;
  let firstLine = Infinity;
  let biggestText = "";

  for (const change of changes) {
    const newlines = (change.text.match(/\n/g) || []).length;
    totalLines += newlines;
    totalChars += change.text.length;
    if (change.range.start.line < firstLine) {
      firstLine = change.range.start.line;
    }
    if (change.text.length > biggestText.length) {
      biggestText = change.text;
    }
  }

  const isAI =
    totalLines >= AI_LINE_THRESHOLD || totalChars >= AI_CHAR_THRESHOLD;

  return { isAI, insertionLine: firstLine, linesAdded: totalLines, text: biggestText };
}

export class AIWriteDetector implements vscode.Disposable {
  private handler: AIWriteHandler;
  private normalHandler: (doc: vscode.TextDocument) => void;
  private normalDebounceMs: number;
  private aiDebounceMs: number;

  private timers = new Map<string, NodeJS.Timeout>();
  private registration: vscode.Disposable;

  constructor(options: {
    aiDebounceMs: number;
    normalDebounceMs: number;
    onAIWrite: AIWriteHandler;
    onNormalChange: (doc: vscode.TextDocument) => void;
  }) {
    this.aiDebounceMs = options.aiDebounceMs;
    this.normalDebounceMs = options.normalDebounceMs;
    this.handler = options.onAIWrite;
    this.normalHandler = options.onNormalChange;

    this.registration = vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document.languageId !== "python") return;
      if (event.contentChanges.length === 0) return;

      const key = event.document.uri.toString();
      const existing = this.timers.get(key);
      if (existing) clearTimeout(existing);

      const { isAI, insertionLine, linesAdded, text } = isLikelyAIWrite(
        event.contentChanges
      );

      const debounce = isAI ? this.aiDebounceMs : this.normalDebounceMs;
      const doc = event.document;

      const timer = setTimeout(() => {
        this.timers.delete(key);
        if (isAI) {
          this.handler({ document: doc, insertionLine, linesAdded, insertedText: text });
        } else {
          this.normalHandler(doc);
        }
      }, debounce);

      this.timers.set(key, timer);
    });
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.registration.dispose();
  }
}
