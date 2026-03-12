export interface TableColumn {
  name: string;
  type: string;
  comment: string;
}

export interface TableInfo {
  name: string;
  columns: TableColumn[];
  source_type: string;
  format: string;
  example_queries?: string[];
}

export interface TablesResponse {
  database: string;
  table_count: number;
  tables: TableInfo[];
}

export interface QueryResponse {
  question: string;
  sql: string;
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  truncated: boolean;
  download_url: string | null;
  execution_time_ms: number;
  error: string | null;
}

export interface HistoryQuery {
  question: string;
  sql: string;
  row_count: number;
  error: string | null;
  elapsed_ms: number;
  timestamp: number;
}

export interface HistoryResponse {
  count: number;
  queries: HistoryQuery[];
}

export interface AnalyzeRequest {
  question: string;
  sql: string;
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
}

export interface AnalyzeResponse {
  insights: string;
}

export interface VisualizeRequest {
  question: string;
  sql: string;
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
}

export interface VisualizeResponse {
  chart_type: "bar" | "line" | "pie" | "area" | "scatter" | "none";
  title?: string;
  x_axis?: string;
  y_axis?: string[];
  x_label?: string;
  y_label?: string;
  reason?: string;
}

export interface RefineRequest {
  question: string;
  sql?: string;
  error?: string;
}

export interface RefineSuggestion {
  question: string;
  reason: string;
}

export interface RefineResponse {
  diagnosis: string;
  suggestions: RefineSuggestion[];
}

export interface SummarizeRequest {
  question: string;
  sql: string;
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  total_rows: number;
}

export interface SummarizeResponse {
  summary: string;
}

export interface AsyncSubmitResponse {
  job_id: string;
  sql: string;
  status: string;
}

export interface AsyncPollResponse {
  job_id: string;
  status: "running" | "succeeded" | "failed" | "cancelled";
  sql?: string;
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  truncated: boolean;
  download_url: string | null;
  execution_time_ms: number | null;
  error: string | null;
}

export interface CacheInvalidateResponse {
  status: string;
  message: string;
}

export interface HealthResponse {
  status: string;
  version: string;
  database: string;
  workgroup: string;
}

export interface SavedQuery {
  query_id: string;
  user_id: string;
  question: string;
  sql: string;
  row_count: number;
  tags: string[];
  is_favorite: boolean;
  created_at: number;
}

export interface SavedQueriesResponse {
  count: number;
  queries: SavedQuery[];
}

export interface DashboardQueryResponse {
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  execution_time_ms: number | null;
}

export type StepStatus = "pending" | "active" | "done" | "error";

export interface TimelineEntry {
  id: string;
  question: string;
  sql?: string;
  columns?: string[];
  rows?: Record<string, unknown>[];
  rowCount?: number;
  truncated?: boolean;
  downloadUrl?: string;
  executionTimeMs?: number;
  error?: string;
  status: "generating" | "executing" | "done" | "error";
  triggeredBy?: string;
}
