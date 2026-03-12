"use client";

import type { HistoryQuery } from "@/lib/types";

interface HistoryPanelProps {
  visible: boolean;
  queries: HistoryQuery[];
  loading: boolean;
  onSelectQuery: (question: string) => void;
}

export function HistoryPanel({
  visible,
  queries,
  loading,
  onSelectQuery,
}: HistoryPanelProps) {
  if (!visible) return null;

  return (
    <div
      className="mb-8 overflow-hidden rounded-xl border border-border bg-card shadow-sm"
      style={{ animation: "slideDown 0.25s ease" }}
    >
      <div className="flex items-center gap-2 border-b border-border px-5 py-3">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-accent">
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
        <h3 className="text-[13px] font-semibold text-heading">
          Recent Queries
        </h3>
      </div>
      <div className="px-2 py-1.5">
        {loading ? (
          <div className="px-3 py-4 text-center text-[13px] text-dimmer">Loading...</div>
        ) : queries.length === 0 ? (
          <div className="px-3 py-4 text-center text-[13px] text-dimmer">No queries yet.</div>
        ) : (
          queries.map((q, i) => {
            const time = new Date(q.timestamp * 1000).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            });
            return (
              <button
                key={i}
                onClick={() => onSelectQuery(q.question)}
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-blue-0"
              >
                <span className="flex-1 truncate text-[13px] text-text">
                  {q.question}
                </span>
                <span className="shrink-0 text-[11px] text-dimmer">
                  {time}
                </span>
                {q.error ? (
                  <span className="shrink-0 rounded-full bg-error-bg px-2 py-0.5 text-[10px] font-semibold text-error">
                    Error
                  </span>
                ) : (
                  <span className="shrink-0 rounded-full bg-blue-0 px-2 py-0.5 text-[10px] font-medium text-blue-9">
                    {q.row_count} rows
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
