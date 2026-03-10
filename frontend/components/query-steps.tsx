"use client";

import { useState } from "react";
import type { StepStatus, TableInfo } from "@/lib/types";
import { parseSqlExplanation } from "@/lib/sql-explain";
import { ResultsTable } from "./results-table";
import { QueryHelp } from "./query-help";
import { InsightsPanel } from "./insights-panel";

interface StepData {
  status: StepStatus;
  title: string;
  time?: string;
  content?: React.ReactNode;
}

interface QueryStepsProps {
  steps: [StepData, StepData, StepData];
  question?: string;
  sqlText?: string;
  executionMessage?: string;
  errorMessage?: string;
  errorStep?: number;
  resultColumns?: string[];
  resultRows?: Record<string, unknown>[];
  resultRowCount?: number;
  tables?: TableInfo[];
  onSelectQuery?: (query: string) => void;
}

const stepIcons = [
  <svg key="sql" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="16 18 22 12 16 6" />
    <polyline points="8 6 2 12 8 18" />
  </svg>,
  <svg key="exec" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="5 3 19 12 5 21 5 3" />
  </svg>,
  <svg key="results" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
    <line x1="3" y1="9" x2="21" y2="9" />
    <line x1="9" y1="21" x2="9" y2="9" />
  </svg>,
];

function StepIndicator({ status, index }: { status: StepStatus; index: number }) {
  if (status === "active") {
    return (
      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-0">
        <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-2 border-t-blue-7" />
      </div>
    );
  }

  if (status === "done") {
    return (
      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-success-light text-success">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-error-bg text-error">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </div>
    );
  }

  return (
    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-0 text-dimmer">
      {stepIcons[index]}
    </div>
  );
}

function SqlExplainer({ sql }: { sql: string }) {
  const [expanded, setExpanded] = useState(false);
  const explanation = parseSqlExplanation(sql);

  return (
    <div className="mt-2">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium text-blue-8 transition-colors hover:bg-blue-0 hover:text-accent"
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`transition-transform ${expanded ? "rotate-90" : ""}`}
        >
          <polyline points="9 18 15 12 9 6" />
        </svg>
        {expanded ? "Hide explanation" : "Why this SQL?"}
      </button>
      {expanded && (
        <div
          className="mt-2 space-y-2 rounded-lg border border-blue-1 bg-blue-0 px-4 py-3 text-[12px]"
          style={{ animation: "fadeIn 0.2s ease" }}
        >
          {explanation.tables.length > 0 && (
            <div>
              <span className="font-semibold text-subtitle">Tables: </span>
              <span className="text-muted">
                {explanation.tables.map((t) => t.split(".").pop()).join(", ")}
              </span>
            </div>
          )}
          {explanation.hasCTE && (
            <div>
              <span className="font-semibold text-subtitle">Uses CTE: </span>
              <span className="text-muted">
                Common Table Expression (WITH clause) for intermediate processing
              </span>
            </div>
          )}
          {explanation.columns.length > 0 && (
            <div>
              <span className="font-semibold text-subtitle">Selects: </span>
              <span className="text-muted">{explanation.columns.join(", ")}</span>
            </div>
          )}
          {explanation.hasAggregation && (
            <div>
              <span className="font-semibold text-subtitle">Aggregation: </span>
              <span className="text-muted">Uses aggregate functions (COUNT, SUM, AVG, etc.)</span>
            </div>
          )}
          {explanation.filters.length > 0 && (
            <div>
              <span className="font-semibold text-subtitle">Filters: </span>
              <span className="text-muted">{explanation.filters.join(" AND ")}</span>
            </div>
          )}
          {explanation.groupBy.length > 0 && (
            <div>
              <span className="font-semibold text-subtitle">Groups by: </span>
              <span className="text-muted">{explanation.groupBy.join(", ")}</span>
            </div>
          )}
          {explanation.orderBy.length > 0 && (
            <div>
              <span className="font-semibold text-subtitle">Orders by: </span>
              <span className="text-muted">{explanation.orderBy.join(", ")}</span>
            </div>
          )}
          {explanation.limit && (
            <div>
              <span className="font-semibold text-subtitle">Limit: </span>
              <span className="text-muted">{explanation.limit} rows</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function QuerySteps({
  steps,
  question,
  sqlText,
  executionMessage,
  errorMessage,
  errorStep,
  resultColumns,
  resultRows,
  resultRowCount,
  tables = [],
  onSelectQuery,
}: QueryStepsProps) {
  const visibleSteps = steps.filter((s) => s.status !== "pending");
  if (visibleSteps.length === 0) return null;

  const hasError = !!errorMessage;
  const hasEmptyResult =
    !hasError &&
    steps[2].status === "done" &&
    resultRows !== undefined &&
    resultRows.length === 0;

  return (
    <div className="flex flex-col gap-4">
      {steps.map((step, i) => {
        if (step.status === "pending") return null;

        return (
          <div
            key={i}
            className="overflow-hidden rounded-xl border border-border bg-card shadow-sm"
            style={{ animation: "fadeIn 0.3s ease" }}
          >
            <div className="flex items-center gap-3 px-5 py-3.5">
              <StepIndicator status={step.status} index={i} />
              <span className="text-[13px] font-semibold text-subtitle">
                {step.title}
              </span>
              {step.time && (
                <span className="ml-auto rounded-md bg-blue-0 px-2 py-0.5 font-mono text-[11px] text-blue-8">
                  {step.time}s
                </span>
              )}
            </div>
            <div className="px-5 pb-4">
              {step.status === "active" && i > 0 && (
                <div className="flex items-center gap-2 text-[13px] text-muted">
                  <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-blue-2 border-t-blue-7" />
                  Processing...
                </div>
              )}

              {i === 0 && step.status === "done" && sqlText && (
                <>
                  <div className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-blue-1 bg-code-bg px-4 py-3.5 font-mono text-[13px] leading-relaxed text-code-text">
                    {sqlText}
                  </div>
                  <SqlExplainer sql={sqlText} />
                </>
              )}

              {i === 0 && step.status === "error" && errorStep === 1 && errorMessage && (
                <div className="flex items-start gap-2 rounded-lg border border-error-border bg-error-bg px-4 py-3 text-[13px] text-error">
                  <svg className="mt-0.5 shrink-0" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  {errorMessage}
                </div>
              )}

              {i === 1 && step.status === "done" && executionMessage && (
                <span className="flex items-center gap-1.5 text-[13px] font-medium text-success">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  {executionMessage}
                </span>
              )}

              {i === 1 && step.status === "error" && errorStep === 2 && errorMessage && (
                <>
                  <div className="flex items-start gap-2 rounded-lg border border-error-border bg-error-bg px-4 py-3 text-[13px] text-error">
                    <svg className="mt-0.5 shrink-0" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    {errorMessage}
                  </div>
                  {onSelectQuery && (
                    <QueryHelp
                      errorMessage={errorMessage}
                      tables={tables}
                      onSelectQuery={onSelectQuery}
                    />
                  )}
                </>
              )}

              {i === 2 &&
                step.status === "done" &&
                resultColumns &&
                resultRows && (
                  <>
                    <ResultsTable
                      columns={resultColumns}
                      rows={resultRows}
                      rowCount={resultRowCount ?? 0}
                    />
                    {hasEmptyResult && onSelectQuery && (
                      <QueryHelp
                        rowCount={0}
                        tables={tables}
                        onSelectQuery={onSelectQuery}
                      />
                    )}
                    {!hasEmptyResult && question && sqlText && (
                      <InsightsPanel
                        question={question}
                        sql={sqlText}
                        columns={resultColumns}
                        rows={resultRows}
                        rowCount={resultRowCount ?? 0}
                        onSelectQuery={onSelectQuery}
                      />
                    )}
                  </>
                )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
