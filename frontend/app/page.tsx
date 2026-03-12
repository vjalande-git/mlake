"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { Header } from "@/components/header";
import { TableChips } from "@/components/table-chips";
import { QueryInput } from "@/components/query-input";
import { TimelineCard } from "@/components/timeline-card";
import { SuggestedQueries } from "@/components/suggested-queries";
import { HistoryPanel } from "@/components/history-panel";
import { SavedQueriesPanel } from "@/components/saved-queries-panel";
import { useToast } from "@/components/toast";
import { useAuth } from "@/components/auth-provider";
import { runQuery as apiRunQuery, fetchHistory, invalidateCache, fetchTables } from "@/lib/api";
import type { HistoryQuery, TableInfo, TimelineEntry } from "@/lib/types";

let entryCounter = 0;
function newEntryId() {
  return `entry-${++entryCounter}-${Date.now()}`;
}

export default function Home() {
  const [question, setQuestion] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);

  const [historyVisible, setHistoryVisible] = useState(false);
  const [historyQueries, setHistoryQueries] = useState<HistoryQuery[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [savedVisible, setSavedVisible] = useState(false);
  const [tables, setTables] = useState<TableInfo[]>([]);

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [needsNewPassword, setNeedsNewPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");

  const { showToast } = useToast();
  const { user, loading: authLoading, signIn, confirmNewPassword } = useAuth();
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!user) return;
    fetchTables()
      .then((data) => setTables(data.tables || []))
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (timeline.length > 0) {
      setTimeout(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      }, 100);
    }
  }, [timeline.length]);

  const executeQuery = useCallback(async (queryText: string, parentId?: string) => {
    const trimmed = queryText.trim();
    if (!trimmed) return;

    const entryId = newEntryId();

    const newEntry: TimelineEntry = {
      id: entryId,
      question: trimmed,
      status: "generating",
      triggeredBy: parentId,
    };

    setTimeline((prev) => [...prev, newEntry]);
    setIsRunning(true);

    const t0 = performance.now();

    try {
      const data = await apiRunQuery(trimmed, (sql) => {
        setTimeline((prev) =>
          prev.map((e) =>
            e.id === entryId ? { ...e, sql, status: "executing" } : e
          )
        );
      });
      const elapsed = performance.now() - t0;

      setTimeline((prev) =>
        prev.map((e) =>
          e.id === entryId
            ? {
                ...e,
                sql: data.sql,
                status: data.error ? "error" : "done",
                columns: data.columns,
                rows: data.rows,
                rowCount: data.row_count,
                truncated: data.truncated,
                downloadUrl: data.download_url ?? undefined,
                executionTimeMs: data.execution_time_ms || Math.round(elapsed),
                error: data.error ?? undefined,
              }
            : e
        )
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      setTimeline((prev) =>
        prev.map((e) =>
          e.id === entryId
            ? { ...e, status: "error", error: `Network error: ${message}` }
            : e
        )
      );
    } finally {
      setIsRunning(false);
    }
  }, []);

  const handleGoHome = useCallback(() => {
    setQuestion("");
    setTimeline([]);
    setHistoryVisible(false);
    setSavedVisible(false);
  }, []);

  const handleToggleSaved = useCallback(() => {
    setSavedVisible((v) => !v);
    if (!savedVisible) setHistoryVisible(false);
  }, [savedVisible]);

  const handleSelectSaved = useCallback(
    (q: string) => {
      setQuestion("");
      setSavedVisible(false);
      executeQuery(q);
    },
    [executeQuery]
  );

  const handleRunQuery = useCallback(() => {
    if (!isRunning) {
      executeQuery(question);
      setQuestion("");
    }
  }, [question, isRunning, executeQuery]);

  const handleSelectSuggestion = useCallback(
    (q: string) => {
      setQuestion("");
      executeQuery(q);
    },
    [executeQuery]
  );

  const handleFollowUp = useCallback(
    (q: string, parentId?: string) => {
      setQuestion("");
      executeQuery(q, parentId);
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
      setQuestion("");
      setHistoryVisible(false);
      executeQuery(q);
    },
    [executeQuery]
  );

  if (authLoading) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div
          className="absolute inset-0 bg-cover bg-center bg-no-repeat"
          style={{ backgroundImage: "url('/lake-bg.jpg')" }}
        />
        <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px]" />
        <div className="relative z-10 flex flex-col items-center gap-3">
          <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-white/30 border-t-white" />
          <p className="text-[13px] text-white/70">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    const handleLogin = async (e: React.FormEvent) => {
      e.preventDefault();
      setLoginError("");
      setLoginLoading(true);
      try {
        const result = await signIn(loginEmail, loginPassword);
        if (result.nextStep === "NEW_PASSWORD_REQUIRED") {
          setNeedsNewPassword(true);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Sign in failed";
        setLoginError(msg);
      } finally {
        setLoginLoading(false);
      }
    };

    const handleNewPassword = async (e: React.FormEvent) => {
      e.preventDefault();
      setLoginError("");
      setLoginLoading(true);
      try {
        await confirmNewPassword(newPassword);
        setNeedsNewPassword(false);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Password change failed";
        setLoginError(msg);
      } finally {
        setLoginLoading(false);
      }
    };

    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div
          className="absolute inset-0 bg-cover bg-center bg-no-repeat"
          style={{ backgroundImage: "url('/lake-bg.jpg')" }}
        />
        <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px]" />

        <div className="relative z-10 flex w-full max-w-sm flex-col items-center gap-5 rounded-3xl border border-white/20 bg-white/10 px-10 py-10 shadow-2xl backdrop-blur-xl">
          <img src="/mlake.png" alt="M Lake" className="h-16 w-16 rounded-2xl shadow-lg" />
          <h2 className="text-xl font-bold text-white drop-shadow-md">
            {needsNewPassword ? "Set New Password" : "Welcome to M Lake"}
          </h2>
          <p className="text-[13px] text-white/70">
            {needsNewPassword
              ? "You must set a new password to continue."
              : "Sign in to query your data in plain English."}
          </p>

          {loginError && (
            <div className="w-full rounded-xl border border-red-400/30 bg-red-500/20 px-4 py-2.5 text-[13px] text-red-200 backdrop-blur-sm">
              {loginError}
            </div>
          )}

          {needsNewPassword ? (
            <form onSubmit={handleNewPassword} className="flex w-full flex-col gap-3">
              <input
                type="password"
                placeholder="New password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                className="w-full rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-[14px] text-white placeholder-white/40 backdrop-blur-sm outline-none transition-all focus:border-white/40 focus:bg-white/15"
              />
              <button
                type="submit"
                disabled={loginLoading}
                className="mt-1 w-full cursor-pointer rounded-xl bg-white/20 py-3 text-[14px] font-semibold text-white shadow-lg backdrop-blur-sm border border-white/30 transition-all hover:bg-white/30 hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loginLoading ? "Updating..." : "Set Password"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="flex w-full flex-col gap-3">
              <input
                type="email"
                placeholder="Email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
                autoComplete="email"
                className="w-full rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-[14px] text-white placeholder-white/40 backdrop-blur-sm outline-none transition-all focus:border-white/40 focus:bg-white/15"
              />
              <input
                type="password"
                placeholder="Password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="w-full rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-[14px] text-white placeholder-white/40 backdrop-blur-sm outline-none transition-all focus:border-white/40 focus:bg-white/15"
              />
              <button
                type="submit"
                disabled={loginLoading}
                className="mt-1 w-full cursor-pointer rounded-xl bg-white/20 py-3 text-[14px] font-semibold text-white shadow-lg backdrop-blur-sm border border-white/30 transition-all hover:bg-white/30 hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loginLoading ? "Signing in..." : "Sign In"}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const hasQueried = timeline.length > 0;

  return (
    <div className="relative min-h-screen">
      <div
        className="fixed inset-0 bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: "url('/lake-bg.jpg')" }}
      />
      <div className="fixed inset-0 bg-black/40 backdrop-blur-[2px]" />

      <div className="relative z-10 mx-auto max-w-[960px] px-6 py-12">
      <Header
        onToggleHistory={handleToggleHistory}
        onRefreshCache={handleRefreshCache}
        onGoHome={handleGoHome}
        onToggleSaved={handleToggleSaved}
      />
      <TableChips onSelectQuery={handleSelectSuggestion} />
      <SavedQueriesPanel
        visible={savedVisible}
        onSelectQuery={handleSelectSaved}
      />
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

      {hasQueried && (
        <div className="mt-6 space-y-6">
          {timeline.map((entry, i) => (
            <TimelineCard
              key={entry.id}
              entry={entry}
              tables={tables}
              onFollowUp={(q) => handleFollowUp(q, entry.id)}
              isLatest={i === timeline.length - 1}
            />
          ))}
          <div ref={bottomRef} />
        </div>
      )}
      </div>
    </div>
  );
}
