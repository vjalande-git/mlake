"""
Athena query execution service.

Executes SQL queries against Athena, polls for completion
with exponential backoff, and returns results as a list of dicts.
"""

from __future__ import annotations

import time
import logging
from typing import Optional, Tuple

import boto3

logger = logging.getLogger(__name__)

athena = boto3.client("athena")

MAX_POLL_SECONDS = 60
INITIAL_POLL_INTERVAL = 0.5
MAX_POLL_INTERVAL = 5.0


def execute_query(sql: str, database: str, workgroup: str, output_location: str) -> dict:
    """Execute an Athena query and return results.

    Returns a dict with columns, rows, row_count, query_id, sql on success,
    or error, state, query_id, sql on failure.
    """
    try:
        response = athena.start_query_execution(
            QueryString=sql,
            QueryExecutionContext={"Database": database},
            WorkGroup=workgroup,
            ResultConfiguration={"OutputLocation": output_location},
        )
    except Exception as e:
        logger.error(f"Failed to start Athena query: {e}")
        return {"error": f"Failed to start query: {e}", "sql": sql}

    query_id = response["QueryExecutionId"]
    logger.info(f"Started Athena query {query_id}: {sql[:200]}")

    try:
        state, execution_time_ms = _wait_for_completion(query_id)
    except TimeoutError as e:
        logger.error(str(e))
        return {"error": str(e), "state": "TIMEOUT", "query_id": query_id, "sql": sql}

    if state != "SUCCEEDED":
        execution = athena.get_query_execution(QueryExecutionId=query_id)
        reason = execution["QueryExecution"]["Status"].get("StateChangeReason", "Unknown error")
        return {"error": reason, "state": state, "query_id": query_id, "sql": sql}

    result = _fetch_results(query_id, sql)
    if execution_time_ms is not None:
        result["execution_time_ms"] = execution_time_ms
    return result


def _wait_for_completion(query_id: str) -> Tuple[str, Optional[int]]:
    """Poll for query completion with exponential backoff.

    Returns (state, execution_time_ms).
    """
    elapsed = 0.0
    poll_interval = INITIAL_POLL_INTERVAL

    while elapsed < MAX_POLL_SECONDS:
        execution = athena.get_query_execution(QueryExecutionId=query_id)
        status = execution["QueryExecution"]["Status"]
        state = status["State"]

        if state in ("SUCCEEDED", "FAILED", "CANCELLED"):
            stats = execution["QueryExecution"].get("Statistics", {})
            exec_time = stats.get("TotalExecutionTimeInMillis")
            data_scanned = stats.get("DataScannedInBytes", 0)
            logger.info(
                f"Query {query_id} {state}: "
                f"exec_time={exec_time}ms, data_scanned={data_scanned / 1024 / 1024:.2f}MB"
            )
            return state, exec_time

        time.sleep(poll_interval)
        elapsed += poll_interval
        # Exponential backoff capped at MAX_POLL_INTERVAL
        poll_interval = min(poll_interval * 1.5, MAX_POLL_INTERVAL)

    raise TimeoutError(f"Athena query {query_id} did not complete within {MAX_POLL_SECONDS}s")


def _fetch_results(query_id: str, sql: str) -> dict:
    """Fetch paginated results from Athena."""
    results = athena.get_query_results(QueryExecutionId=query_id)
    rows = results["ResultSet"]["Rows"]

    if not rows:
        return {"columns": [], "rows": [], "row_count": 0, "query_id": query_id, "sql": sql}

    columns = [col["VarCharValue"] for col in rows[0]["Data"]]
    data_rows = _parse_rows(rows[1:], columns)

    # Handle pagination
    while results.get("NextToken"):
        results = athena.get_query_results(
            QueryExecutionId=query_id, NextToken=results["NextToken"]
        )
        data_rows.extend(_parse_rows(results["ResultSet"]["Rows"], columns))

    return {
        "columns": columns,
        "rows": data_rows,
        "row_count": len(data_rows),
        "query_id": query_id,
        "sql": sql,
    }


def _parse_rows(rows: list, columns: list[str]) -> list[dict]:
    """Parse Athena result rows into list of dicts."""
    return [
        dict(zip(columns, [field.get("VarCharValue") for field in row["Data"]]))
        for row in rows
    ]
