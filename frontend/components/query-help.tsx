"use client";

import type { TableInfo } from "@/lib/types";

interface QueryHelpProps {
  errorMessage?: string;
  rowCount?: number;
  tables: TableInfo[];
  onSelectQuery: (query: string) => void;
}

export function QueryHelp({
  errorMessage,
  rowCount,
  tables,
  onSelectQuery,
}: QueryHelpProps) {
  const isError = !!errorMessage;
  const isEmptyResult = !isError && rowCount === 0;

  if (!isError && !isEmptyResult) return null;

  const tableNames = tables.map((t) => t.name);
  const relatedExamples = getRelatedExamples(tables, 3);

  return (
    <div
      className="mt-3 rounded-xl border border-blue-1 bg-blue-0 p-4"
      style={{ animation: "fadeIn 0.3s ease" }}
    >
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
          className="text-blue-7"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
        <span className="text-[13px] font-semibold text-heading">
          {isError ? "Query failed — here are some tips" : "No results returned"}
        </span>
      </div>

      <div className="mb-3 space-y-1.5 text-[13px] text-muted">
        {isError && (
          <>
            <p>Try rephrasing your question in simpler terms.</p>
            <p>
              Available tables:{" "}
              {tableNames.map((name, i) => (
                <span key={name}>
                  <code className="rounded bg-card px-1.5 py-0.5 text-[12px] text-accent">
                    {name}
                  </code>
                  {i < tableNames.length - 1 ? " " : ""}
                </span>
              ))}
            </p>
          </>
        )}
        {isEmptyResult && (
          <>
            <p>The query ran successfully but returned no rows.</p>
            <p>Try broadening your filters or checking that the table and column names match the data.</p>
          </>
        )}
      </div>

      {relatedExamples.length > 0 && (
        <div>
          <p className="mb-2 text-[12px] font-semibold text-subtitle">
            Try a different question
          </p>
          <div className="flex flex-col gap-1.5">
            {relatedExamples.map((ex) => (
              <button
                key={ex.query}
                onClick={() => onSelectQuery(ex.query)}
                className="group flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-left transition-all hover:border-blue-3 hover:shadow-sm"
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
                  className="shrink-0 text-dimmer transition-colors group-hover:text-accent"
                >
                  <polyline points="9 18 15 12 9 6" />
                </svg>
                <span className="text-[13px] text-text">{ex.query}</span>
                <span className="ml-auto text-[11px] text-dimmer">{ex.table}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function getRelatedExamples(
  tables: TableInfo[],
  count: number
): { query: string; table: string }[] {
  const all: { query: string; table: string }[] = [];
  for (const table of tables) {
    for (const q of table.example_queries || []) {
      all.push({ query: q, table: table.name });
    }
  }
  const shuffled = all.sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count);
}
