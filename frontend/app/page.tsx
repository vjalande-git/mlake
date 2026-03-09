"use client";

import { useState, useCallback, useEffect } from "react";
import { Header } from "@/components/header";
import { TableChips } from "@/components/table-chips";
import { QueryInput } from "@/components/query-input";
import { QuerySteps } from "@/components/query-steps";
import { SuggestedQueries } from "@/components/suggested-queries";
import { HistoryPanel } from "@/components/history-panel";
import { useToast } from "@/components/toast";
import { useAuth } from "@/components/auth-provider";
import { runQuery as apiRunQuery, fetchHistory, invalidateCache, fetchTables } from "@/lib/api";
import type { StepStatus, HistoryQuery, TableInfo } from "@/lib/types";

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

  const [hasQueried, setHasQueried] = useState(false);
  const [historyVisible, setHistoryVisible] = useState(false);
  const [historyQueries, setHistoryQueries] = useState<HistoryQuery[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [tables, setTables] = useState<TableInfo[]>([]);

  const { showToast } = useToast();
  const { user, loading: authLoading, signIn } = useAuth();

  useEffect(() => {
    fetchTables()
      .then((data) => setTables(data.tables || []))
      .catch(() => {});
  }, []);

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
    setHasQueried(true);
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

  const handleGoHome = useCallback(() => {
    setQuestion("");
    setHasQueried(false);
    setHistoryVisible(false);
    resetState();
  }, [resetState]);

  const handleRunQuery = useCallback(() => {
    if (!isRunning) {
      executeQuery(question);
    }
  }, [question, isRunning, executeQuery]);

  const handleSelectSuggestion = useCallback(
    (q: string) => {
      setQuestion(q);
      executeQuery(q);
    },
    [executeQuery]
  );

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
      <div className="mx-auto max-w-[960px] px-6 py-12">
        <Header onToggleHistory={handleToggleHistory} onRefreshCache={handleRefreshCache} onGoHome={handleGoHome} />
        <div className="mt-24 flex flex-col items-center gap-3">
          <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-blue-2 border-t-blue-7" />
          <p className="text-[13px] text-dimmer">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-[960px] px-6 py-12">
        <Header onToggleHistory={handleToggleHistory} onRefreshCache={handleRefreshCache} onGoHome={handleGoHome} />
        <div className="mt-24 flex flex-col items-center gap-4">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-7 to-sea-8 shadow-md">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
              <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
              <line x1="12" y1="22.08" x2="12" y2="12" />
            </svg>
          </div>
          <h2 className="text-lg font-bold text-heading">Welcome to Data Lake</h2>
          <p className="text-[14px] text-muted">Sign in to query your data in plain English.</p>
          <button
            onClick={signIn}
            className="mt-2 cursor-pointer rounded-xl bg-gradient-to-r from-blue-8 to-sea-8 px-6 py-3 text-[14px] font-semibold text-white shadow-md transition-all hover:from-blue-9 hover:to-accent hover:shadow-lg"
          >
            Sign In
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[960px] px-6 py-12">
      <Header
        onToggleHistory={handleToggleHistory}
        onRefreshCache={handleRefreshCache}
        onGoHome={handleGoHome}
      />
      <TableChips onSelectQuery={handleSelectSuggestion} />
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
        onSelectSuggestion={handleSelectSuggestion}
        isRunning={isRunning}
      />
      {!hasQueried && (
        <SuggestedQueries onSelect={handleSelectSuggestion} />
      )}
      <QuerySteps
        steps={steps}
        sqlText={sqlText}
        executionMessage={executionMessage}
        errorMessage={errorMessage}
        errorStep={errorStep}
        resultColumns={resultColumns}
        resultRows={resultRows}
        resultRowCount={resultRowCount}
        tables={tables}
        onSelectQuery={handleSelectSuggestion}
      />
    </div>
  );
}
