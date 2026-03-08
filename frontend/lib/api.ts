import type {
  TablesResponse,
  QueryResponse,
  HistoryResponse,
  CacheInvalidateResponse,
} from "./types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

async function request<T>(
  path: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, options);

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

export async function invalidateCache(): Promise<CacheInvalidateResponse> {
  return request<CacheInvalidateResponse>("/cache/invalidate", {
    method: "POST",
  });
}
