"use client";

import { useState, useCallback } from "react";
import { analyzeResults } from "@/lib/api";

interface InsightsPanelProps {
  question: string;
  sql: string;
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  onSelectQuery?: (query: string) => void;
}

interface ParsedBlock {
  type: "heading" | "bullet" | "query" | "text";
  content: string;
}

/** Headings that indicate follow-up questions */
const FOLLOWUP_PATTERN = /follow.?up|dig deeper|next question|suggested quer|explore further|deep dive/i;

function parseInsights(text: string): { blocks: ParsedBlock[]; queries: string[] } {
  const lines = text.split("\n");
  const blocks: ParsedBlock[] = [];
  const queries: string[] = [];
  let inFollowUp = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Heading: **Title** or ### Title
    if ((trimmed.startsWith("**") && trimmed.endsWith("**")) || trimmed.startsWith("### ")) {
      const title = trimmed.replace(/\*\*/g, "").replace(/^###\s*/, "");
      inFollowUp = FOLLOWUP_PATTERN.test(title);
      blocks.push({ type: "heading", content: title });
    } else if (trimmed.match(/^[-*]\s/) || trimmed.match(/^\d+\.\s/)) {
      const content = trimmed
        .replace(/^[-*]\s+/, "")
        .replace(/^\d+\.\s+/, "")
        .replace(/\*\*/g, "");

      if (inFollowUp) {
        // Strip surrounding quotes of all kinds
        const cleaned = content.replace(/^["'"\u201C\u2018]|["'"\u201D\u2019]$/g, "");
        blocks.push({ type: "query", content: cleaned });
        queries.push(cleaned);
      } else {
        blocks.push({ type: "bullet", content });
      }
    } else {
      // If we're in follow-up section and it's just plain text (not a bullet),
      // it might be a query without a bullet prefix
      if (inFollowUp && !trimmed.startsWith("*") && trimmed.length > 10 && trimmed.length < 200) {
        const cleaned = trimmed.replace(/^["'"\u201C\u2018]|["'"\u201D\u2019]$/g, "").replace(/\*\*/g, "");
        blocks.push({ type: "query", content: cleaned });
        queries.push(cleaned);
      } else {
        blocks.push({ type: "text", content: trimmed.replace(/\*\*/g, "") });
      }
    }
  }

  return { blocks, queries };
}

export function InsightsPanel({
  question,
  sql,
  columns,
  rows,
  rowCount,
  onSelectQuery,
}: InsightsPanelProps) {
  const [insights, setInsights] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAnalyze = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await analyzeResults({
        question,
        sql,
        columns,
        rows,
        row_count: rowCount,
      });
      setInsights(data.insights);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to analyze");
    } finally {
      setLoading(false);
    }
  }, [question, sql, columns, rows, rowCount]);

  if (!insights && !loading && !error) {
    return (
      <button
        onClick={handleAnalyze}
        className="mt-3 flex cursor-pointer items-center gap-2 rounded-xl border border-blue-2 bg-gradient-to-r from-blue-0 to-sea-0 px-4 py-2.5 text-[13px] font-semibold text-blue-8 shadow-sm transition-all hover:border-blue-4 hover:shadow-md"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="16" x2="12" y2="12" />
          <line x1="12" y1="8" x2="12.01" y2="8" />
        </svg>
        Analyze with AI
      </button>
    );
  }

  if (loading) {
    return (
      <div className="mt-3 rounded-xl border border-blue-2 bg-gradient-to-r from-blue-0 to-sea-0 px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-2 border-t-blue-7" />
          <span className="text-[13px] font-medium text-blue-8">Analyzing your data...</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mt-3 rounded-xl border border-error-border bg-error-bg px-5 py-4">
        <p className="text-[13px] text-error">{error}</p>
        <button
          onClick={handleAnalyze}
          className="mt-2 cursor-pointer text-[12px] font-medium text-blue-8 underline hover:text-accent"
        >
          Try again
        </button>
      </div>
    );
  }

  const { blocks, queries } = parseInsights(insights!);

  return (
    <div
      className="mt-3 rounded-xl border border-blue-2 bg-gradient-to-br from-blue-0 via-card to-sea-0 px-5 py-4"
      style={{ animation: "fadeIn 0.3s ease" }}
    >
      <div className="mb-3 flex items-center gap-2">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-8">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="16" x2="12" y2="12" />
          <line x1="12" y1="8" x2="12.01" y2="8" />
        </svg>
        <span className="text-[13px] font-bold text-heading">AI Insights</span>
      </div>
      <div className="space-y-2">
        {blocks.map((block, i) => {
          if (block.type === "heading") {
            return (
              <h4 key={i} className="mt-3 first:mt-0 text-[13px] font-bold text-heading">
                {block.content}
              </h4>
            );
          }
          if (block.type === "bullet") {
            return (
              <div key={i} className="flex gap-2 text-[13px] leading-relaxed text-muted">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-7" />
                <span>{block.content}</span>
              </div>
            );
          }
          if (block.type === "query") {
            return (
              <button
                key={i}
                onClick={() => onSelectQuery?.(block.content)}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border border-blue-2 bg-white px-3 py-2 text-left text-[13px] text-blue-8 shadow-sm transition-all hover:border-blue-4 hover:bg-blue-0 hover:shadow-md dark:bg-card"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-blue-7">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <span className="font-medium">{block.content}</span>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="ml-auto shrink-0 text-dimmer">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            );
          }
          return (
            <p key={i} className="text-[13px] leading-relaxed text-muted">
              {block.content}
            </p>
          );
        })}
      </div>

      {/* Fallback: if no queries were detected in the text, show a generic dive-deeper prompt */}
      {queries.length === 0 && onSelectQuery && (
        <div className="mt-4 border-t border-blue-1 pt-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-dimmer">Dig deeper</p>
          <div className="flex flex-wrap gap-2">
            {[
              `breakdown of ${question} by marketplace`,
              `top 10 worst performing in ${question}`,
              `trend over time for ${question}`,
            ].map((q, i) => (
              <button
                key={i}
                onClick={() => onSelectQuery(q)}
                className="cursor-pointer rounded-full border border-blue-2 bg-white px-3 py-1.5 text-[12px] font-medium text-blue-8 transition-all hover:border-blue-4 hover:bg-blue-0 hover:shadow-sm dark:bg-card"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
