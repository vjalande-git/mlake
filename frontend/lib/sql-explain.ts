export interface SqlExplanation {
  tables: string[];
  columns: string[];
  filters: string[];
  groupBy: string[];
  orderBy: string[];
  limit: string | null;
  hasCTE: boolean;
  hasAggregation: boolean;
}

export function parseSqlExplanation(sql: string): SqlExplanation {
  const upper = sql.toUpperCase();
  const normalized = sql.replace(/\s+/g, " ").trim();

  const tables = extractTables(normalized);
  const columns = extractSelectColumns(normalized);
  const filters = extractWhereFilters(normalized);
  const groupBy = extractGroupBy(normalized);
  const orderBy = extractOrderBy(normalized);
  const limit = extractLimit(upper);
  const hasCTE = upper.trimStart().startsWith("WITH");
  const hasAggregation =
    /\b(COUNT|SUM|AVG|MIN|MAX)\s*\(/i.test(sql);

  return { tables, columns, filters, groupBy, orderBy, limit, hasCTE, hasAggregation };
}

function extractTables(sql: string): string[] {
  const tables: string[] = [];
  const fromMatch = sql.match(/\bFROM\s+([\w.]+)/gi);
  if (fromMatch) {
    for (const m of fromMatch) {
      const name = m.replace(/^FROM\s+/i, "").trim();
      if (!tables.includes(name)) tables.push(name);
    }
  }
  const joinMatch = sql.match(/\bJOIN\s+([\w.]+)/gi);
  if (joinMatch) {
    for (const m of joinMatch) {
      const name = m.replace(/^JOIN\s+/i, "").trim();
      if (!tables.includes(name)) tables.push(name);
    }
  }
  return tables;
}

function extractSelectColumns(sql: string): string[] {
  const match = sql.match(/\bSELECT\s+([\s\S]*?)\bFROM\b/i);
  if (!match) return [];
  const selectPart = match[1].trim();
  if (selectPart === "*") return ["all columns"];

  return selectPart.split(",").map((col) => {
    const trimmed = col.trim();
    const aliasMatch = trimmed.match(/\bAS\s+(\w+)\s*$/i);
    if (aliasMatch) return aliasMatch[1];
    const parts = trimmed.split(/\s+/);
    const last = parts[parts.length - 1];
    if (last && /^\w+$/.test(last) && parts.length > 1 && !/^(AND|OR|FROM|AS)$/i.test(last)) {
      return last;
    }
    return trimmed.length > 40 ? trimmed.slice(0, 40) + "..." : trimmed;
  });
}

function extractWhereFilters(sql: string): string[] {
  const match = sql.match(/\bWHERE\s+([\s\S]*?)(?:\bGROUP\b|\bORDER\b|\bLIMIT\b|\bHAVING\b|$)/i);
  if (!match) return [];
  const conditions = match[1]
    .split(/\bAND\b/i)
    .map((c) => c.trim())
    .filter((c) => c.length > 0 && c.length < 100);
  return conditions.slice(0, 5);
}

function extractGroupBy(sql: string): string[] {
  const match = sql.match(/\bGROUP\s+BY\s+([\s\S]*?)(?:\bORDER\b|\bLIMIT\b|\bHAVING\b|$)/i);
  if (!match) return [];
  return match[1].split(",").map((c) => c.trim()).filter(Boolean);
}

function extractOrderBy(sql: string): string[] {
  const match = sql.match(/\bORDER\s+BY\s+([\s\S]*?)(?:\bLIMIT\b|$)/i);
  if (!match) return [];
  return match[1].split(",").map((c) => c.trim()).filter(Boolean);
}

function extractLimit(sql: string): string | null {
  const match = sql.match(/\bLIMIT\s+(\d+)/i);
  return match ? match[1] : null;
}
