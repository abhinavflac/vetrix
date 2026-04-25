import type { AnalyzeResponse, HistoryResponse } from "../types";
import { getConfig } from "./configService";

function baseUrl(): string {
  return `${getConfig().backend.host}/api/v1`;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(30_000),
  });
  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    throw new Error(`HTTP ${resp.status}: ${body}`);
  }
  return resp.json() as Promise<T>;
}

export interface AnalyzeRequest {
  code: string;
  language: string;
  filename: string;
  options?: {
    include_alternatives?: boolean;
    max_alternatives?: number;
  };
}

export async function analyzeCode(req: AnalyzeRequest): Promise<AnalyzeResponse> {
  return fetchJson<AnalyzeResponse>(`${baseUrl()}/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
}

export async function getAnalysis(id: string): Promise<AnalyzeResponse> {
  return fetchJson<AnalyzeResponse>(`${baseUrl()}/analysis/${id}`);
}

export async function getHistory(
  limit = 20,
  offset = 0,
  language?: string
): Promise<HistoryResponse> {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
    ...(language ? { language } : {}),
  });
  return fetchJson<HistoryResponse>(`${baseUrl()}/history?${params}`);
}

export async function deleteAnalysis(id: string): Promise<void> {
  await fetch(`${baseUrl()}/analysis/${id}`, {
    method: "DELETE",
    signal: AbortSignal.timeout(5000),
  });
}
