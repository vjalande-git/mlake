"use client";

import { useState, useCallback } from "react";
import { Header } from "@/components/header";
import { TableChips } from "@/components/table-chips";
import { QueryInput } from "@/components/query-input";
import { QuerySteps } from "@/components/query-steps";
import { HistoryPanel } from "@/components/history-panel";
import { useToast } from "@/components/toast";
import { useAuth } from "@/components/auth-provider";
import { runQuery as apiRunQuery, fetchHistory, invalidateCache } from "@/lib/api";
import type { StepStatus, HistoryQuery } from "@/lib/types";

interface StepData {
  status: StepStatus;
  title: string;
  time?: string;
}

const INITIAL_STEPS: [StepData, StepData, StepData] = [
  { status: "pending", title: "Generating SQL from your question" },
  { status: "pending", title: "Executing query on Athena" },
  { status: "pending", title: "Results" },
];

export default function Home() {
  const [question, setQuestion] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [steps, setSteps] = useState<[StepData, StepData, StepData]>(INITIAL_STEPS);
  const [sqlText, setSqlText] = useState<string | undefined>();
  const [executionMessage, setExecutionMessage] = useState<string | undefined>();
  const [errorMessage, setErrorMessage] = useState<string | undefined>();
  const [errorStep, setErrorStep] = useState<number | undefined>();
  const [resultColumns, setResultColumns] = useState<string[] | undefined>();
  const [resultRows, setResultRows] = useState<Record<string, unknown>[] | undefined>();
  const [resultRowCount, setResultRowCount] = useState<number | undefined>();

  const [historyVisible, setHistoryVisible] = useState(false);
  const [historyQueries, setHistoryQueries] = useState<HistoryQuery[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const { showToast } = useToast();
  const { user, loading: authLoading } = useAuth();

  const updateStep = useCallback(
    (index: number, update: Partial<StepData>) => {
      setSteps((prev) => {
        const next = [...prev] as [StepData, StepData, StepData];
        next[index] = { ...next[index], ...update };
        return next;
      });
    },
    []
  );

  const resetState = useCallback(() => {
    setSteps([...INITIAL_STEPS] as [StepData, StepData, StepData]);
    setSqlText(undefined);
    setExecutionMessage(undefined);
    setErrorMessage(undefined);
    setErrorStep(undefined);
    setResultColumns(undefined);
    setResultRows(undefined);
    setResultRowCount(undefined);
  }, []);

  const executeQuery = useCallback(async (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed) return;

    setIsRunning(true);
    resetState();

    updateStep(0, { status: "active" });

    const t0 = performance.now();

    try {
      const data = await apiRunQuery(trimmed);
      const t1 = performance.now();
      const totalTime = ((t1 - t0) / 1000).toFixed(1);

      setSqlText(data.sql);
      updateStep(0, { status: "done", time: totalTime });

      updateStep(1, { status: "active" });

      if (data.error) {
        setErrorMessage(data.error);
        setErrorStep(2);
        updateStep(1, { status: "error", time: totalTime });
        return;
      }

      const execTime = data.execution_time_ms
        ? (data.execution_time_ms / 1000).toFixed(1)
        : totalTime;

      setExecutionMessage("Query executed successfully");
      updateStep(1, { status: "done", time: execTime });

      setResultColumns(data.columns);
      setResultRows(data.rows);
      setResultRowCount(data.row_count);
      updateStep(2, { status: "done", time: totalTime });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      setErrorMessage(`Network error: ${message}`);
      setErrorStep(1);
      updateStep(0, { status: "error" });
    } finally {
      setIsRunning(false);
    }
  }, [resetState, updateStep]);

  const handleRunQuery = useCallback(() => {
    if (!isRunning) {
      executeQuery(question);
    }
  }, [question, isRunning, executeQuery]);

  const handleToggleHistory = useCallback(async () => {
    if (historyVisible) {
      setHistoryVisible(false);
      return;
    }

    setHistoryLoading(true);
    setHistoryVisible(true);

    try {
      const data = await fetchHistory(10);
      setHistoryQueries(data.queries || []);
    } catch {
      showToast("Failed to load history");
    } finally {
      setHistoryLoading(false);
    }
  }, [historyVisible, showToast]);

  const handleRefreshCache = useCallback(async () => {
    try {
      await invalidateCache();
      showToast("Schema cache refreshed");
    } catch {
      showToast("Failed to refresh cache");
    }
  }, [showToast]);

  const handleSelectHistory = useCallback(
    (q: string) => {
      setQuestion(q);
      setHistoryVisible(false);
      executeQuery(q);
    },
    [executeQuery]
  );

  if (authLoading) {
    return (
      <div className="mx-auto max-w-[1100px] px-6 py-10">
        <Header onToggleHistory={handleToggleHistory} onRefreshCache={handleRefreshCache} />
        <p className="mt-12 text-center text-sm text-muted">Loading...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-[1100px] px-6 py-10">
        <Header onToggleHistory={handleToggleHistory} onRefreshCache={handleRefreshCache} />
        <div className="mt-20 text-center">
          <p className="text-lg text-muted">Sign in to query your data lake.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1100px] px-6 py-10">
      <Header
        onToggleHistory={handleToggleHistory}
        onRefreshCache={handleRefreshCache}
      />
      <TableChips />
      <HistoryPanel
        visible={historyVisible}
        queries={historyQueries}
        loading={historyLoading}
        onSelectQuery={handleSelectHistory}
      />
      <QueryInput
        value={question}
        onChange={setQuestion}
        onSubmit={handleRunQuery}
        isRunning={isRunning}
      />
      <QuerySteps
        steps={steps}
        sqlText={sqlText}
        executionMessage={executionMessage}
        errorMessage={errorMessage}
        errorStep={errorStep}
        resultColumns={resultColumns}
        resultRows={resultRows}
        resultRowCount={resultRowCount}
      />
    </div>
  );
}
