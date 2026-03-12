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
  AsyncSubmitResponse,
  AsyncPollResponse,
  SavedQueriesResponse,
  DashboardQueryResponse,
} from "./types";

const API_BASE = "/api";

async function getAuthHeaders(): Promise<Record<string, string>> {
  try {
    const session = await fetchAuthSession();
    const token = session.tokens?.idToken?.toString();
    if (token) {
      return { Authorization: `Bearer ${token}` };
    }
  } catch {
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

export async function runQuery(
  question: string,
  onSql?: (sql: string) => void
): Promise<QueryResponse> {
  const submit = await request<AsyncSubmitResponse>("/query/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
  });

  if (onSql) onSql(submit.sql);

  const POLL_INTERVAL_MS = 1000;
  const MAX_POLLS = 900;

  for (let i = 0; i < MAX_POLLS; i++) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));

    const poll = await request<AsyncPollResponse>(`/query/${submit.job_id}`);

    if (poll.status === "running") continue;

    return {
      question,
      sql: poll.sql || submit.sql,
      columns: poll.columns || [],
      rows: poll.rows || [],
      row_count: poll.row_count || 0,
      truncated: poll.truncated || false,
      download_url: poll.download_url,
      execution_time_ms: poll.execution_time_ms || 0,
      error: poll.error,
    };
  }

  return {
    question,
    sql: submit.sql,
    columns: [],
    rows: [],
    row_count: 0,
    truncated: false,
    download_url: null,
    execution_time_ms: 0,
    error: "Query timed out after 15 minutes",
  };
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

// --- Dashboard ---

export async function runDashboardQuery(sql: string): Promise<DashboardQueryResponse> {
  return request<DashboardQueryResponse>("/dashboard/query", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sql }),
  });
}

// --- Saved Queries ---

export async function saveQuery(data: {
  question: string;
  sql: string;
  row_count?: number;
  tags?: string[];
}): Promise<{ status: string }> {
  return request<{ status: string }>("/queries/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export async function fetchSavedQueries(): Promise<SavedQueriesResponse> {
  return request<SavedQueriesResponse>("/queries/saved");
}

export async function deleteSavedQuery(queryId: string): Promise<{ status: string }> {
  return request<{ status: string }>(`/queries/saved/${queryId}`, {
    method: "DELETE",
  });
}
