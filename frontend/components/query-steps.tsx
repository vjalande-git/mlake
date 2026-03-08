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

function StepNumber({ status, number }: { status: StepStatus; number: number }) {
  const colorMap: Record<StepStatus, string> = {
    pending: "bg-border text-muted",
    active: "bg-blue-7 text-white",
    done: "bg-success text-white",
    error: "bg-error text-white",
  };

  return (
    <div
      className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${colorMap[status]}`}
    >
      {status === "active" ? (
        <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-2 border-t-blue-7" />
      ) : (
        number
      )}
    </div>
  );
}

function Spinner() {
  return (
    <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-2 border-t-blue-7" />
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
    <div className="flex flex-col gap-5">
      {steps.map((step, i) => {
        if (step.status === "pending") return null;

        return (
          <div
            key={i}
            className="overflow-hidden rounded-xl border border-border bg-card shadow-sm"
            style={{ animation: "fadeIn 0.3s ease" }}
          >
            <div className="flex items-center gap-2.5 border-b border-border px-[18px] py-3.5">
              <StepNumber status={step.status} number={i + 1} />
              <span className="text-[13px] font-medium text-subtitle">
                {step.title}
              </span>
              {step.time && (
                <span className="ml-auto font-mono text-xs text-dimmer">
                  {step.time}s
                </span>
              )}
            </div>
            <div className="px-[18px] py-4">
              {step.status === "active" && <Spinner />}

              {i === 0 && step.status === "done" && sqlText && (
                <div className="overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-blue-1 bg-code-bg px-4 py-3.5 font-mono text-[13px] leading-relaxed text-code-text">
                  {sqlText}
                </div>
              )}

              {i === 0 && step.status === "error" && errorStep === 1 && errorMessage && (
                <div className="rounded-md border border-error-border bg-error-bg px-3.5 py-2.5 text-[13px] text-error">
                  {errorMessage}
                </div>
              )}

              {i === 1 && step.status === "done" && executionMessage && (
                <span className="text-[13px] font-medium text-success">
                  {executionMessage}
                </span>
              )}

              {i === 1 && step.status === "error" && errorStep === 2 && errorMessage && (
                <div className="rounded-md border border-error-border bg-error-bg px-3.5 py-2.5 text-[13px] text-error">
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
