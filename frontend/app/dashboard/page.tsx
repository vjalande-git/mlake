"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { DashboardChart } from "@/components/dashboard/dashboard-chart";
import { DashboardTable } from "@/components/dashboard/dashboard-table";
import { runDashboardQuery } from "@/lib/api";
import { formatCell } from "@/lib/formatters";

const DB = "mlc_data_lake";
const TABLE = `${DB}.items_compacted`;
const TODAY = "date_format(current_date, '%Y-%m-%d')";

const LATEST_CTE = `WITH latest AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY itemid, sortkey ORDER BY _event_timestamp DESC) AS rn
  FROM ${TABLE}
  WHERE _event_type != 'REMOVE' AND dt = ${TODAY}
)`;

const QUERIES = {
  totalItems: `${LATEST_CTE} SELECT COUNT(DISTINCT itemid) AS total_items FROM latest WHERE rn = 1 AND sortkey = 'itemInfo'`,
  totalBrands: `${LATEST_CTE} SELECT COUNT(DISTINCT brandname) AS total_brands FROM latest WHERE rn = 1 AND brandname IS NOT NULL AND brandname != ''`,
  avgMargin: `${LATEST_CTE} SELECT AVG(margin_percentage) AS avg_margin_pct FROM latest WHERE rn = 1 AND sortkey LIKE 'offer#%' AND margin_percentage IS NOT NULL`,
  negativeMarginBrands: `${LATEST_CTE} SELECT COUNT(DISTINCT brandname) AS brand_count FROM (SELECT brandname, AVG(margin_percentage) AS avg_margin FROM latest WHERE rn = 1 AND sortkey LIKE 'offer#%' AND margin_percentage IS NOT NULL GROUP BY brandname HAVING AVG(margin_percentage) < 0) t`,
  marginByMarketplace: `${LATEST_CTE} SELECT regexp_extract(sortkey, 'offer#([^#]+)', 1) AS marketplace, AVG(margin_percentage) AS avg_margin_pct FROM latest WHERE rn = 1 AND sortkey LIKE 'offer#%' AND margin_percentage IS NOT NULL GROUP BY regexp_extract(sortkey, 'offer#([^#]+)', 1) ORDER BY avg_margin_pct DESC`,
  costBreakdown: `${LATEST_CTE} SELECT 'Marketplace' AS category, SUM(cost_marketplace) AS total FROM latest WHERE rn = 1 AND sortkey LIKE 'offer#%' UNION ALL SELECT 'COGS', SUM(cost_cogs) FROM latest WHERE rn = 1 AND sortkey LIKE 'offer#%' UNION ALL SELECT 'Marketing', SUM(cost_marketing) FROM latest WHERE rn = 1 AND sortkey LIKE 'offer#%' UNION ALL SELECT 'Fulfillment', SUM(cost_fulfillment) FROM latest WHERE rn = 1 AND sortkey LIKE 'offer#%' UNION ALL SELECT 'First Mile', SUM(cost_first_mile) FROM latest WHERE rn = 1 AND sortkey LIKE 'offer#%' UNION ALL SELECT 'Sales Tax', SUM(cost_sales_tax) FROM latest WHERE rn = 1 AND sortkey LIKE 'offer#%'`,
  topBrands: `${LATEST_CTE} SELECT brandname, AVG(margin_percentage) AS avg_margin_pct, COUNT(*) AS offer_count FROM latest WHERE rn = 1 AND sortkey LIKE 'offer#%' AND margin_percentage IS NOT NULL AND brandname IS NOT NULL AND brandname != '' GROUP BY brandname ORDER BY avg_margin_pct DESC LIMIT 10`,
  bottomBrands: `${LATEST_CTE} SELECT brandname, AVG(margin_percentage) AS avg_margin_pct, COUNT(*) AS offer_count FROM latest WHERE rn = 1 AND sortkey LIKE 'offer#%' AND margin_percentage IS NOT NULL AND brandname IS NOT NULL AND brandname != '' GROUP BY brandname ORDER BY avg_margin_pct ASC LIMIT 10`,
  itemsPerMarketplace: `${LATEST_CTE} SELECT regexp_extract(sortkey, 'listing#([^#]+)', 1) AS marketplace, COUNT(DISTINCT itemid) AS item_count FROM latest WHERE rn = 1 AND sortkey LIKE 'listing#%' GROUP BY regexp_extract(sortkey, 'listing#([^#]+)', 1) ORDER BY item_count DESC`,
  publishedVsUnpublished: `${LATEST_CTE} SELECT CASE WHEN is_published = true THEN 'Published' ELSE 'Unpublished' END AS status, COUNT(*) AS offer_count FROM latest WHERE rn = 1 AND sortkey LIKE 'offer#%' GROUP BY CASE WHEN is_published = true THEN 'Published' ELSE 'Unpublished' END`,
};

export default function DashboardPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();

  const [kpis, setKpis] = useState<{
    totalItems: string | null;
    totalBrands: string | null;
    avgMargin: string | null;
    negativeMarginBrands: string | null;
  }>({
    totalItems: null,
    totalBrands: null,
    avgMargin: null,
    negativeMarginBrands: null,
  });
  const [kpiLoading, setKpiLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  const loadKpis = useCallback(async () => {
    setKpiLoading(true);
    try {
      const [items, brands, margin, negative] = await Promise.all([
        runDashboardQuery(QUERIES.totalItems).catch(() => null),
        runDashboardQuery(QUERIES.totalBrands).catch(() => null),
        runDashboardQuery(QUERIES.avgMargin).catch(() => null),
        runDashboardQuery(QUERIES.negativeMarginBrands).catch(() => null),
      ]);

      setKpis({
        totalItems: items?.rows[0]?.total_items != null
          ? formatCell("item_count", items.rows[0].total_items)
          : null,
        totalBrands: brands?.rows[0]?.total_brands != null
          ? formatCell("brand_count", brands.rows[0].total_brands)
          : null,
        avgMargin: margin?.rows[0]?.avg_margin_pct != null
          ? formatCell("margin_percentage", margin.rows[0].avg_margin_pct)
          : null,
        negativeMarginBrands: negative?.rows[0]?.brand_count != null
          ? String(negative.rows[0].brand_count)
          : null,
      });
    } finally {
      setKpiLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) loadKpis();
  }, [user, loadKpis, refreshKey]);

  if (authLoading) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="absolute inset-0 bg-cover bg-center bg-no-repeat" style={{ backgroundImage: "url('/lake-bg.jpg')" }} />
        <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px]" />
        <div className="relative z-10 flex flex-col items-center gap-3">
          <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-white/30 border-t-white" />
          <p className="text-[13px] text-white/70">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    router.push("/");
    return null;
  }

  return (
    <div className="relative min-h-screen">
      <div className="fixed inset-0 bg-cover bg-center bg-no-repeat" style={{ backgroundImage: "url('/lake-bg.jpg')" }} />
      <div className="fixed inset-0 bg-black/40 backdrop-blur-[2px]" />

      <div className="relative z-10 mx-auto max-w-[1100px] px-6 py-12">
        {/* Header */}
        <div className="mb-8 flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <button onClick={() => router.push("/")} className="flex cursor-pointer items-center gap-3.5 rounded-xl px-1 py-1 transition-opacity hover:opacity-80">
              <img src="/mlake.png" alt="M Lake" className="h-10 w-10 rounded-xl shadow-sm" />
              <div className="text-left">
                <h1 className="text-xl font-bold tracking-tight text-white drop-shadow-sm">M Lake Dashboard</h1>
                <p className="text-[12px] text-white/60">Executive overview</p>
              </div>
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setRefreshKey((k) => k + 1)}
              className="cursor-pointer rounded-lg px-3 py-2 text-[13px] font-medium text-white/70 transition-all hover:bg-white/10 hover:text-white"
            >
              <span className="flex items-center gap-1.5">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2" />
                </svg>
                Refresh
              </span>
            </button>
            <button
              onClick={() => router.push("/")}
              className="cursor-pointer rounded-lg px-3 py-2 text-[13px] font-medium text-white/70 transition-all hover:bg-white/10 hover:text-white"
            >
              Query Mode
            </button>
          </div>
        </div>

        {/* Row 1: KPI Cards */}
        <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <KpiCard label="Total Items" value={kpis.totalItems} loading={kpiLoading} />
          <KpiCard label="Total Brands" value={kpis.totalBrands} loading={kpiLoading} />
          <KpiCard label="Avg Margin %" value={kpis.avgMargin} loading={kpiLoading} />
          <KpiCard label="Brands w/ Negative Margin" value={kpis.negativeMarginBrands} loading={kpiLoading} />
        </div>

        {/* Row 2: Margin by Marketplace */}
        <div className="mb-6">
          <DashboardChart
            key={`margin-mp-${refreshKey}`}
            title="Average Margin by Marketplace"
            sql={QUERIES.marginByMarketplace}
            chartType="bar"
            xKey="marketplace"
            yKey="avg_margin_pct"
          />
        </div>

        {/* Row 3: Cost Breakdown */}
        <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <DashboardChart
            key={`cost-pie-${refreshKey}`}
            title="Cost Breakdown"
            sql={QUERIES.costBreakdown}
            chartType="pie"
            xKey="category"
            yKey="total"
          />
          <DashboardTable
            key={`cost-table-${refreshKey}`}
            title="Cost Categories"
            sql={QUERIES.costBreakdown}
          />
        </div>

        {/* Row 4: Top/Bottom brands */}
        <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <DashboardTable
            key={`top-${refreshKey}`}
            title="Top 10 Brands by Margin"
            sql={QUERIES.topBrands}
          />
          <DashboardTable
            key={`bottom-${refreshKey}`}
            title="Bottom 10 Brands by Margin"
            sql={QUERIES.bottomBrands}
          />
        </div>

        {/* Row 5: Portfolio Overview */}
        <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <DashboardChart
            key={`items-mp-${refreshKey}`}
            title="Items per Marketplace"
            sql={QUERIES.itemsPerMarketplace}
            chartType="bar"
            xKey="marketplace"
            yKey="item_count"
          />
          <DashboardChart
            key={`pub-${refreshKey}`}
            title="Published vs Unpublished Offers"
            sql={QUERIES.publishedVsUnpublished}
            chartType="pie"
            xKey="status"
            yKey="offer_count"
          />
        </div>
      </div>
    </div>
  );
}
