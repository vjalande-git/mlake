"use client";

import { useEffect, useState } from "react";
import { fetchTables } from "@/lib/api";
import type { TableInfo } from "@/lib/types";

export function TableChips() {
  const [tables, setTables] = useState<TableInfo[]>([]);

  useEffect(() => {
    fetchTables()
      .then((data) => setTables(data.tables || []))
      .catch(() => {});
  }, []);

  if (tables.length === 0) return null;

  return (
    <div className="mb-8 flex flex-wrap items-center gap-2">
      <span className="mr-1 text-[12px] font-medium uppercase tracking-wider text-dimmer">
        Tables
      </span>
      {tables.map((table) => {
        const isDynamo = table.source_type === "dynamodb";
        const dotColor = isDynamo
          ? "bg-gradient-to-r from-warning to-amber-400"
          : "bg-gradient-to-r from-blue-6 to-sea-6";
        const colCount = table.columns?.length ?? 0;

        return (
          <span
            key={table.name}
            className="group flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-[5px] text-[12px] font-medium text-subtitle shadow-sm transition-all hover:border-blue-3 hover:shadow-md"
          >
            <span
              className={`inline-block h-[7px] w-[7px] rounded-full ${dotColor}`}
            />
            {table.name}
            <span className="text-dimmer transition-colors group-hover:text-muted">
              {colCount}
            </span>
          </span>
        );
      })}
    </div>
  );
}
