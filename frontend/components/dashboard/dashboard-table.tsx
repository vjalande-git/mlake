"use client";

import { useState, useEffect } from "react";
import { runDashboardQuery } from "@/lib/api";
import { formatCell } from "@/lib/formatters";

interface DashboardTableProps {
  title: string;
  sql: string;
}

export function DashboardTable({ title, sql }: DashboardTableProps) {
  const [columns, setColumns] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    runDashboardQuery(sql)
      .then((res) => {
        if (!cancelled) {
          setColumns(res.columns);
          setRows(res.rows);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Query failed");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [sql]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h3 className="mb-3 text-[13px] font-bold text-heading">{title}</h3>
        <div className="space-y-2">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-6 animate-pulse rounded bg-blue-0" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-error-border bg-error-bg p-5">
        <h3 className="mb-2 text-[13px] font-bold text-heading">{title}</h3>
        <p className="text-[12px] text-error">{error}</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <h3 className="mb-3 text-[13px] font-bold text-heading">{title}</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[12px]">
          <thead>
            <tr className="border-b border-border">
              {columns.map((col) => (
                <th key={col} className="pb-2 pr-4 font-semibold text-subtitle">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} className="border-b border-border/50">
                {columns.map((col) => (
                  <td key={col} className="py-1.5 pr-4 text-muted">
                    {formatCell(col, row[col], row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
