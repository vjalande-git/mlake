"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchTables } from "@/lib/api";

interface Suggestion {
  query: string;
  table: string;
}

interface QueryInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onSelectSuggestion?: (query: string) => void;
  isRunning: boolean;
}

export function QueryInput({
  value,
  onChange,
  onSubmit,
  onSelectSuggestion,
  isRunning,
}: QueryInputProps) {
  const [allSuggestions, setAllSuggestions] = useState<Suggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchTables()
      .then((data) => {
        const suggestions: Suggestion[] = [];
        for (const table of data.tables || []) {
          for (const q of table.example_queries || []) {
            suggestions.push({ query: q, table: table.name });
          }
        }
        setAllSuggestions(suggestions);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const trimmed = value.trim().toLowerCase();
  const filtered =
    trimmed.length >= 2
      ? allSuggestions.filter((s) =>
          s.query.toLowerCase().includes(trimmed)
        )
      : [];

  const shouldShow = showSuggestions && filtered.length > 0 && !isRunning;

  const handleSelect = useCallback(
    (query: string) => {
      setShowSuggestions(false);
      setActiveIndex(-1);
      if (onSelectSuggestion) {
        onSelectSuggestion(query);
      } else {
        onChange(query);
        onSubmit();
      }
    },
    [onChange, onSubmit, onSelectSuggestion]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (shouldShow) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setActiveIndex((prev) => (prev + 1) % filtered.length);
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setActiveIndex((prev) => (prev <= 0 ? filtered.length - 1 : prev - 1));
          return;
        }
        if (e.key === "Enter" && activeIndex >= 0) {
          e.preventDefault();
          handleSelect(filtered[activeIndex].query);
          return;
        }
        if (e.key === "Escape") {
          setShowSuggestions(false);
          setActiveIndex(-1);
          return;
        }
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        onSubmit();
      }
    },
    [onSubmit, shouldShow, activeIndex, filtered, handleSelect]
  );

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onChange(e.target.value);
      setShowSuggestions(true);
      setActiveIndex(-1);
    },
    [onChange]
  );

  return (
    <div className="mb-10" ref={containerRef}>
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
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onFocus={() => setShowSuggestions(true)}
          placeholder="Ask a question about your data..."
          maxLength={2000}
          autoComplete="off"
          role="combobox"
          aria-expanded={shouldShow}
          aria-haspopup="listbox"
          aria-activedescendant={activeIndex >= 0 ? `suggestion-${activeIndex}` : undefined}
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

      {shouldShow && (
        <div
          ref={listRef}
          role="listbox"
          className="absolute z-10 mt-1 max-h-[280px] w-full max-w-[912px] overflow-y-auto rounded-xl border border-border bg-card shadow-lg"
          style={{ animation: "slideDown 0.15s ease" }}
        >
          {filtered.slice(0, 8).map((s, i) => (
            <button
              key={`${s.table}-${s.query}`}
              id={`suggestion-${i}`}
              role="option"
              aria-selected={i === activeIndex}
              onClick={() => handleSelect(s.query)}
              className={`flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                i === activeIndex
                  ? "bg-blue-0 text-accent"
                  : "text-text hover:bg-blue-0"
              }`}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="shrink-0 text-dimmer"
              >
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <span className="flex-1 text-[13px]">{s.query}</span>
              <span className="shrink-0 rounded-md bg-blue-0 px-2 py-0.5 text-[11px] font-medium text-blue-8">
                {s.table}
              </span>
            </button>
          ))}
        </div>
      )}

      <p className="mt-2 text-[11px] text-dimmer">
        Press Enter to query. Natural language is converted to SQL and executed on Athena.
      </p>
    </div>
  );
}
