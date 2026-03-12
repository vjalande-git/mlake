"use client";

import { useState, useMemo, useRef, useCallback } from "react";
import { AgGridReact } from "ag-grid-react";
import { AllCommunityModule, type ColDef, type GridReadyEvent, type GridApi } from "ag-grid-community";
import { formatCell } from "@/lib/formatters";

interface ResultsTableProps {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated?: boolean;
  downloadUrl?: string;
}

function downloadCsv(columns: string[], rows: Record<string, unknown>[]) {
  const escape = (val: string) => {
    if (val.includes(",") || val.includes('"') || val.includes("\n")) {
      return `"${val.replace(/"/g, '""')}"`;
    }
    return val;
  };

  const header = columns.map(escape).join(",");
  const body = rows
    .map((row) => columns.map((col) => escape(row[col] != null ? String(row[col]) : "")).join(","))
    .join("\n");

  const csv = `${header}\n${body}`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `query-results-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function ResultsTable({ columns, rows, rowCount, truncated, downloadUrl }: ResultsTableProps) {
  const [view, setView] = useState<"table" | "json">("table");
  const gridRef = useRef<GridApi | null>(null);

  const colDefs = useMemo<ColDef[]>(
    () =>
      columns.map((col) => ({
        field: col,
        headerName: col,
        sortable: true,
        filter: true,
        resizable: true,
        minWidth: 100,
        flex: columns.length <= 5 ? 1 : undefined,
        valueFormatter: (params: { value: unknown; data?: Record<string, unknown> }) =>
          params.value != null ? formatCell(col, params.value, params.data) : "",
      })),
    [columns]
  );

  const defaultColDef = useMemo<ColDef>(
    () => ({
      sortable: true,
      filter: true,
      resizable: true,
    }),
    []
  );

  const onGridReady = useCallback((params: GridReadyEvent) => {
    gridRef.current = params.api;
    if (columns.length > 5) {
      params.api.sizeColumnsToFit();
    }
  }, [columns.length]);

  const handleDownload = useCallback(() => {
    downloadCsv(columns, rows);
  }, [columns, rows]);

  return (
    <div>
      <div className="mb-3 flex items-center gap-1 rounded-lg bg-blue-0 p-0.5">
        <button
          onClick={() => setView("table")}
          className={`cursor-pointer rounded-md px-3 py-1.5 text-[12px] font-semibold transition-all ${
            view === "table"
              ? "bg-card text-accent shadow-sm"
              : "bg-transparent text-muted hover:text-accent"
          }`}
        >
          Table
        </button>
        <button
          onClick={() => setView("json")}
          className={`cursor-pointer rounded-md px-3 py-1.5 text-[12px] font-semibold transition-all ${
            view === "json"
              ? "bg-card text-accent shadow-sm"
              : "bg-transparent text-muted hover:text-accent"
          }`}
        >
          JSON
        </button>
        <div className="ml-auto flex items-center gap-3 pr-2">
          <span className="text-[11px] text-dimmer">
            {truncated ? `${rows.length.toLocaleString()}+ rows` : `${rowCount.toLocaleString()} row${rowCount !== 1 ? "s" : ""}`}
          </span>
          <span className="text-[11px] text-dimmer">{columns.length} col{columns.length !== 1 ? "s" : ""}</span>
          {rows.length > 0 && (
            downloadUrl ? (
              <a
                href={downloadUrl}
                download
                title="Download full results as CSV"
                className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-blue-9 transition-colors hover:bg-blue-0"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                Export CSV
              </a>
            ) : (
              <button
                onClick={handleDownload}
                title="Download as CSV"
                className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-blue-9 transition-colors hover:bg-blue-0"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                CSV
              </button>
            )
          )}
        </div>
      </div>

      {truncated && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-blue-1 bg-blue-0 px-3 py-2 text-[12px] text-blue-9">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="16" x2="12" y2="12" />
            <line x1="12" y1="8" x2="12.01" y2="8" />
          </svg>
          Showing first {rows.length.toLocaleString()} rows. Click &quot;Export CSV&quot; to download the full dataset.
        </div>
      )}

      {view === "table" && (
        <div>
          {rows.length === 0 ? (
            <div className="flex items-center justify-center py-8 text-[13px] text-dimmer">
              No results returned.
            </div>
          ) : (
            <div
              className="ag-theme-alpine rounded-lg border border-border"
              style={{ width: "100%", height: Math.min(400, rows.length * 42 + 48) }}
            >
              <AgGridReact
                modules={[AllCommunityModule]}
                rowData={rows}
                columnDefs={colDefs}
                defaultColDef={defaultColDef}
                onGridReady={onGridReady}
                pagination={rows.length > 50}
                paginationPageSize={50}
                animateRows={false}
                suppressCellFocus={true}
                enableCellTextSelection={true}
              />
            </div>
          )}
        </div>
      )}

      {view === "json" && (
        <div className="max-h-[500px] overflow-y-auto break-words rounded-lg border border-mint-2 bg-mint-0 p-4 font-mono text-[12px] leading-relaxed text-json-text">
          <pre className="whitespace-pre-wrap">
            {JSON.stringify(rows, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}
