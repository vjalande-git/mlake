"use client";

import { useState } from "react";

interface ResultsTableProps {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
}

export function ResultsTable({ columns, rows, rowCount }: ResultsTableProps) {
  const [view, setView] = useState<"table" | "json">("table");

  return (
    <div>
      <div className="mb-3 flex gap-2">
        <button
          onClick={() => setView("table")}
          className={`cursor-pointer rounded-md border px-3.5 py-[5px] text-xs font-medium transition-all ${
            view === "table"
              ? "border-blue-4 bg-blue-0 text-accent"
              : "border-border bg-transparent text-muted hover:border-blue-2"
          }`}
        >
          Table
        </button>
        <button
          onClick={() => setView("json")}
          className={`cursor-pointer rounded-md border px-3.5 py-[5px] text-xs font-medium transition-all ${
            view === "json"
              ? "border-blue-4 bg-blue-0 text-accent"
              : "border-border bg-transparent text-muted hover:border-blue-2"
          }`}
        >
          JSON
        </button>
      </div>

      {view === "table" && (
        <div>
          {rows.length === 0 ? (
            <div className="py-2.5 text-[13px] text-muted">
              No results returned.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border shadow-sm">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr>
                    {columns.map((col) => (
                      <th
                        key={col}
                        className="sticky top-0 whitespace-nowrap border-b border-border bg-blue-0 px-3.5 py-2.5 text-left text-[13px] font-semibold text-accent"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr key={i} className="transition-colors hover:bg-row-hover">
                      {columns.map((col) => {
                        const val =
                          row[col] != null ? String(row[col]) : "";
                        return (
                          <td
                            key={col}
                            title={val}
                            className="max-w-[300px] overflow-hidden truncate border-b border-row-border px-3.5 py-[9px] text-text last:border-b-0"
                          >
                            {val}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-3 flex gap-5 text-xs text-dimmer">
            <span>
              {rowCount} row{rowCount !== 1 ? "s" : ""}
            </span>
            <span>
              {columns.length} column{columns.length !== 1 ? "s" : ""}
            </span>
          </div>
        </div>
      )}

      {view === "json" && (
        <div className="max-h-[500px] overflow-y-auto break-words rounded-lg border border-border bg-mint-0 p-3.5 font-mono text-xs leading-relaxed text-json-text shadow-sm">
          <pre className="whitespace-pre-wrap">
            {JSON.stringify(rows, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}
