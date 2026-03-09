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
        <div className="ml-auto flex gap-3 pr-2 text-[11px] text-dimmer">
          <span>{rowCount} row{rowCount !== 1 ? "s" : ""}</span>
          <span>{columns.length} col{columns.length !== 1 ? "s" : ""}</span>
        </div>
      </div>

      {view === "table" && (
        <div>
          {rows.length === 0 ? (
            <div className="flex items-center justify-center py-8 text-[13px] text-dimmer">
              No results returned.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr>
                    {columns.map((col) => (
                      <th
                        key={col}
                        className="sticky top-0 whitespace-nowrap border-b border-border bg-blue-0 px-4 py-2.5 text-left text-[12px] font-semibold uppercase tracking-wider text-blue-8"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr
                      key={i}
                      className="border-b border-row-border transition-colors last:border-b-0 hover:bg-row-hover"
                    >
                      {columns.map((col) => {
                        const val =
                          row[col] != null ? String(row[col]) : "";
                        return (
                          <td
                            key={col}
                            title={val}
                            className="max-w-[300px] overflow-hidden truncate px-4 py-2.5 text-text"
                          >
                            {val || <span className="text-dimmer">-</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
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
