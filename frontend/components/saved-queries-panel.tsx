"use client";

import { useState, useEffect, useCallback } from "react";
import { fetchSavedQueries, deleteSavedQuery } from "@/lib/api";
import type { SavedQuery } from "@/lib/types";

interface SavedQueriesPanelProps {
  visible: boolean;
  onSelectQuery: (question: string) => void;
}

export function SavedQueriesPanel({ visible, onSelectQuery }: SavedQueriesPanelProps) {
  const [queries, setQueries] = useState<SavedQuery[]>([]);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchSavedQueries();
      setQueries(data.queries || []);
    } catch {
      // silent fail
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) load();
  }, [visible, load]);

  const handleDelete = useCallback(async (queryId: string) => {
    setDeleting(queryId);
    try {
      await deleteSavedQuery(queryId);
      setQueries((prev) => prev.filter((q) => q.query_id !== queryId));
    } catch {
      // silent fail
    } finally {
      setDeleting(null);
    }
  }, []);

  if (!visible) return null;

  return (
    <div
      className="mb-4 rounded-2xl border border-border bg-card p-4 shadow-sm"
      style={{ animation: "fadeIn 0.2s ease" }}
    >
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-[13px] font-bold text-heading">Saved Queries</h3>
        <span className="text-[11px] text-dimmer">{queries.length} saved</span>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-4">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-2 border-t-blue-7" />
          <span className="text-[12px] text-muted">Loading...</span>
        </div>
      ) : queries.length === 0 ? (
        <p className="py-4 text-center text-[12px] text-dimmer">
          No saved queries yet. Click the bookmark icon on any result to save it.
        </p>
      ) : (
        <div className="max-h-[300px] space-y-2 overflow-y-auto">
          {queries.map((q) => (
            <div
              key={q.query_id}
              className="group flex items-center gap-2 rounded-xl border border-border/50 px-3 py-2 transition-colors hover:border-blue-2 hover:bg-blue-0"
            >
              <button
                onClick={() => onSelectQuery(q.question)}
                className="min-w-0 flex-1 cursor-pointer text-left"
              >
                <p className="truncate text-[12px] font-medium text-heading">
                  {q.question}
                </p>
                <p className="mt-0.5 text-[10px] text-dimmer">
                  {q.row_count} rows &middot; {new Date(q.created_at).toLocaleDateString()}
                </p>
              </button>
              <button
                onClick={() => handleDelete(q.query_id)}
                disabled={deleting === q.query_id}
                className="cursor-pointer rounded-lg p-1.5 text-dimmer opacity-0 transition-all hover:bg-red-500/10 hover:text-error group-hover:opacity-100 disabled:opacity-50"
                title="Delete saved query"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
