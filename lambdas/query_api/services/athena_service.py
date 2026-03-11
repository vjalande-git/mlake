"""
Athena query execution service.

Executes SQL queries against Athena, polls for completion
with exponential backoff, and returns results as a list of dicts.
"""

from __future__ import annotations

import time
import logging
from urllib.parse import urlparse
from typing import Optional, Tuple

import boto3

logger = logging.getLogger(__name__)

athena = boto3.client("athena")
s3 = boto3.client("s3")

MAX_POLL_SECONDS = 120
INITIAL_POLL_INTERVAL = 0.5
MAX_POLL_INTERVAL = 5.0
MAX_RETURN_ROWS = 1000
PRESIGNED_URL_EXPIRY = 3600  # 1 hour


def start_query(sql: str, database: str, workgroup: str, output_location: str) -> str:
    """Start an Athena query and return the query execution ID."""
    response = athena.start_query_execution(
        QueryString=sql,
        QueryExecutionContext={"Database": database},
        WorkGroup=workgroup,
        ResultConfiguration={"OutputLocation": output_location},
    )
    query_id = response["QueryExecutionId"]
    logger.info(f"Started Athena query {query_id}: {sql[:200]}")
    return query_id


def get_query_status(query_id: str, sql: str = "") -> dict:
    """Check query status and fetch results if complete.

    Returns dict with 'status' key: 'running', 'succeeded', 'failed', 'cancelled'.
    On success, includes columns, rows, row_count, etc.
    """
    execution = athena.get_query_execution(QueryExecutionId=query_id)
    qe = execution["QueryExecution"]
    state = qe["Status"]["State"]

    if state in ("QUEUED", "RUNNING"):
        return {"status": "running", "query_id": query_id}

    stats = qe.get("Statistics", {})
    exec_time = stats.get("TotalExecutionTimeInMillis")
    output_uri = qe.get("ResultConfiguration", {}).get("OutputLocation")

    if state == "SUCCEEDED":
        result = _fetch_results(query_id, sql)
        if exec_time is not None:
            result["execution_time_ms"] = exec_time
        if output_uri and result.get("truncated"):
            try:
                result["download_url"] = _generate_presigned_url(output_uri)
            except Exception as e:
                logger.warning(f"Failed to generate presigned URL: {e}")
        result["status"] = "succeeded"
        return result

    # FAILED or CANCELLED
    reason = qe["Status"].get("StateChangeReason", "Unknown error")
    return {
        "status": state.lower(),
        "error": reason,
        "query_id": query_id,
        "sql": sql,
        "execution_time_ms": exec_time,
    }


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
        state, execution_time_ms, output_uri = _wait_for_completion(query_id)
    except TimeoutError as e:
        logger.error(str(e))
        try:
            athena.stop_query_execution(QueryExecutionId=query_id)
            logger.info(f"Cancelled timed-out Athena query {query_id}")
        except Exception as stop_err:
            logger.warning(f"Failed to cancel Athena query {query_id}: {stop_err}")
        return {"error": str(e), "state": "TIMEOUT", "query_id": query_id, "sql": sql}

    if state != "SUCCEEDED":
        execution = athena.get_query_execution(QueryExecutionId=query_id)
        reason = execution["QueryExecution"]["Status"].get("StateChangeReason", "Unknown error")
        return {"error": reason, "state": state, "query_id": query_id, "sql": sql}

    result = _fetch_results(query_id, sql)
    if execution_time_ms is not None:
        result["execution_time_ms"] = execution_time_ms

    # Only generate presigned URL when results are truncated (>1000 rows).
    # Small results can be exported client-side from AG Grid.
    if output_uri and result.get("truncated"):
        try:
            download_url = _generate_presigned_url(output_uri)
            result["download_url"] = download_url
        except Exception as e:
            logger.warning(f"Failed to generate presigned URL: {e}")

    return result


def _wait_for_completion(query_id: str) -> Tuple[str, Optional[int], Optional[str]]:
    """Poll for query completion with exponential backoff.

    Returns (state, execution_time_ms, output_location).
    """
    elapsed = 0.0
    poll_interval = INITIAL_POLL_INTERVAL

    while elapsed < MAX_POLL_SECONDS:
        execution = athena.get_query_execution(QueryExecutionId=query_id)
        qe = execution["QueryExecution"]
        status = qe["Status"]
        state = status["State"]

        if state in ("SUCCEEDED", "FAILED", "CANCELLED"):
            stats = qe.get("Statistics", {})
            exec_time = stats.get("TotalExecutionTimeInMillis")
            data_scanned = stats.get("DataScannedInBytes", 0)
            output_uri = qe.get("ResultConfiguration", {}).get("OutputLocation")
            logger.info(
                f"Query {query_id} {state}: "
                f"exec_time={exec_time}ms, data_scanned={data_scanned / 1024 / 1024:.2f}MB"
            )
            return state, exec_time, output_uri

        time.sleep(poll_interval)
        elapsed += poll_interval
        poll_interval = min(poll_interval * 1.5, MAX_POLL_INTERVAL)

    raise TimeoutError(f"Athena query {query_id} did not complete within {MAX_POLL_SECONDS}s")


def _generate_presigned_url(s3_uri: str) -> str:
    """Generate a presigned URL from an S3 URI (s3://bucket/key)."""
    parsed = urlparse(s3_uri)
    bucket = parsed.netloc
    key = parsed.path.lstrip("/")
    return s3.generate_presigned_url(
        "get_object",
        Params={"Bucket": bucket, "Key": key},
        ExpiresIn=PRESIGNED_URL_EXPIRY,
    )


def _fetch_results(query_id: str, sql: str) -> dict:
    """Fetch paginated results from Athena."""
    results = athena.get_query_results(QueryExecutionId=query_id)
    rows = results["ResultSet"]["Rows"]

    if not rows:
        return {"columns": [], "rows": [], "row_count": 0, "query_id": query_id, "sql": sql}

    columns = [col["VarCharValue"] for col in rows[0]["Data"]]
    data_rows = _parse_rows(rows[1:], columns)

    # Paginate only until we have enough rows — don't scan all pages
    while results.get("NextToken") and len(data_rows) < MAX_RETURN_ROWS:
        results = athena.get_query_results(
            QueryExecutionId=query_id, NextToken=results["NextToken"]
        )
        data_rows.extend(_parse_rows(results["ResultSet"]["Rows"], columns))

    # If there are still more pages, results are truncated
    truncated = len(data_rows) > MAX_RETURN_ROWS or bool(results.get("NextToken"))
    if len(data_rows) > MAX_RETURN_ROWS:
        data_rows = data_rows[:MAX_RETURN_ROWS]

    return {
        "columns": columns,
        "rows": data_rows,
        "row_count": len(data_rows),
        "query_id": query_id,
        "sql": sql,
        "truncated": truncated,
    }


def _parse_rows(rows: list, columns: list[str]) -> list[dict]:
    """Parse Athena result rows into list of dicts."""
    return [
        dict(zip(columns, [field.get("VarCharValue") for field in row["Data"]]))
        for row in rows
    ]
