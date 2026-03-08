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
    <div className="mb-6 flex flex-wrap items-center gap-2">
      {tables.map((table) => {
        const isDynamo = table.source_type === "dynamodb";
        const dotColor = isDynamo ? "bg-warning" : "bg-blue-7";
        const colCount = table.columns?.length ?? 0;

        return (
          <span
            key={table.name}
            className="flex items-center rounded-full border border-border bg-card px-3 py-[5px] text-xs font-medium text-muted shadow-sm"
          >
            <span
              className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${dotColor}`}
            />
            {table.name}
            <span className="ml-1 text-dimmer">({colCount} cols)</span>
          </span>
        );
      })}
    </div>
  );
}
