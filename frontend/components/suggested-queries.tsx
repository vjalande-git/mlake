"use client";

import { useEffect, useState } from "react";
import { fetchTables } from "@/lib/api";

interface SuggestedQueriesProps {
  onSelect: (query: string) => void;
}

interface Suggestion {
  query: string;
  table: string;
}

export function SuggestedQueries({ onSelect }: SuggestedQueriesProps) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);

  useEffect(() => {
    fetchTables()
      .then((data) => {
        const all: Suggestion[] = [];
        for (const table of data.tables || []) {
          for (const q of table.example_queries || []) {
            all.push({ query: q, table: table.name });
          }
        }
        // Pick up to 6, spread across tables
        const picked: Suggestion[] = [];
        const tables = [...new Set(all.map((s) => s.table))];
        let round = 0;
        while (picked.length < 6 && round < 10) {
          for (const t of tables) {
            const remaining = all.filter(
              (s) => s.table === t && !picked.includes(s)
            );
            if (remaining.length > round) {
              picked.push(remaining[round]);
              if (picked.length >= 6) break;
            }
          }
          round++;
        }
        setSuggestions(picked);
      })
      .catch(() => {});
  }, []);

  if (suggestions.length === 0) return null;

  return (
    <div className="mb-10" style={{ animation: "fadeIn 0.4s ease" }}>
      <div className="mb-3 flex items-center gap-2">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-accent"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
        <span className="text-[13px] font-semibold text-heading">
          Try asking
        </span>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {suggestions.map((s) => (
          <button
            key={s.query}
            onClick={() => onSelect(s.query)}
            className="group flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left transition-all hover:border-blue-3 hover:bg-blue-0 hover:shadow-sm"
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
              className="mt-0.5 shrink-0 text-dimmer transition-colors group-hover:text-accent"
            >
              <polyline points="9 18 15 12 9 6" />
            </svg>
            <div>
              <p className="text-[13px] text-text">{s.query}</p>
              <p className="mt-0.5 text-[11px] text-dimmer">{s.table}</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
