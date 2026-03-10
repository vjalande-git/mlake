"""
Query refinement service.

When a query returns 0 rows or errors, asks Claude to suggest
alternative queries the user might have meant.
"""

from __future__ import annotations

import os
import json
import logging
from typing import Optional

import boto3

logger = logging.getLogger(__name__)

bedrock = boto3.client("bedrock-runtime", region_name=os.environ.get("AWS_REGION", "eu-west-1"))

MODEL_ID = os.environ.get("BEDROCK_MODEL_ID", "eu.anthropic.claude-sonnet-4-20250514-v1:0")

SYSTEM_PROMPT = """You are a helpful query assistant for a data lake with Amazon marketplace data (items, pricing, margins, sales, orders).

The user asked a question that either returned 0 results or caused an error. Your job is to suggest 2-3 alternative questions that are likely to return useful results.

You MUST respond with valid JSON only — no markdown, no explanation, no code fences.

The JSON schema:

{
  "diagnosis": "One sentence explaining why the original query likely failed or returned empty",
  "suggestions": [
    {
      "question": "The suggested natural language question",
      "reason": "Brief reason why this might work better"
    }
  ]
}

Rules:
- Suggest 2-3 alternatives, ordered by likelihood of success
- Common fixes: broaden filters, fix spelling/terminology, try different column names, remove date constraints
- Use the schema to understand what data actually exists
- Phrase suggestions exactly as a user would type them into the search box
- Be specific — reference actual table names, column values, or data patterns from the schema
"""


def suggest_refinements(
    question: str,
    sql: Optional[str],
    error: Optional[str],
    schema_description: str,
) -> dict:
    """Suggest refined queries when the original fails or returns empty."""

    context = f"Original question: {question}"
    if sql:
        context += f"\n\nGenerated SQL:\n{sql}"
    if error:
        context += f"\n\nError: {error}"
    else:
        context += "\n\nResult: 0 rows returned"

    user_message = f"""{context}

Database schema:
{schema_description}"""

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
    text = result["content"][0]["text"].strip()

    if text.startswith("```"):
        lines = text.split("\n")
        start = 1
        end = len(lines) - 1 if lines[-1].strip() == "```" else len(lines)
        text = "\n".join(lines[start:end]).strip()

    try:
        return json.loads(text)
    except json.JSONDecodeError:
        logger.warning(f"Failed to parse refinement JSON: {text[:200]}")
        return {
            "diagnosis": "Unable to determine why the query failed.",
            "suggestions": [],
        }
