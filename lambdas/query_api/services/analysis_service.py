"""
Data analysis service.

Takes query results and generates business insights using Claude via Bedrock.
"""

import os
import json
import logging

import boto3

logger = logging.getLogger(__name__)

bedrock = boto3.client("bedrock-runtime", region_name=os.environ.get("AWS_REGION", "eu-west-1"))

MODEL_ID = os.environ.get("BEDROCK_MODEL_ID", "eu.anthropic.claude-sonnet-4-20250514-v1:0")
MAX_ROWS_FOR_ANALYSIS = 100

SYSTEM_PROMPT = """You are a senior e-commerce data analyst. You analyze query results from a data lake containing Amazon marketplace data (items, pricing, margins, sales, orders).

Given a question, the SQL that was run, and the result data, provide actionable business insights.

Rules:
- Be concise and specific — reference actual numbers from the data
- Structure your response in clear sections using markdown
- Focus on actionable insights, not just restating the data
- When relevant, highlight: anomalies, trends, risks, and opportunities
- Use bullet points for readability
- Keep the total response under 300 words

Always include these sections (skip if not relevant):

**Key Findings** — 2-3 most important observations from the data

**Anomalies & Risks** — Anything unusual: negative margins, outliers, missing data, concentration risk

**Recommendations** — Specific, actionable next steps to improve margins, revenue, or efficiency

**Follow-up Questions** — 2-3 natural language questions the user could ask next to dig deeper (phrase them exactly as the user would type them into the query box)
"""


def analyze_results(
    question: str,
    sql: str,
    columns: list[str],
    rows: list[dict],
    row_count: int,
) -> str:
    """Analyze query results and return business insights as markdown."""

    # Truncate rows for the LLM context
    analysis_rows = rows[:MAX_ROWS_FOR_ANALYSIS]

    user_message = f"""Question: {question}

SQL executed:
{sql}

Results ({row_count} total rows, showing {len(analysis_rows)}):
Columns: {', '.join(columns)}

Data:
{json.dumps(analysis_rows, default=str, indent=2)}"""

    response = bedrock.invoke_model(
        modelId=MODEL_ID,
        contentType="application/json",
        accept="application/json",
        body=json.dumps({
            "anthropic_version": "bedrock-2023-05-31",
            "max_tokens": 1024,
            "temperature": 0.3,
            "system": SYSTEM_PROMPT,
            "messages": [
                {"role": "user", "content": user_message}
            ],
        }),
    )

    result = json.loads(response["body"].read())
    return result["content"][0]["text"].strip()
