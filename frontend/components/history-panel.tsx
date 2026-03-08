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
      className="mb-6 rounded-xl border border-border bg-card px-[18px] py-4 shadow-sm"
      style={{ animation: "fadeIn 0.3s ease" }}
    >
      <h3 className="mb-3 text-sm font-semibold text-heading">
        Recent Queries
      </h3>
      {loading ? (
        <div className="text-[13px] text-dimmer">Loading...</div>
      ) : queries.length === 0 ? (
        <div className="text-[13px] text-dimmer">No queries yet.</div>
      ) : (
        <div>
          {queries.map((q, i) => {
            const time = new Date(q.timestamp * 1000).toLocaleTimeString();
            return (
              <div
                key={i}
                onClick={() => onSelectQuery(q.question)}
                className="flex cursor-pointer items-center justify-between border-b border-row-border px-0 py-2 transition-colors last:border-b-0 hover:-mx-[18px] hover:rounded-md hover:bg-row-hover hover:px-[18px]"
              >
                <span className="flex-1 truncate text-[13px] text-text">
                  {q.question}
                </span>
                <span className="ml-4 whitespace-nowrap text-[11px] text-dimmer">
                  {time}
                </span>
                {q.error ? (
                  <span className="ml-4 whitespace-nowrap text-[11px] font-medium text-error">
                    Error
                  </span>
                ) : (
                  <span className="ml-4 whitespace-nowrap text-[11px] text-dimmer">
                    {q.row_count} rows | {q.elapsed_ms}ms
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
