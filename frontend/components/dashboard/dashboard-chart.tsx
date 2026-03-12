"use client";

import { useState, useEffect, useMemo } from "react";
import {
  BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";
import { runDashboardQuery } from "@/lib/api";
import { formatCell, formatAxisTick, formatTooltipValue } from "@/lib/formatters";

const COLORS = [
  "#3b82f6", "#06b6d4", "#10b981", "#f59e0b", "#ef4444",
  "#8b5cf6", "#ec4899", "#14b8a6",
];

function toNumber(val: unknown): number {
  if (typeof val === "number") return val;
  if (typeof val === "string") {
    const n = parseFloat(val);
    return isNaN(n) ? 0 : n;
  }
  return 0;
}

interface DashboardChartProps {
  title: string;
  sql: string;
  chartType: "bar" | "pie";
  xKey: string;
  yKey: string;
}

export function DashboardChart({ title, sql, chartType, xKey, yKey }: DashboardChartProps) {
  const [data, setData] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    runDashboardQuery(sql)
      .then((res) => {
        if (!cancelled) setData(res.rows);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Query failed");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [sql]);

  const chartData = useMemo(
    () => data.map((row) => ({ ...row, [yKey]: toNumber(row[yKey]) })),
    [data, yKey]
  );

  if (loading) {
    return (
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h3 className="mb-3 text-[13px] font-bold text-heading">{title}</h3>
        <div className="flex h-[250px] items-center justify-center">
          <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-blue-2 border-t-blue-7" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-error-border bg-error-bg p-5">
        <h3 className="mb-2 text-[13px] font-bold text-heading">{title}</h3>
        <p className="text-[12px] text-error">{error}</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <h3 className="mb-3 text-[13px] font-bold text-heading">{title}</h3>
      <div style={{ width: "100%", height: 250 }}>
        <ResponsiveContainer>
          {chartType === "bar" ? (
            <BarChart data={chartData} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey={xKey} tick={{ fontSize: 10 }} interval={0} angle={-30} textAnchor="end" height={60} />
              <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => formatAxisTick(yKey, v)} />
              <Tooltip
                contentStyle={{ fontSize: 12, borderRadius: 8 }}
                formatter={(value: unknown) => [formatTooltipValue(yKey, value), yKey]}
              />
              <Bar dataKey={yKey} fill={COLORS[0]} radius={[4, 4, 0, 0]} />
            </BarChart>
          ) : (
            <PieChart>
              <Pie
                data={chartData}
                dataKey={yKey}
                nameKey={xKey}
                cx="50%"
                cy="50%"
                outerRadius={90}
                label={({ name, percent }: { name?: string; percent?: number }) =>
                  `${name ?? ""} ${((percent ?? 0) * 100).toFixed(0)}%`
                }
                labelLine={{ strokeWidth: 1 }}
              >
                {chartData.map((_, i) => (
                  <Cell key={i} fill={COLORS[i % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{ fontSize: 12, borderRadius: 8 }}
                formatter={(value: unknown) => [formatTooltipValue(yKey, value), yKey]}
              />
            </PieChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
