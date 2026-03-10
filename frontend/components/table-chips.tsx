"use client";

import { useEffect, useState, useRef } from "react";
import { fetchTables } from "@/lib/api";
import type { TableInfo } from "@/lib/types";

interface TableChipsProps {
  onSelectQuery?: (query: string) => void;
}

export function TableChips({ onSelectQuery }: TableChipsProps) {
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [expandedTable, setExpandedTable] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchTables()
      .then((data) => setTables(data.tables || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!expandedTable) return;

    function handleClickOutside(e: MouseEvent) {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setExpandedTable(null);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [expandedTable]);

  if (tables.length === 0) return null;

  const expanded = tables.find((t) => t.name === expandedTable);

  return (
    <div className="mb-8">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-[12px] font-medium uppercase tracking-wider text-white/50">
          Tables
        </span>
        {tables.map((table) => {
          const isDynamo = table.source_type === "dynamodb";
          const dotColor = isDynamo
            ? "bg-gradient-to-r from-warning to-amber-400"
            : "bg-gradient-to-r from-blue-6 to-sea-6";
          const colCount = table.columns?.length ?? 0;
          const isExpanded = expandedTable === table.name;

          return (
            <button
              key={table.name}
              onClick={() => setExpandedTable(isExpanded ? null : table.name)}
              className={`group flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-[5px] text-[12px] font-medium shadow-sm backdrop-blur-sm transition-all ${
                isExpanded
                  ? "border-white/40 bg-white/25 text-white shadow-md"
                  : "border-white/20 bg-white/10 text-white/80 hover:border-white/30 hover:bg-white/20 hover:shadow-md"
              }`}
            >
              <span
                className={`inline-block h-[7px] w-[7px] rounded-full ${dotColor}`}
              />
              {table.name}
              <span className={`transition-colors ${isExpanded ? "text-white/70" : "text-white/40 group-hover:text-white/60"}`}>
                {colCount}
              </span>
            </button>
          );
        })}
      </div>

      {expanded && (
        <div
          ref={popoverRef}
          className="mt-2 overflow-hidden rounded-xl border border-border bg-card shadow-lg"
          style={{ animation: "slideDown 0.2s ease" }}
        >
          <div className="border-b border-border px-5 py-3">
            <div className="flex items-center gap-2">
              <h3 className="text-[14px] font-bold text-heading">{expanded.name}</h3>
              <span className="rounded-md bg-blue-0 px-2 py-0.5 text-[11px] font-medium text-blue-8">
                {expanded.source_type}
              </span>
              <span className="rounded-md bg-blue-0 px-2 py-0.5 text-[11px] font-medium text-blue-8">
                {expanded.columns?.length ?? 0} columns
              </span>
            </div>
          </div>

          <div className="max-h-[320px] overflow-y-auto px-5 py-3">
            <table className="w-full text-[12px]">
              <thead>
                <tr>
                  <th className="pb-2 pr-4 text-left font-semibold uppercase tracking-wider text-dimmer">
                    Column
                  </th>
                  <th className="pb-2 pr-4 text-left font-semibold uppercase tracking-wider text-dimmer">
                    Type
                  </th>
                  <th className="pb-2 text-left font-semibold uppercase tracking-wider text-dimmer">
                    Description
                  </th>
                </tr>
              </thead>
              <tbody>
                {(expanded.columns || []).map((col) => (
                  <tr key={col.name} className="border-t border-row-border">
                    <td className="py-1.5 pr-4 font-mono text-accent">{col.name}</td>
                    <td className="py-1.5 pr-4 text-muted">{col.type}</td>
                    <td className="py-1.5 text-muted">{col.comment || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {expanded.example_queries && expanded.example_queries.length > 0 && (
            <div className="border-t border-border px-5 py-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-dimmer">
                Example queries
              </p>
              <div className="flex flex-wrap gap-1.5">
                {expanded.example_queries.map((q) => (
                  <button
                    key={q}
                    onClick={() => {
                      setExpandedTable(null);
                      onSelectQuery?.(q);
                    }}
                    className="cursor-pointer rounded-lg border border-border bg-blue-0 px-3 py-1.5 text-[12px] text-text transition-all hover:border-blue-3 hover:bg-card hover:shadow-sm"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
