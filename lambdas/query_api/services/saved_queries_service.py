from __future__ import annotations

import os
import time
import uuid
import logging
from typing import Optional

import boto3
from boto3.dynamodb.conditions import Key

logger = logging.getLogger(__name__)

TABLE_NAME = os.environ.get("SAVED_QUERIES_TABLE", "mlc-data-lake-saved-queries")

_table = None


def _get_table():
    global _table
    if _table is None:
        dynamodb = boto3.resource("dynamodb")
        _table = dynamodb.Table(TABLE_NAME)
    return _table


def save_query(
    user_id: str,
    question: str,
    sql: str,
    row_count: int = 0,
    tags: Optional[list[str]] = None,
) -> dict:
    query_id = str(uuid.uuid4())
    created_at = int(time.time() * 1000)

    item = {
        "user_id": user_id,
        "created_at": created_at,
        "query_id": query_id,
        "question": question,
        "sql": sql,
        "row_count": row_count,
        "tags": tags or [],
        "is_favorite": False,
    }

    _get_table().put_item(Item=item)
    logger.info(f"Saved query {query_id} for user {user_id}")
    return item


def list_saved_queries(user_id: str, limit: int = 50) -> list[dict]:
    response = _get_table().query(
        KeyConditionExpression=Key("user_id").eq(user_id),
        ScanIndexForward=False,
        Limit=limit,
    )
    items = response.get("Items", [])
    # Convert Decimal to int/float for JSON serialization
    for item in items:
        if "created_at" in item:
            item["created_at"] = int(item["created_at"])
        if "row_count" in item:
            item["row_count"] = int(item["row_count"])
        if "is_favorite" in item:
            item["is_favorite"] = bool(item["is_favorite"])
    return items


def delete_saved_query(user_id: str, query_id: str) -> bool:
    # Need to find the item first to get created_at (sort key)
    items = list_saved_queries(user_id, limit=100)
    target = next((i for i in items if i["query_id"] == query_id), None)
    if not target:
        return False

    _get_table().delete_item(
        Key={"user_id": target["user_id"], "created_at": target["created_at"]}
    )
    logger.info(f"Deleted saved query {query_id} for user {user_id}")
    return True
