import * as vscode from "vscode";
import type { Finding, LLMExplanation, Alternative } from "../types";
import { getConfig } from "./configService";

const SYSTEM_PROMPT = `You are Vetrix, a code analysis assistant. 
Analyze the provided Python code and return ONLY a JSON object (no markdown, no extra text) with:
{
  "explanation": {
    "summary": "one paragraph describing what this code does",
    "intent": "why this approach was likely chosen",
    "concerns": ["array of concerns NOT already listed in static findings"]
  },
  "alternatives": [
    {
      "title": "Alternative name",
      "code": "the alternative code",
      "pros": ["list of advantages"],
      "cons": ["list of disadvantages"]
    }
  ]
}`;

function buildUserMessage(code: string, findings: Finding[], includeAlternatives: boolean): string {
  const findingsSummary = findings.length > 0
    ? findings.map(f => `- [${f.severity.toUpperCase()}] ${f.title} (line ${f.line_start})`).join("\n")
    : "None";

  return [
    "Code to analyze:",
    "```python",
    code,
    "```",
    "",
    "Static analysis findings already detected (do not repeat these):",
    findingsSummary,
    "",
    includeAlternatives
      ? "Provide up to 2 alternative implementations."
      : "Do NOT provide alternatives (alternatives: []).",
  ].join("\n");
}

function parseJSON(raw: string): { explanation: LLMExplanation; alternatives: Alternative[] } | null {
  try {
    // Strip markdown fences if model wraps in ```json
    const cleaned = raw.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "").trim();
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// VS Code LM API (Copilot)
// ---------------------------------------------------------------------------

async function callVSCodeLM(
  code: string,
  findings: Finding[],
  includeAlternatives: boolean
): Promise<{ explanation: LLMExplanation; alternatives: Alternative[] } | null> {
  const [model] = await vscode.lm.selectChatModels({ vendor: "copilot", family: "gpt-4o" })
    .catch(() => [] as vscode.LanguageModelChat[]);

  if (!model) {
    return null;
  }

  const messages = [
    vscode.LanguageModelChatMessage.User(SYSTEM_PROMPT),
    vscode.LanguageModelChatMessage.User(buildUserMessage(code, findings, includeAlternatives)),
  ];

  const response = await model.sendRequest(messages, {}, new vscode.CancellationTokenSource().token);
  let raw = "";
  for await (const chunk of response.text) {
    raw += chunk;
  }

  return parseJSON(raw);
}

// ---------------------------------------------------------------------------
// OpenAI fallback
// ---------------------------------------------------------------------------

async function callOpenAI(
  code: string,
  findings: Finding[],
  includeAlternatives: boolean,
  apiKey: string,
  model: string
): Promise<{ explanation: LLMExplanation; alternatives: Alternative[] } | null> {
  const resp = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildUserMessage(code, findings, includeAlternatives) },
      ],
      response_format: { type: "json_object" },
      max_tokens: 2000,
    }),
    signal: AbortSignal.timeout(60_000),
  });

  if (!resp.ok) return null;
  const data = (await resp.json()) as { choices: { message: { content: string } }[] };
  return parseJSON(data.choices[0]?.message?.content ?? "");
}

// ---------------------------------------------------------------------------
// Anthropic fallback
// ---------------------------------------------------------------------------

async function callAnthropic(
  code: string,
  findings: Finding[],
  includeAlternatives: boolean,
  apiKey: string,
  model: string
): Promise<{ explanation: LLMExplanation; alternatives: Alternative[] } | null> {
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 2000,
      system: SYSTEM_PROMPT,
      messages: [
        { role: "user", content: buildUserMessage(code, findings, includeAlternatives) },
      ],
    }),
    signal: AbortSignal.timeout(60_000),
  });

  if (!resp.ok) return null;
  const data = (await resp.json()) as { content: { text: string }[] };
  return parseJSON(data.content[0]?.text ?? "");
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function getLLMAnalysis(
  code: string,
  findings: Finding[]
): Promise<{ explanation: LLMExplanation | null; alternatives: Alternative[]; provider: string }> {
  const config = getConfig();
  const include = config.analysis.includeAlternatives;
  const provider = config.llm.provider;

  try {
    if (provider === "auto" || provider === "none") {
      if (provider === "none") {
        return { explanation: null, alternatives: [], provider: "none" };
      }
      const result = await callVSCodeLM(code, findings, include);
      if (result) {
        return { explanation: result.explanation, alternatives: result.alternatives ?? [], provider: "vscode-lm" };
      }
      // Fall through to OpenAI if VS Code LM fails
    }

    if (provider === "openai" || (provider === "auto" && config.llm.openai.apiKey)) {
      const result = await callOpenAI(code, findings, include, config.llm.openai.apiKey, config.llm.openai.model);
      if (result) {
        return { explanation: result.explanation, alternatives: result.alternatives ?? [], provider: "openai" };
      }
    }

    if (provider === "anthropic" && config.llm.anthropic.apiKey) {
      const result = await callAnthropic(code, findings, include, config.llm.anthropic.apiKey, config.llm.anthropic.model);
      if (result) {
        return { explanation: result.explanation, alternatives: result.alternatives ?? [], provider: "anthropic" };
      }
    }
  } catch (err) {
    console.error("[Vetrix LLM]", err);
  }

  return { explanation: null, alternatives: [], provider: "none" };
}
