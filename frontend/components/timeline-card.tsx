"use client";

import { useState, useCallback } from "react";
import type { TimelineEntry, TableInfo } from "@/lib/types";
import { parseSqlExplanation } from "@/lib/sql-explain";
import { saveQuery } from "@/lib/api";
import { ResultsTable } from "./results-table";
import { InsightsPanel } from "./insights-panel";
import { ChartPanel } from "./chart-panel";
import { RefinementPanel } from "./refinement-panel";
import { SummaryPanel } from "./summary-panel";

interface TimelineCardProps {
  entry: TimelineEntry;
  tables: TableInfo[];
  onFollowUp: (question: string) => void;
  isLatest: boolean;
}

function SqlBlock({ sql }: { sql: string }) {
  const [showExplain, setShowExplain] = useState(false);
  const explanation = parseSqlExplanation(sql);

  return (
    <div>
      <div className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-blue-1 bg-code-bg px-4 py-3 font-mono text-[12px] leading-relaxed text-code-text">
        {sql}
      </div>
      <button
        onClick={() => setShowExplain(!showExplain)}
        className="mt-1.5 flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-blue-9 transition-colors hover:bg-blue-0"
      >
        <svg
          width="10"
          height="10"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`transition-transform ${showExplain ? "rotate-90" : ""}`}
        >
          <polyline points="9 18 15 12 9 6" />
        </svg>
        {showExplain ? "Hide" : "Why this SQL?"}
      </button>
      {showExplain && (
        <div className="mt-1.5 space-y-1 rounded-lg border border-blue-1 bg-blue-0 px-3 py-2 text-[11px]">
          {explanation.tables.length > 0 && (
            <div><span className="font-semibold text-subtitle">Tables: </span><span className="text-muted">{explanation.tables.map(t => t.split(".").pop()).join(", ")}</span></div>
          )}
          {explanation.hasAggregation && (
            <div><span className="font-semibold text-subtitle">Aggregation: </span><span className="text-muted">Uses aggregate functions</span></div>
          )}
          {explanation.filters.length > 0 && (
            <div><span className="font-semibold text-subtitle">Filters: </span><span className="text-muted">{explanation.filters.join(" AND ")}</span></div>
          )}
          {explanation.groupBy.length > 0 && (
            <div><span className="font-semibold text-subtitle">Groups by: </span><span className="text-muted">{explanation.groupBy.join(", ")}</span></div>
          )}
          {explanation.limit && (
            <div><span className="font-semibold text-subtitle">Limit: </span><span className="text-muted">{explanation.limit} rows</span></div>
          )}
        </div>
      )}
    </div>
  );
}

export function TimelineCard({ entry, tables, onFollowUp, isLatest }: TimelineCardProps) {
  const isLoading = entry.status === "generating" || entry.status === "executing";
  const hasResults = entry.status === "done" && entry.columns && entry.rows;
  const hasError = entry.status === "error" || !!entry.error;
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSave = useCallback(async () => {
    if (!entry.sql || saving || saved) return;
    setSaving(true);
    try {
      await saveQuery({
        question: entry.question,
        sql: entry.sql,
        row_count: entry.rowCount ?? 0,
      });
      setSaved(true);
    } catch {
      // silent fail
    } finally {
      setSaving(false);
    }
  }, [entry, saving, saved]);

  return (
    <div
      className="relative"
      style={{ animation: "fadeIn 0.3s ease" }}
    >
      {!isLatest && (
        <div className="absolute left-6 top-full z-0 h-6 w-px bg-gradient-to-b from-blue-3 to-transparent" />
      )}

      <div className="rounded-2xl border border-border bg-card shadow-sm transition-shadow hover:shadow-md">
        <div className="flex items-start gap-3 border-b border-border px-5 py-4">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-7 to-sea-8">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-heading">{entry.question}</p>
            {entry.triggeredBy && (
              <span className="mt-0.5 inline-block rounded-full bg-blue-0 px-2 py-0.5 text-[10px] font-medium text-blue-9">
                Follow-up from AI insight
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {hasResults && entry.sql && (
              <button
                onClick={handleSave}
                disabled={saving || saved}
                title={saved ? "Saved!" : "Save query"}
                className={`cursor-pointer rounded-md p-1 transition-all ${
                  saved
                    ? "text-blue-9"
                    : "text-dimmer hover:bg-blue-0 hover:text-blue-9"
                } disabled:cursor-default`}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill={saved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                </svg>
              </button>
            )}
            {entry.executionTimeMs && (
              <span className="rounded-md bg-blue-0 px-2 py-0.5 font-mono text-[11px] text-blue-9">
                {(entry.executionTimeMs / 1000).toFixed(1)}s
              </span>
            )}
          </div>
        </div>

        <div className="space-y-4 px-5 py-4">
          {isLoading && (
            <div className="flex items-center gap-3">
              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-2 border-t-blue-7" />
              <span className="text-[13px] text-muted">
                {entry.status === "generating" ? "Generating SQL..." : "Executing query on Athena..."}
              </span>
            </div>
          )}

          {entry.sql && <SqlBlock sql={entry.sql} />}

          {hasError && entry.error && (
            <div className="flex items-start gap-2 rounded-lg border border-error-border bg-error-bg px-4 py-3 text-[13px] text-error">
              <svg className="mt-0.5 shrink-0" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              {entry.error}
            </div>
          )}

          {hasResults && entry.columns && entry.rows && (
            <>
              <div className="flex items-center gap-2">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-success">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                <span className="text-[13px] font-medium text-success">
                  {entry.rowCount} row{entry.rowCount !== 1 ? "s" : ""} returned
                </span>
              </div>

              {entry.truncated && entry.rows.length > 0 && (
                <SummaryPanel
                  question={entry.question}
                  sql={entry.sql!}
                  columns={entry.columns}
                  rows={entry.rows}
                  rowCount={entry.rowCount ?? 0}
                  totalRows={entry.rowCount ?? 0}
                />
              )}

              <ResultsTable
                columns={entry.columns}
                rows={entry.rows}
                rowCount={entry.rowCount ?? 0}
                truncated={entry.truncated}
                downloadUrl={entry.downloadUrl}
              />

              {entry.rows.length > 1 && (
                <ChartPanel
                  question={entry.question}
                  sql={entry.sql!}
                  columns={entry.columns}
                  rows={entry.rows}
                  rowCount={entry.rowCount ?? 0}
                />
              )}

              {entry.rows.length > 0 && (
                <InsightsPanel
                  question={entry.question}
                  sql={entry.sql!}
                  columns={entry.columns}
                  rows={entry.rows}
                  rowCount={entry.rowCount ?? 0}
                  onSelectQuery={onFollowUp}
                />
              )}
            </>
          )}

          {hasResults && entry.rows && entry.rows.length === 0 && (
            <RefinementPanel
              question={entry.question}
              sql={entry.sql}
              isEmpty={true}
              onSelectQuery={onFollowUp}
            />
          )}

          {hasError && entry.error && (
            <RefinementPanel
              question={entry.question}
              sql={entry.sql}
              error={entry.error}
              isEmpty={false}
              onSelectQuery={onFollowUp}
            />
          )}
        </div>
      </div>
    </div>
  );
}
