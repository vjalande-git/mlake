"""
Natural Language Query service.

Converts English questions into Athena SQL using Claude via AWS Bedrock.
"""

import os
import re
import json
import logging

import boto3

logger = logging.getLogger(__name__)

bedrock = boto3.client("bedrock-runtime", region_name=os.environ.get("AWS_REGION", "eu-west-1"))

MODEL_ID = os.environ.get("BEDROCK_MODEL_ID", "anthropic.claude-3-haiku-20240307-v1:0")
MAX_QUESTION_LENGTH = 2000

SYSTEM_PROMPT = """You are a SQL query generator for AWS Athena (Presto/Trino SQL dialect).

Given a database schema and a natural language question, generate ONLY the SQL query.

Rules:
- Output ONLY the SQL query, no explanation, no markdown, no code fences
- Use Athena/Presto SQL syntax (e.g., use double quotes for identifiers with special chars)
- Always qualify table names with the database name when provided
- Use partition columns in WHERE clauses when relevant for performance
- For "latest" data queries, use the most recent partition values
- Use LIMIT 100 by default unless the user specifies a different limit
- Never generate DDL, DML (INSERT/UPDATE/DELETE), or any data-modifying statements
- For aggregations, always include meaningful column aliases
- Use CAST for type conversions when comparing or aggregating string columns that contain numbers
- Handle NULL and empty values appropriately (filter or COALESCE)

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

When the schema specifies column descriptions (after --), use them to understand the data semantics.
"""


class SQLValidationError(ValueError):
    """Raised when generated SQL fails safety validation."""
    pass


def text_to_sql(question: str, schema_description: str, database: str) -> str:
    """Convert a natural language question to Athena SQL.

    Raises:
        SQLValidationError: If the generated SQL is unsafe or malformed.
        ValueError: If the question is invalid.
    """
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

    # Strip markdown code fences if the model added them despite instructions
    sql = _strip_code_fences(sql)

    _validate_sql(sql)
    logger.info(f"Generated SQL for question '{question[:100]}': {sql[:200]}")
    return sql


def _strip_code_fences(sql: str) -> str:
    """Remove markdown code fences from SQL output."""
    if sql.startswith("```"):
        lines = sql.split("\n")
        # Remove first line (```sql or ```) and last line if it's ```)
        start = 1
        end = len(lines) - 1 if lines[-1].strip() == "```" else len(lines)
        sql = "\n".join(lines[start:end]).strip()
    return sql


def _validate_sql(sql: str):
    """Robust SQL safety validation - reject anything that modifies data.

    Uses a multi-layer approach:
    1. Strip comments and string literals to prevent bypass
    2. Check for forbidden keywords in the sanitized SQL
    3. Verify the statement starts with SELECT or WITH
    """
    if not sql:
        raise SQLValidationError("Empty SQL generated")

    # Strip SQL comments and string literals to prevent bypass via:
    #   SELECT * /* DROP TABLE */ FROM ...
    #   SELECT '-- DROP TABLE' FROM ...
    sanitized = _strip_sql_comments_and_strings(sql)
    sanitized_upper = sanitized.upper()

    # Check for forbidden DDL/DML keywords as whole words (not substrings)
    forbidden_patterns = [
        r'\bINSERT\b',
        r'\bUPDATE\b\s',  # UPDATE followed by whitespace (not part of UPDATE_IN)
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

    # Must start with SELECT or WITH (CTE)
    sql_upper = sanitized_upper.strip()
    if not sql_upper.startswith("SELECT") and not sql_upper.startswith("WITH"):
        raise SQLValidationError("Generated SQL must start with SELECT or WITH")

    # Check for multiple statements (semicolons outside of strings)
    if ";" in sanitized.rstrip(";").rstrip():
        raise SQLValidationError("Generated SQL must not contain multiple statements")


def _strip_sql_comments_and_strings(sql: str) -> str:
    """Remove SQL comments and string literals to safely inspect keywords.

    Replaces:
    - Single-line comments (-- ...) with empty string
    - Block comments (/* ... */) with empty string
    - String literals ('...') with empty string
    """
    result = []
    i = 0
    length = len(sql)

    while i < length:
        # Single-line comment
        if sql[i:i + 2] == "--":
            while i < length and sql[i] != "\n":
                i += 1
        # Block comment
        elif sql[i:i + 2] == "/*":
            i += 2
            while i < length - 1 and sql[i:i + 2] != "*/":
                i += 1
            i += 2  # skip */
        # String literal
        elif sql[i] == "'":
            i += 1
            while i < length:
                if sql[i] == "'" and (i + 1 >= length or sql[i + 1] != "'"):
                    i += 1
                    break
                if sql[i] == "'" and i + 1 < length and sql[i + 1] == "'":
                    i += 2  # skip escaped quote
                    continue
                i += 1
        else:
            result.append(sql[i])
            i += 1

    return "".join(result)
