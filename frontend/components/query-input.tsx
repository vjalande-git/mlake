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
    <div className="mb-8 flex gap-2.5">
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="e.g. Show me the top 10 offers by selling price in UK marketplace"
        maxLength={2000}
        autoComplete="off"
        className="flex-1 rounded-lg border border-border bg-card px-4 py-3 text-[15px] text-text shadow-sm outline-none transition-colors placeholder:text-dimmer focus:border-blue-5 focus:ring-1 focus:ring-blue-2"
      />
      <button
        onClick={onSubmit}
        disabled={isRunning || !value.trim()}
        className="cursor-pointer whitespace-nowrap rounded-lg bg-accent px-7 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-border disabled:text-dimmer"
      >
        {isRunning ? "Running..." : "Query"}
      </button>
    </div>
  );
}
