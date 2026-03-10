import { fetchAuthSession } from "aws-amplify/auth";
import type {
  TablesResponse,
  QueryResponse,
  HistoryResponse,
  CacheInvalidateResponse,
  AnalyzeRequest,
  AnalyzeResponse,
  VisualizeRequest,
  VisualizeResponse,
  RefineRequest,
  RefineResponse,
  SummarizeRequest,
  SummarizeResponse,
} from "./types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

async function getAuthHeaders(): Promise<Record<string, string>> {
  try {
    const session = await fetchAuthSession();
    const token = session.tokens?.idToken?.toString();
    if (token) {
      return { Authorization: `Bearer ${token}` };
    }
  } catch {
    // Not authenticated
  }
  return {};
}

async function request<T>(
  path: string,
  options?: RequestInit
): Promise<T> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...authHeaders,
      ...options?.headers,
    },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(
      (body as { detail?: string }).detail ||
        `Request failed with status ${res.status}`
    );
  }

  return res.json() as Promise<T>;
}

export async function fetchTables(): Promise<TablesResponse> {
  return request<TablesResponse>("/tables");
}

export async function runQuery(question: string): Promise<QueryResponse> {
  return request<QueryResponse>("/query", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
  });
}

export async function fetchHistory(
  limit: number = 10
): Promise<HistoryResponse> {
  return request<HistoryResponse>(`/history?limit=${limit}`);
}

export async function analyzeResults(data: AnalyzeRequest): Promise<AnalyzeResponse> {
  return request<AnalyzeResponse>("/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export async function invalidateCache(): Promise<CacheInvalidateResponse> {
  return request<CacheInvalidateResponse>("/cache/invalidate", {
    method: "POST",
  });
}

export async function recommendVisualization(data: VisualizeRequest): Promise<VisualizeResponse> {
  return request<VisualizeResponse>("/visualize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export async function suggestRefinements(data: RefineRequest): Promise<RefineResponse> {
  return request<RefineResponse>("/refine", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export async function summarizeLargeResult(data: SummarizeRequest): Promise<SummarizeResponse> {
  return request<SummarizeResponse>("/summarize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}
