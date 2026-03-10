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

  // Auto-fetch refinements when empty results or error
  useEffect(() => {
    if ((isEmpty || error) && !fetched && !loading) {
      handleRefine();
    }
  }, [isEmpty, error, fetched, loading, handleRefine]);

  if (loading) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/50 px-5 py-4 dark:border-amber-800 dark:bg-amber-900/20">
        <div className="flex items-center gap-3">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-amber-200 border-t-amber-500" />
          <span className="text-[13px] font-medium text-amber-700 dark:text-amber-400">Finding alternative queries...</span>
        </div>
      </div>
    );
  }

  if (fetchError) {
    return null; // Silently fail — refinement is a nice-to-have
  }

  if (!fetched || suggestions.length === 0) {
    return null;
  }

  return (
    <div
      className="rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50/80 to-orange-50/50 px-5 py-4 dark:border-amber-800 dark:from-amber-900/20 dark:to-orange-900/10"
      style={{ animation: "fadeIn 0.3s ease" }}
    >
      <div className="mb-3 flex items-center gap-2">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-amber-600 dark:text-amber-400">
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
        <span className="text-[13px] font-bold text-amber-800 dark:text-amber-300">Did you mean?</span>
      </div>

      {diagnosis && (
        <p className="mb-3 text-[12px] leading-relaxed text-amber-700/80 dark:text-amber-400/80">
          {diagnosis}
        </p>
      )}

      <div className="space-y-2">
        {suggestions.map((s, i) => (
          <button
            key={i}
            onClick={() => onSelectQuery(s.question)}
            className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-amber-200 bg-white/80 px-3 py-2.5 text-left transition-all hover:border-amber-400 hover:bg-amber-50 hover:shadow-sm dark:border-amber-700 dark:bg-card dark:hover:bg-amber-900/30"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-amber-600 dark:text-amber-400">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-amber-900 dark:text-amber-200">{s.question}</p>
              <p className="mt-0.5 text-[11px] text-amber-600/70 dark:text-amber-500/70">{s.reason}</p>
            </div>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-amber-400">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}
