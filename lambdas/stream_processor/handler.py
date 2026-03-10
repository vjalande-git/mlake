"""
DynamoDB Streams -> S3 real-time sync processor.

Receives DynamoDB Stream events, deserializes the items,
and writes them as JSON Lines to S3, partitioned by date.

Each record contains the full item image (INSERT/MODIFY) or
a tombstone marker (REMOVE) for downstream query engines.
"""

import os
import time
import logging
from datetime import datetime, timezone

import boto3

from dynamodb_utils import deserialize_dynamodb_item, serialize_to_jsonl

logger = logging.getLogger()
logger.setLevel(logging.INFO)

s3 = boto3.client("s3")

BUCKET = os.environ["DATA_LAKE_BUCKET"]
TABLE_PREFIX_MAP = os.environ.get("TABLE_PREFIX_MAP", "{}")


def _get_prefix_map() -> dict:
    import json
    return json.loads(TABLE_PREFIX_MAP)


def _extract_records(event: dict) -> list[dict]:
    """Extract DynamoDB stream records from direct or EventBridge envelope.

    Direct DynamoDB stream events have event["Records"].
    EventBridge events (from cross-account Pipes) have event["detail"]["records"].
    """
    # Direct DynamoDB stream event
    if "Records" in event:
        return event["Records"]

    # EventBridge envelope from cross-account Pipe
    if "detail" in event:
        detail = event["detail"]
        # Pipes can send a batch of records in detail.records
        if isinstance(detail, dict) and "records" in detail:
            return detail["records"]
        # Pipes can also send a single record as the detail
        if isinstance(detail, dict) and "dynamodb" in detail:
            return [detail]

    return []


def handler(event, context):
    """Process DynamoDB Stream records and write to S3."""
    prefix_map = _get_prefix_map()
    records_by_table: dict[str, list[dict]] = {}

    records = _extract_records(event)

    for record in records:
        event_source_arn = record.get("eventSourceARN", "")
        table_name = event_source_arn.split("/")[1] if "/" in event_source_arn else "unknown"
        event_name = record["eventName"]  # INSERT, MODIFY, REMOVE

        item = {}
        if event_name in ("INSERT", "MODIFY"):
            raw = record["dynamodb"].get("NewImage", {})
            item = deserialize_dynamodb_item(raw)
        elif event_name == "REMOVE":
            raw = record["dynamodb"].get("Keys", {})
            item = deserialize_dynamodb_item(raw)

        enriched = {
            "_event_type": event_name,
            "_event_timestamp": record["dynamodb"].get("ApproximateCreationDateTime", 0),
            "_sequence_number": record["dynamodb"].get("SequenceNumber", ""),
            **item,
        }

        records_by_table.setdefault(table_name, []).append(enriched)

    fallback_now = datetime.now(timezone.utc)
    written = 0

    for table_name, items in records_by_table.items():
        prefix = prefix_map.get(table_name, table_name)

        # Use the event timestamp from the first record for partitioning,
        # so replayed/delayed events land in the correct time partition
        first_ts = items[0].get("_event_timestamp") if items else None
        if isinstance(first_ts, (int, float)) and first_ts > 0:
            partition_dt = datetime.fromtimestamp(first_ts, tz=timezone.utc)
        else:
            partition_dt = fallback_now

        key = (
            f"tables/{prefix}/"
            f"year={partition_dt.year}/month={partition_dt.month:02d}/day={partition_dt.day:02d}/"
            f"hour={partition_dt.hour:02d}/"
            f"{partition_dt.strftime('%Y%m%dT%H%M%S')}-{int(time.time() * 1000)}.jsonl"
        )

        body = serialize_to_jsonl(items)

        s3.put_object(
            Bucket=BUCKET,
            Key=key,
            Body=body.encode("utf-8"),
            ContentType="application/x-ndjson",
        )

        written += len(items)
        logger.info(f"Wrote {len(items)} records for table={table_name} to s3://{BUCKET}/{key}")

    return {"statusCode": 200, "records_processed": written}
