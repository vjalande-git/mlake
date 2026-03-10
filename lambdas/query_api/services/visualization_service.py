"""
Visualization recommendation service.

Asks Claude to recommend the best chart type and configuration
based on the query, SQL, and result data.
"""

import os
import json
import logging

import boto3

logger = logging.getLogger(__name__)

bedrock = boto3.client("bedrock-runtime", region_name=os.environ.get("AWS_REGION", "eu-west-1"))

MODEL_ID = os.environ.get("BEDROCK_MODEL_ID", "eu.anthropic.claude-sonnet-4-20250514-v1:0")
MAX_ROWS_FOR_VIZ = 50

SYSTEM_PROMPT = """You are a data visualization expert. Given a question, SQL query, and result data, recommend the single best chart type and provide the configuration to render it.

You MUST respond with valid JSON only — no markdown, no explanation, no code fences.

The JSON schema:

{
  "chart_type": "bar" | "line" | "pie" | "area" | "scatter" | "heatmap" | "none",
  "title": "Short chart title",
  "x_axis": "column name for x-axis (or category)",
  "y_axis": ["column name(s) for y-axis (numeric values)"],
  "x_label": "Human-readable x-axis label",
  "y_label": "Human-readable y-axis label",
  "reason": "One sentence explaining why this chart type was chosen"
}

Rules:
- Pick the chart type that BEST communicates the data story
- "bar": comparisons across categories (brands, marketplaces, etc.)
- "line": trends over time or ordered sequences
- "pie": proportions / market share (only when <= 8 categories)
- "area": cumulative trends or stacked compositions over time
- "scatter": correlation between two numeric variables
- "none": when data has only 1 row, is a single aggregate value, or is not suitable for charting
- x_axis must be an exact column name from the data
- y_axis must be exact column name(s) from the data (numeric columns only)
- If multiple numeric columns make sense, include up to 3 in y_axis
- For pie charts, x_axis is the label column and y_axis has exactly one value column
"""


def recommend_visualization(
    question: str,
    sql: str,
    columns: list[str],
    rows: list[dict],
    row_count: int,
) -> dict:
    """Recommend a chart type and configuration for the given query results."""

    if not rows or len(rows) < 2:
        return {"chart_type": "none", "reason": "Not enough data points to visualize"}

    sample_rows = rows[:MAX_ROWS_FOR_VIZ]

    user_message = f"""Question: {question}

SQL: {sql}

Results ({row_count} total rows, showing {len(sample_rows)}):
Columns: {', '.join(columns)}

Sample data:
{json.dumps(sample_rows[:10], default=str)}"""

    response = bedrock.invoke_model(
        modelId=MODEL_ID,
        contentType="application/json",
        accept="application/json",
        body=json.dumps({
            "anthropic_version": "bedrock-2023-05-31",
            "max_tokens": 512,
            "temperature": 0,
            "system": SYSTEM_PROMPT,
            "messages": [
                {"role": "user", "content": user_message}
            ],
        }),
    )

    result = json.loads(response["body"].read())
    text = result["content"][0]["text"].strip()

    # Strip code fences if present
    if text.startswith("```"):
        lines = text.split("\n")
        start = 1
        end = len(lines) - 1 if lines[-1].strip() == "```" else len(lines)
        text = "\n".join(lines[start:end]).strip()

    try:
        config = json.loads(text)
    except json.JSONDecodeError:
        logger.warning(f"Failed to parse visualization JSON: {text[:200]}")
        return {"chart_type": "none", "reason": "Could not determine suitable visualization"}

    # Validate that referenced columns actually exist
    if config.get("x_axis") and config["x_axis"] not in columns:
        return {"chart_type": "none", "reason": "Recommended x_axis column not found in results"}

    if config.get("y_axis"):
        config["y_axis"] = [y for y in config["y_axis"] if y in columns]
        if not config["y_axis"]:
            return {"chart_type": "none", "reason": "No valid numeric columns found for y_axis"}

    return config
