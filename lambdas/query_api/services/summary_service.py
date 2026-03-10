"""
Smart summarization service.

Generates an executive summary for large result sets (>1000 rows)
so users get key takeaways before downloading the full dataset.
"""

import os
import json
import logging

import boto3

logger = logging.getLogger(__name__)

bedrock = boto3.client("bedrock-runtime", region_name=os.environ.get("AWS_REGION", "eu-west-1"))

MODEL_ID = os.environ.get("BEDROCK_MODEL_ID", "eu.anthropic.claude-sonnet-4-20250514-v1:0")
MAX_ROWS_FOR_SUMMARY = 100

SYSTEM_PROMPT = """You are a senior data analyst writing executive summaries. Given a large dataset result (showing a sample), write a concise executive summary.

Rules:
- Keep it under 150 words
- Lead with the most important finding
- Include key statistics: totals, averages, min/max, distributions
- Mention notable outliers or patterns
- End with what the full dataset likely contains based on the sample
- Use markdown formatting with bold for key numbers
- Do NOT use section headers — write it as 2-3 flowing paragraphs
- Reference actual data values and column names
"""


def summarize_large_result(
    question: str,
    sql: str,
    columns: list[str],
    rows: list[dict],
    row_count: int,
    total_rows: int,
) -> str:
    """Generate an executive summary for a large result set."""

    sample_rows = rows[:MAX_ROWS_FOR_SUMMARY]

    user_message = f"""Question: {question}

SQL: {sql}

Dataset: {total_rows} total rows (showing sample of {len(sample_rows)})
Columns: {', '.join(columns)}

Sample data:
{json.dumps(sample_rows, default=str, indent=2)}"""

    response = bedrock.invoke_model(
        modelId=MODEL_ID,
        contentType="application/json",
        accept="application/json",
        body=json.dumps({
            "anthropic_version": "bedrock-2023-05-31",
            "max_tokens": 512,
            "temperature": 0.3,
            "system": SYSTEM_PROMPT,
            "messages": [
                {"role": "user", "content": user_message}
            ],
        }),
    )

    result = json.loads(response["body"].read())
    return result["content"][0]["text"].strip()
