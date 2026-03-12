"use client";

import { useState, useCallback, useEffect } from "react";
import { suggestRefinements } from "@/lib/api";
import type { RefineSuggestion } from "@/lib/types";

interface RefinementPanelProps {
  question: string;
  sql?: string;
  error?: string;
  isEmpty: boolean;
  onSelectQuery: (query: string) => void;
}

export function RefinementPanel({ question, sql, error, isEmpty, onSelectQuery }: RefinementPanelProps) {
  const [diagnosis, setDiagnosis] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<RefineSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fetched, setFetched] = useState(false);

  const handleRefine = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const data = await suggestRefinements({ question, sql, error });
      setDiagnosis(data.diagnosis);
      setSuggestions(data.suggestions || []);
      setFetched(true);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : "Failed to get suggestions");
    } finally {
      setLoading(false);
    }
  }, [question, sql, error]);

  useEffect(() => {
    if ((isEmpty || error) && !fetched && !loading) {
      handleRefine();
    }
  }, [isEmpty, error, fetched, loading, handleRefine]);

  if (loading) {
    return (
      <div className="rounded-xl border border-blue-1 bg-blue-0/50 px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-2 border-t-blue-6" />
          <span className="text-[13px] font-medium text-blue-9">Finding alternative queries...</span>
        </div>
      </div>
    );
  }

  if (fetchError) {
    return null;
  }

  if (!fetched || suggestions.length === 0) {
    return null;
  }

  return (
    <div
      className="rounded-xl border border-blue-1 bg-gradient-to-br from-blue-0/80 to-sea-0/50 px-5 py-4"
      style={{ animation: "fadeIn 0.3s ease" }}
    >
      <div className="mb-3 flex items-center gap-2">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-7">
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
        <span className="text-[13px] font-bold text-blue-9">Did you mean?</span>
      </div>

      {diagnosis && (
        <p className="mb-3 text-[12px] leading-relaxed text-subtitle">
          {diagnosis}
        </p>
      )}

      <div className="space-y-2">
        {suggestions.map((s, i) => (
          <button
            key={i}
            onClick={() => onSelectQuery(s.question)}
            className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-blue-1 bg-white/80 px-3 py-2.5 text-left transition-all hover:border-blue-3 hover:bg-blue-0 hover:shadow-sm"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-blue-7">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-blue-9">{s.question}</p>
              <p className="mt-0.5 text-[11px] text-muted">{s.reason}</p>
            </div>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-blue-4">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}
