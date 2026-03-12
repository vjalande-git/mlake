"use client";

interface KpiCardProps {
  label: string;
  value: string | null;
  loading: boolean;
  icon?: React.ReactNode;
  trend?: "up" | "down" | "neutral";
}

export function KpiCard({ label, value, loading, icon, trend }: KpiCardProps) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm transition-shadow hover:shadow-md">
      <div className="mb-2 flex items-center gap-2">
        {icon && <span className="text-blue-9">{icon}</span>}
        <span className="text-[12px] font-medium text-muted">{label}</span>
      </div>
      {loading ? (
        <div className="h-8 w-24 animate-pulse rounded-lg bg-blue-0" />
      ) : (
        <div className="flex items-end gap-2">
          <span className="text-2xl font-bold text-heading">{value ?? "--"}</span>
          {trend && trend !== "neutral" && (
            <span className={`text-[12px] font-medium ${trend === "up" ? "text-success" : "text-error"}`}>
              {trend === "up" ? "\u2191" : "\u2193"}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
