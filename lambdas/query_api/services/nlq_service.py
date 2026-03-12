import os
import re
import json
import logging

import boto3

logger = logging.getLogger(__name__)

bedrock = boto3.client("bedrock-runtime", region_name=os.environ.get("AWS_REGION", "eu-west-1"))

MODEL_ID = os.environ.get("BEDROCK_MODEL_ID", "eu.anthropic.claude-sonnet-4-20250514-v1:0")
MAX_QUESTION_LENGTH = 2000

SYSTEM_PROMPT = """You are a SQL query generator for AWS Athena (Presto/Trino SQL dialect).

Given a database schema and a natural language question, generate ONLY the SQL query.

Rules:
- Output ONLY the SQL query, no explanation, no markdown, no code fences
- Use Athena/Presto SQL syntax (e.g., use double quotes for identifiers with special chars)
- Always qualify table names with the database name when provided
- Use partition columns in WHERE clauses when relevant for performance
- For "latest" data queries, use the most recent partition values
- Do NOT add LIMIT unless the user explicitly asks for a specific number of rows (e.g. "top 10", "show 5")
- Never generate DDL, DML (INSERT/UPDATE/DELETE), or any data-modifying statements
- For aggregations, always include meaningful column aliases
- Use CAST only when a column is string type but holds numbers. Never CAST columns that are already double/bigint.
- NEVER compare numeric columns (double, bigint) with empty string ''. Use IS NOT NULL for null checks on numeric columns.
- For string columns, you may use both IS NOT NULL and != '' checks.
- IMPORTANT: Always use the EXACT column names from the schema. Column names may differ between tables. Never guess column names.
- IMPORTANT: Use the EXACT enum values listed in column descriptions. For example, marketplace values use full names like AMAZON_UNITED_KINGDOM (not AMAZON_UK), AMAZON_GERMANY (not AMAZON_DE). Check column descriptions for valid values.
- For ISO 8601 timestamp strings (e.g. "2026-01-06T10:39:36.816702Z"), use from_iso8601_timestamp() to parse them, NOT date_parse(). Example: from_iso8601_timestamp(created_at) or CAST(created_at AS timestamp). For date comparisons, use: from_iso8601_timestamp(col) > timestamp '2026-01-01 00:00:00'

Data source types:

1. DynamoDB tables (source: dynamodb):
   - Synced via DynamoDB Streams to S3 as JSON Lines
   - Nested structures (maps) are Athena structs — access with dot notation: field.subfield
   - Arrays can be unnested with CROSS JOIN UNNEST(array_col) AS t(element)
   - Metadata columns: _event_type (INSERT/MODIFY/REMOVE/INITIAL_LOAD), _event_timestamp, _sequence_number
   - To get CURRENT state: filter to latest event per primary key, exclude _event_type = 'REMOVE'
   - Primary key and sort key are listed in the schema — use them for deduplication

2. S3 files (source: s3):
   - CSV or JSON files already in S3, crawled by Glue
   - No stream metadata columns
   - Query directly as regular tables

3. Compacted tables (source: athena-ctas):
   - Pre-compacted Parquet copies of DynamoDB tables for fast querying
   - Same columns as the original DynamoDB table, same deduplication needed
   - ALWAYS prefer compacted tables over raw DynamoDB tables when both exist

4. Sort key patterns for items_compacted (sortkey column):
   - 'itemInfo' — base item attributes (brandname, itemstatus, dimensions, etc.)
   - 'listing#AMAZON_GERMANY', 'listing#AMAZON_UNITED_KINGDOM', etc. — per-marketplace listing data (no financial columns)
   - 'offer#AMAZON_GERMANY#offerSku#...', 'offer#AMAZON_UNITED_KINGDOM#offerSku#...' — per-marketplace offer data WITH financials (selling_price, margin, margin_percentage, costs, etc.)
   - 'itemDescription#en-US', 'itemDescription#de-DE', etc. — localized descriptions
   - 'brand' — brand-level data
   - For financial queries (price, margin, cost): sortkey LIKE 'offer#%'
   - For marketplace listing info: sortkey LIKE 'listing#%'
   - To filter for item-level data only: sortkey = 'itemInfo'
   - The marketplace name is embedded in the sortkey after '#', e.g. sortkey = 'listing#AMAZON_GERMANY'

When the schema specifies column descriptions (after --), use them to understand the data semantics.

Here are example question-to-SQL translations using actual tables in this database:

Example 1 — Simple aggregation with DynamoDB deduplication:
Question: "how many items per brand"
SQL:
WITH latest AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY itemid, sortkey ORDER BY _event_timestamp DESC) AS rn
  FROM mlc_data_lake.items_compacted
  WHERE _event_type != 'REMOVE'
)
SELECT brandname, COUNT(DISTINCT itemid) AS item_count
FROM latest
WHERE rn = 1 AND brandname IS NOT NULL AND brandname != ''
GROUP BY brandname
ORDER BY item_count DESC


Example 2 — Offer-level financial query (sortkey starts with 'offer#'):
Question: "average margin percentage by brand"
SQL:
WITH latest AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY itemid, sortkey ORDER BY _event_timestamp DESC) AS rn
  FROM mlc_data_lake.items_compacted
  WHERE _event_type != 'REMOVE' AND sortkey LIKE 'offer#%'
)
SELECT brandname, AVG(margin_percentage) AS avg_margin_pct, COUNT(*) AS offer_count
FROM latest
WHERE rn = 1 AND margin_percentage IS NOT NULL
GROUP BY brandname
ORDER BY avg_margin_pct DESC


Example 3 — CRITICAL: numeric columns (double, bigint, boolean) must NEVER be compared with empty string ''. WRONG: margin_percentage != '' or selling_price != ''. RIGHT: margin_percentage IS NOT NULL. Only string columns can use != ''. Only use CAST when the column type is string but holds numbers.

5. Daily snapshot partitioning:
   - items_compacted is partitioned by `dt` (string, format YYYY-MM-DD) representing the snapshot date
   - Use `dt` for time-series / trend queries (e.g. "how did margin change over time")
   - For non-time-series queries, use the latest partition: dt = date_format(current_date, '%Y-%m-%d')
   - For date range queries: dt >= date_format(date_add('day', -30, current_date), '%Y-%m-%d')

Example 4 — Time-series trend query using dt partition:
Question: "how did average margin change over the last 30 days"
SQL:
WITH latest AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY itemid, sortkey, dt ORDER BY _event_timestamp DESC) AS rn
  FROM mlc_data_lake.items_compacted
  WHERE _event_type != 'REMOVE' AND sortkey LIKE 'offer#%'
    AND dt >= date_format(date_add('day', -30, current_date), '%Y-%m-%d')
)
SELECT dt, AVG(margin_percentage) AS avg_margin_pct
FROM latest
WHERE rn = 1 AND margin_percentage IS NOT NULL
GROUP BY dt
ORDER BY dt
"""


class SQLValidationError(ValueError):
    pass


def text_to_sql(question: str, schema_description: str, database: str) -> str:
    if not question or not question.strip():
        raise ValueError("Question cannot be empty")

    if len(question) > MAX_QUESTION_LENGTH:
        raise ValueError(f"Question exceeds maximum length of {MAX_QUESTION_LENGTH} characters")

    response = bedrock.invoke_model(
        modelId=MODEL_ID,
        contentType="application/json",
        accept="application/json",
        body=json.dumps({
            "anthropic_version": "bedrock-2023-05-31",
            "max_tokens": 2048,
            "temperature": 0,
            "system": SYSTEM_PROMPT,
            "messages": [
                {
                    "role": "user",
                    "content": f"""Database schema:
{schema_description}

Database name: {database}

Question: {question}""",
                }
            ],
        }),
    )

    result = json.loads(response["body"].read())
    sql = result["content"][0]["text"].strip()

    sql = _strip_code_fences(sql)

    _validate_sql(sql)
    logger.info(f"Generated SQL for question '{question[:100]}': {sql[:200]}")
    return sql


def _strip_code_fences(sql: str) -> str:
    if sql.startswith("```"):
        lines = sql.split("\n")
        start = 1
        end = len(lines) - 1 if lines[-1].strip() == "```" else len(lines)
        sql = "\n".join(lines[start:end]).strip()
    return sql


def _validate_sql(sql: str):
    if not sql:
        raise SQLValidationError("Empty SQL generated")

    sanitized = _strip_sql_comments_and_strings(sql)
    sanitized_upper = sanitized.upper()

    forbidden_patterns = [
        r'\bINSERT\b',
        r'\bUPDATE\b',
        r'\bDELETE\b',
        r'\bDROP\b',
        r'\bCREATE\b',
        r'\bALTER\b',
        r'\bTRUNCATE\b',
        r'\bMERGE\b',
        r'\bGRANT\b',
        r'\bREVOKE\b',
        r'\bEXEC\b',
        r'\bEXECUTE\b',
        r'\bCALL\b\s',
    ]

    for pattern in forbidden_patterns:
        if re.search(pattern, sanitized_upper):
            keyword = pattern.replace(r'\b', '').replace(r'\s', '').strip()
            raise SQLValidationError(f"Generated SQL contains forbidden keyword: {keyword}")

    sql_upper = sanitized_upper.strip()
    if not sql_upper.startswith("SELECT") and not sql_upper.startswith("WITH"):
        raise SQLValidationError("Generated SQL must start with SELECT or WITH")

    if ";" in sanitized.rstrip(";").rstrip():
        raise SQLValidationError("Generated SQL must not contain multiple statements")


def _strip_sql_comments_and_strings(sql: str) -> str:
    result = []
    i = 0
    length = len(sql)

    while i < length:
        if sql[i:i + 2] == "--":
            while i < length and sql[i] != "\n":
                i += 1
        elif sql[i:i + 2] == "/*":
            i += 2
            while i < length - 1 and sql[i:i + 2] != "*/":
                i += 1
            i += 2

        elif sql[i] == "'":
            i += 1
            while i < length:
                if sql[i] == "'" and (i + 1 >= length or sql[i + 1] != "'"):
                    i += 1
                    break
                if sql[i] == "'" and i + 1 < length and sql[i + 1] == "'":
                    i += 2
                    continue
                i += 1
        else:
            result.append(sql[i])
            i += 1

    return "".join(result)
