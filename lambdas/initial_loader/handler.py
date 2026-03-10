"""
Initial full-load from DynamoDB table to S3.

Scans the entire DynamoDB table and writes all items to S3
as JSON Lines files, partitioned by date. This is used for
the initial backfill before DynamoDB Streams takes over for
real-time sync.

Invoked as a Lambda (or can run locally) with input:
{
    "table_name": "ItemsTable",
    "s3_prefix": "items-table",
    "batch_size": 1000
}
"""

import os
import logging
from datetime import datetime, timezone

import boto3

from dynamodb_utils import deserialize_dynamodb_item, serialize_to_jsonl

logger = logging.getLogger()
logger.setLevel(logging.INFO)

s3 = boto3.client("s3")

BUCKET = os.environ["DATA_LAKE_BUCKET"]

# Allowlist of cross-account role ARNs (set by CDK via env var)
ALLOWED_ROLE_ARNS = set(
    arn.strip()
    for arn in os.environ.get("ALLOWED_ROLE_ARNS", "").split(",")
    if arn.strip()
)


def _get_dynamodb_client(role_arn: str | None = None):
    """Get a DynamoDB client, optionally assuming a cross-account role."""
    if role_arn:
        if ALLOWED_ROLE_ARNS and role_arn not in ALLOWED_ROLE_ARNS:
            raise ValueError(f"role_arn not in allowlist: {role_arn}")
        sts = boto3.client("sts")
        creds = sts.assume_role(
            RoleArn=role_arn,
            RoleSessionName="mlc-data-lake-initial-loader",
        )["Credentials"]
        return boto3.client(
            "dynamodb",
            aws_access_key_id=creds["AccessKeyId"],
            aws_secret_access_key=creds["SecretAccessKey"],
            aws_session_token=creds["SessionToken"],
        )
    return boto3.client("dynamodb")


def handler(event, context):
    table_name = event["table_name"]
    s3_prefix = event.get("s3_prefix", table_name)
    batch_size = event.get("batch_size", 1000)
    role_arn = event.get("role_arn")

    if batch_size < 1 or batch_size > 10000:
        return {"statusCode": 400, "error": "batch_size must be between 1 and 10000"}

    dynamodb = _get_dynamodb_client(role_arn)

    now = datetime.now(timezone.utc)
    base_prefix = f"tables/{s3_prefix}/year={now.year}/month={now.month:02d}/day={now.day:02d}"

    paginator = dynamodb.get_paginator("scan")
    page_iterator = paginator.paginate(
        TableName=table_name,
        PaginationConfig={"PageSize": batch_size},
    )

    total_items = 0
    file_index = 0

    for page in page_iterator:
        items = page.get("Items", [])
        if not items:
            continue

        deserialized = []
        for raw_item in items:
            item = deserialize_dynamodb_item(raw_item)
            item["_event_type"] = "INITIAL_LOAD"
            item["_event_timestamp"] = int(now.timestamp())
            deserialized.append(item)

        key = f"{base_prefix}/initial-load-{file_index:06d}.jsonl"
        body = serialize_to_jsonl(deserialized)

        s3.put_object(
            Bucket=BUCKET,
            Key=key,
            Body=body.encode("utf-8"),
            ContentType="application/x-ndjson",
        )

        total_items += len(deserialized)
        file_index += 1
        logger.info(f"Wrote batch {file_index}: {len(deserialized)} items to s3://{BUCKET}/{key}")

    logger.info(f"Initial load complete: {total_items} items in {file_index} files for table={table_name}")

    return {
        "statusCode": 200,
        "table_name": table_name,
        "total_items": total_items,
        "files_written": file_index,
    }
