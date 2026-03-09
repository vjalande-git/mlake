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

export type StepStatus = "pending" | "active" | "done" | "error";
