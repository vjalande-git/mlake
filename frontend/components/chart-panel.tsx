"use client";

import { useState, useCallback, useMemo } from "react";
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  AreaChart, Area, ScatterChart, Scatter,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import { recommendVisualization } from "@/lib/api";
import type { VisualizeResponse } from "@/lib/types";
import { formatAxisTick, formatTooltipValue } from "@/lib/formatters";

interface ChartPanelProps {
  question: string;
  sql: string;
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
}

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

export function ChartPanel({ question, sql, columns, rows, rowCount }: ChartPanelProps) {
  const [config, setConfig] = useState<VisualizeResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleVisualize = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await recommendVisualization({
        question, sql, columns, rows, row_count: rowCount,
      });
      setConfig(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate chart");
    } finally {
      setLoading(false);
    }
  }, [question, sql, columns, rows, rowCount]);

  const chartData = useMemo(() => {
    if (!config || config.chart_type === "none") return [];
    return rows.map((row) => {
      const point: Record<string, unknown> = {};
      if (config.x_axis) point[config.x_axis] = row[config.x_axis];
      for (const y of config.y_axis || []) {
        point[y] = toNumber(row[y]);
      }
      return point;
    });
  }, [config, rows]);

  if (!config && !loading && !error) {
    return (
      <button
        onClick={handleVisualize}
        className="flex cursor-pointer items-center gap-2 rounded-xl border border-blue-2 bg-gradient-to-r from-sea-0 to-blue-0 px-4 py-2.5 text-[13px] font-semibold text-accent shadow-sm transition-all hover:border-blue-4 hover:shadow-md"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
        Visualize
      </button>
    );
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-blue-2 bg-gradient-to-r from-sea-0 to-blue-0 px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-2 border-t-blue-7" />
          <span className="text-[13px] font-medium text-accent">Picking the best chart...</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-error-border bg-error-bg px-5 py-4">
        <p className="text-[13px] text-error">{error}</p>
        <button onClick={handleVisualize} className="mt-2 cursor-pointer text-[12px] font-medium text-blue-9 underline hover:text-accent">
          Try again
        </button>
      </div>
    );
  }

  if (!config || config.chart_type === "none") {
    return (
      <div className="rounded-xl border border-blue-1 bg-blue-0 px-4 py-3 text-[13px] text-muted">
        {config?.reason || "This data isn't suitable for charting."}
      </div>
    );
  }

  const xKey = config.x_axis!;
  const yKeys = config.y_axis || [];
  const yTickFormatter = (value: unknown) => formatAxisTick(yKeys[0] || "", value);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tooltipFormatter = (value: any, name: any) => [formatTooltipValue(String(name ?? ""), value), name];

  return (
    <div
      className="rounded-xl border border-blue-2 bg-card px-5 py-4"
      style={{ animation: "fadeIn 0.3s ease" }}
    >
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-9">
            <line x1="18" y1="20" x2="18" y2="10" />
            <line x1="12" y1="20" x2="12" y2="4" />
            <line x1="6" y1="20" x2="6" y2="14" />
          </svg>
          <span className="text-[13px] font-bold text-heading">{config.title || "Chart"}</span>
        </div>
        <span className="rounded-full bg-blue-0 px-2 py-0.5 text-[10px] font-medium text-blue-9">
          {config.chart_type}
        </span>
      </div>

      <div style={{ width: "100%", height: 300 }}>
        <ResponsiveContainer>
          {config.chart_type === "bar" ? (
            <BarChart data={chartData} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey={xKey} tick={{ fontSize: 11 }} interval={chartData.length > 20 ? Math.floor(chartData.length / 10) : 0} />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={yTickFormatter} />
              <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={tooltipFormatter} />
              {yKeys.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
              {yKeys.map((y, i) => (
                <Bar key={y} dataKey={y} fill={COLORS[i % COLORS.length]} radius={[4, 4, 0, 0]} />
              ))}
            </BarChart>
          ) : config.chart_type === "line" ? (
            <LineChart data={chartData} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey={xKey} tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={yTickFormatter} />
              <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={tooltipFormatter} />
              {yKeys.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
              {yKeys.map((y, i) => (
                <Line key={y} type="monotone" dataKey={y} stroke={COLORS[i % COLORS.length]} strokeWidth={2} dot={{ r: 3 }} />
              ))}
            </LineChart>
          ) : config.chart_type === "area" ? (
            <AreaChart data={chartData} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey={xKey} tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={yTickFormatter} />
              <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={tooltipFormatter} />
              {yKeys.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
              {yKeys.map((y, i) => (
                <Area key={y} type="monotone" dataKey={y} fill={COLORS[i % COLORS.length]} fillOpacity={0.3} stroke={COLORS[i % COLORS.length]} strokeWidth={2} />
              ))}
            </AreaChart>
          ) : config.chart_type === "scatter" ? (
            <ScatterChart margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey={xKey} name={config.x_label || xKey} tick={{ fontSize: 11 }} />
              <YAxis dataKey={yKeys[0]} name={config.y_label || yKeys[0]} tick={{ fontSize: 11 }} />
              <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
              <Scatter data={chartData} fill={COLORS[0]} />
            </ScatterChart>
          ) : config.chart_type === "pie" ? (
            <PieChart>
              <Pie
                data={chartData}
                dataKey={yKeys[0]}
                nameKey={xKey}
                cx="50%"
                cy="50%"
                outerRadius={100}
                label={({ name, percent }: { name?: string; percent?: number }) => `${name ?? ""} ${((percent ?? 0) * 100).toFixed(0)}%`}
                labelLine={{ strokeWidth: 1 }}
              >
                {chartData.map((_, i) => (
                  <Cell key={i} fill={COLORS[i % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
            </PieChart>
          ) : null}
        </ResponsiveContainer>
      </div>

      {config.reason && (
        <p className="mt-2 text-[11px] text-dimmer">{config.reason}</p>
      )}
    </div>
  );
}
