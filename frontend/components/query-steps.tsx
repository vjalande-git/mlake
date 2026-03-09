"use client";

import type { StepStatus } from "@/lib/types";
import { ResultsTable } from "./results-table";

interface StepData {
  status: StepStatus;
  title: string;
  time?: string;
  content?: React.ReactNode;
}

interface QueryStepsProps {
  steps: [StepData, StepData, StepData];
  sqlText?: string;
  executionMessage?: string;
  errorMessage?: string;
  errorStep?: number;
  resultColumns?: string[];
  resultRows?: Record<string, unknown>[];
  resultRowCount?: number;
}

const stepIcons = [
  // SQL generation
  <svg key="sql" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="16 18 22 12 16 6" />
    <polyline points="8 6 2 12 8 18" />
  </svg>,
  // Execution
  <svg key="exec" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="5 3 19 12 5 21 5 3" />
  </svg>,
  // Results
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

export function QuerySteps({
  steps,
  sqlText,
  executionMessage,
  errorMessage,
  errorStep,
  resultColumns,
  resultRows,
  resultRowCount,
}: QueryStepsProps) {
  const visibleSteps = steps.filter((s) => s.status !== "pending");
  if (visibleSteps.length === 0) return null;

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
                <div className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-blue-1 bg-code-bg px-4 py-3.5 font-mono text-[13px] leading-relaxed text-code-text">
                  {sqlText}
                </div>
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
                <div className="flex items-start gap-2 rounded-lg border border-error-border bg-error-bg px-4 py-3 text-[13px] text-error">
                  <svg className="mt-0.5 shrink-0" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  {errorMessage}
                </div>
              )}

              {i === 2 &&
                step.status === "done" &&
                resultColumns &&
                resultRows && (
                  <ResultsTable
                    columns={resultColumns}
                    rows={resultRows}
                    rowCount={resultRowCount ?? 0}
                  />
                )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
