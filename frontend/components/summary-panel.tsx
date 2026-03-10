"use client";

import { useState, useCallback, useEffect } from "react";
import { summarizeLargeResult } from "@/lib/api";

interface SummaryPanelProps {
  question: string;
  sql: string;
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  totalRows: number;
}

export function SummaryPanel({ question, sql, columns, rows, rowCount, totalRows }: SummaryPanelProps) {
  const [summary, setSummary] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSummarize = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await summarizeLargeResult({
        question,
        sql,
        columns,
        rows,
        row_count: rowCount,
        total_rows: totalRows,
      });
      setSummary(data.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to summarize");
    } finally {
      setLoading(false);
    }
  }, [question, sql, columns, rows, rowCount, totalRows]);

  // Auto-fetch summary for large/truncated results
  useEffect(() => {
    if (!summary && !loading && !error) {
      handleSummarize();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) {
    return (
      <div className="rounded-xl border border-blue-2 bg-card px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-2 border-t-blue-7" />
          <span className="text-[13px] font-medium text-heading">Generating executive summary...</span>
        </div>
      </div>
    );
  }

  if (error) {
    return null; // Silently fail — summary is a nice-to-have
  }

  if (!summary) return null;

  // Parse bold markers in the summary
  const renderText = (text: string) => {
    const parts = text.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, i) => {
      if (part.startsWith("**") && part.endsWith("**")) {
        return <strong key={i} className="font-bold text-heading">{part.slice(2, -2)}</strong>;
      }
      return <span key={i}>{part}</span>;
    });
  };

  return (
    <div
      className="rounded-xl border border-blue-2 bg-card px-5 py-4"
      style={{ animation: "fadeIn 0.3s ease" }}
    >
      <div className="mb-3 flex items-center gap-2">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-8">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
          <polyline points="10 9 9 9 8 9" />
        </svg>
        <span className="text-[13px] font-bold text-heading">Executive Summary</span>
        <span className="rounded-full bg-blue-0 px-2 py-0.5 text-[10px] font-medium text-blue-8">
          {totalRows.toLocaleString()} rows
        </span>
      </div>

      <div className="space-y-2 text-[13px] leading-relaxed text-muted">
        {summary.split("\n\n").map((paragraph, i) => (
          <p key={i}>{renderText(paragraph)}</p>
        ))}
      </div>
    </div>
  );
}
