"use client";

import { useCallback } from "react";

interface QueryInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  isRunning: boolean;
}

export function QueryInput({
  value,
  onChange,
  onSubmit,
  isRunning,
}: QueryInputProps) {
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        onSubmit();
      }
    },
    [onSubmit]
  );

  return (
    <div className="mb-10">
      <div className="group relative flex items-center overflow-hidden rounded-xl border border-border bg-card shadow-sm transition-all focus-within:border-blue-4 focus-within:shadow-md">
        <div className="pointer-events-none absolute left-4 text-dimmer transition-colors group-focus-within:text-accent">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </div>
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask a question about your data..."
          maxLength={2000}
          autoComplete="off"
          className="flex-1 bg-transparent py-4 pl-11 pr-4 text-[15px] text-text outline-none placeholder:text-dimmer"
        />
        <div className="pr-2.5">
          <button
            onClick={onSubmit}
            disabled={isRunning || !value.trim()}
            className="cursor-pointer whitespace-nowrap rounded-lg bg-gradient-to-r from-blue-8 to-blue-9 px-5 py-2.5 text-[13px] font-semibold text-white shadow-sm transition-all hover:from-blue-9 hover:to-accent hover:shadow-md disabled:cursor-not-allowed disabled:bg-none disabled:bg-border disabled:text-dimmer disabled:shadow-none"
          >
            {isRunning ? (
              <span className="flex items-center gap-2">
                <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                Running
              </span>
            ) : (
              <span className="flex items-center gap-1.5">
                Query
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="5" y1="12" x2="19" y2="12" />
                  <polyline points="12 5 19 12 12 19" />
                </svg>
              </span>
            )}
          </button>
        </div>
      </div>
      <p className="mt-2 text-[11px] text-dimmer">
        Press Enter to query. Natural language is converted to SQL and executed on Athena.
      </p>
    </div>
  );
}
