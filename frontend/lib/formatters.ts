const CURRENCY_SYMBOLS: Record<string, string> = {
  EUR: "\u20AC",
  USD: "$",
  GBP: "\u00A3",
  SEK: "kr",
  PLN: "z\u0142",
};

function getCurrencySymbol(code?: string): string {
  if (!code) return "\u20AC";
  return CURRENCY_SYMBOLS[code.toUpperCase()] ?? code + " ";
}

function isPercentageCol(col: string): boolean {
  const c = col.toLowerCase();
  return (
    c.endsWith("_percentage") ||
    c.endsWith("_pct") ||
    c === "margin_percentage" ||
    c === "vat_rate" ||
    c === "avg_margin_pct"
  );
}

function isCurrencyCol(col: string): boolean {
  const c = col.toLowerCase();
  return (
    c.endsWith("_price") ||
    c.endsWith("_cost") ||
    c === "margin" ||
    c === "cost_total" ||
    c === "cost_marketplace" ||
    c === "cost_cogs" ||
    c === "cost_marketing" ||
    c === "cost_fulfillment" ||
    c === "cost_first_mile" ||
    c === "cost_sales_tax" ||
    c === "total_cost" ||
    c === "bcs_price" ||
    c.startsWith("selling_") && !c.includes("currency") ||
    c.startsWith("base_") && !c.includes("currency") ||
    c.startsWith("original_") && !c.includes("currency") ||
    c.startsWith("cost_")
  );
}

function isCountCol(col: string): boolean {
  const c = col.toLowerCase();
  return (
    c.endsWith("_count") ||
    c.endsWith("_reviews") ||
    c === "item_count" ||
    c === "offer_count" ||
    c === "brand_count" ||
    c === "total_items" ||
    c === "total_brands"
  );
}

function isRatingCol(col: string): boolean {
  return col.toLowerCase() === "global_rating" || col.toLowerCase() === "avg_rating";
}

export function formatCell(
  col: string,
  value: unknown,
  row?: Record<string, unknown>
): string {
  if (value == null || value === "") return "";

  const num = typeof value === "number" ? value : parseFloat(String(value));
  if (isNaN(num)) return String(value);

  if (isPercentageCol(col)) {
    return (num * 100).toFixed(1) + "%";
  }

  if (isCurrencyCol(col)) {
    const currency = row?.["selling_currency"] as string | undefined;
    const symbol = getCurrencySymbol(currency);
    return symbol + num.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  if (isCountCol(col)) {
    return Math.round(num).toLocaleString("en-US");
  }

  if (isRatingCol(col)) {
    return num.toFixed(1);
  }

  // Default: if has decimals, show 2; otherwise pass through
  if (typeof value === "number" && !Number.isInteger(value)) {
    return num.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  return String(value);
}

/** Format for chart axis ticks — shorter, no currency symbol for space */
export function formatAxisTick(col: string, value: unknown): string {
  if (value == null) return "";

  const num = typeof value === "number" ? value : parseFloat(String(value));
  if (isNaN(num)) return String(value);

  if (isPercentageCol(col)) {
    return (num * 100).toFixed(1) + "%";
  }

  if (isCurrencyCol(col)) {
    if (Math.abs(num) >= 1_000_000) return (num / 1_000_000).toFixed(1) + "M";
    if (Math.abs(num) >= 1_000) return (num / 1_000).toFixed(1) + "K";
    return num.toFixed(0);
  }

  if (isCountCol(col)) {
    if (Math.abs(num) >= 1_000_000) return (num / 1_000_000).toFixed(1) + "M";
    if (Math.abs(num) >= 1_000) return (num / 1_000).toFixed(1) + "K";
    return Math.round(num).toString();
  }

  return String(value);
}

/** Format for chart tooltip — full value with units */
export function formatTooltipValue(col: string, value: unknown): string {
  return formatCell(col, value);
}
