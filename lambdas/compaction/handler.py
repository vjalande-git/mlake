"""
JSONL-to-Parquet compaction job.

Merges many small JSONL files (from DynamoDB Streams) into fewer large
Parquet files for efficient Athena queries. Runs on a schedule (e.g. hourly).

For each DynamoDB-sourced table:
1. Lists all .jsonl files under tables/{prefix}/
2. Reads them into a single DataFrame
3. Writes as Snappy-compressed Parquet, partitioned by date
4. Deletes the original JSONL files

Input (from EventBridge schedule or manual invoke):
{
    "prefixes": ["items-table", "offers-table"],   # optional, defaults to all dynamodb sources
    "dry_run": false                                 # if true, logs but doesn't write/delete
}
"""

import os
import json
import logging
from datetime import datetime, timezone

import boto3

logger = logging.getLogger()
logger.setLevel(logging.INFO)

s3 = boto3.client("s3")

BUCKET = os.environ.get("DATA_LAKE_BUCKET", "")
SOURCE_METADATA = json.loads(os.environ.get("SOURCE_METADATA", "[]"))


def handler(event, context):
    """Compact JSONL files into Parquet for configured DynamoDB sources."""
    import awswrangler as wr
    import pandas as pd

    dry_run = event.get("dry_run", False)
    requested_prefixes = event.get("prefixes")

    # Determine which prefixes to compact
    dynamodb_sources = [s for s in SOURCE_METADATA if s.get("type") == "dynamodb"]
    if requested_prefixes:
        prefixes = requested_prefixes
    else:
        prefixes = [s["name"] for s in dynamodb_sources]

    if not prefixes:
        logger.info("No DynamoDB sources configured, nothing to compact")
        return {"statusCode": 200, "compacted": []}

    results = []

    for prefix in prefixes:
        s3_prefix = f"tables/{prefix}/"
        logger.info(f"Compacting {s3_prefix} in s3://{BUCKET}")

        # List all JSONL files
        jsonl_keys = _list_jsonl_files(BUCKET, s3_prefix)

        if not jsonl_keys:
            logger.info(f"No JSONL files found for {prefix}, skipping")
            results.append({"prefix": prefix, "status": "skipped", "reason": "no_jsonl_files"})
            continue

        logger.info(f"Found {len(jsonl_keys)} JSONL files for {prefix}")

        # Read all JSONL files into a single DataFrame
        try:
            dfs = []
            for key in jsonl_keys:
                path = f"s3://{BUCKET}/{key}"
                df = wr.s3.read_json(path=path, lines=True)
                if not df.empty:
                    dfs.append(df)

            if not dfs:
                logger.info(f"All JSONL files empty for {prefix}, skipping")
                results.append({"prefix": prefix, "status": "skipped", "reason": "all_empty"})
                continue

            combined = pd.concat(dfs, ignore_index=True)
            logger.info(f"Combined {len(combined)} records from {len(dfs)} files for {prefix}")
        except Exception as e:
            logger.error(f"Failed to read JSONL files for {prefix}: {e}")
            results.append({"prefix": prefix, "status": "error", "error": str(e)})
            continue

        if dry_run:
            logger.info(f"[DRY RUN] Would write {len(combined)} records and delete {len(jsonl_keys)} files for {prefix}")
            results.append({
                "prefix": prefix,
                "status": "dry_run",
                "records": len(combined),
                "files_to_delete": len(jsonl_keys),
            })
            continue

        # Write as Parquet, partitioned by date columns if present
        now = datetime.now(timezone.utc)
        parquet_key = (
            f"{s3_prefix}compacted/"
            f"{now.strftime('%Y%m%dT%H%M%S')}-{len(combined)}-records.parquet"
        )
        parquet_path = f"s3://{BUCKET}/{parquet_key}"

        try:
            wr.s3.to_parquet(
                df=combined,
                path=parquet_path,
                compression="snappy",
            )
            logger.info(f"Wrote compacted Parquet: {parquet_key} ({len(combined)} records)")
        except Exception as e:
            logger.error(f"Failed to write Parquet for {prefix}: {e}")
            results.append({"prefix": prefix, "status": "error", "error": str(e)})
            continue

        # Verify Parquet was written before deleting JSONL
        try:
            s3.head_object(Bucket=BUCKET, Key=parquet_key)
        except Exception as e:
            logger.error(f"Parquet verification failed for {parquet_key}, skipping JSONL deletion: {e}")
            results.append({"prefix": prefix, "status": "error", "error": f"Parquet verify failed: {e}"})
            continue

        # Delete original JSONL files
        deleted, delete_errors = _delete_keys(BUCKET, jsonl_keys)
        if delete_errors:
            logger.warning(f"{len(delete_errors)} JSONL files failed to delete for {prefix}: {delete_errors[:5]}")
        logger.info(f"Deleted {deleted}/{len(jsonl_keys)} JSONL files for {prefix}")

        results.append({
            "prefix": prefix,
            "status": "compacted",
            "records": len(combined),
            "jsonl_deleted": deleted,
            "parquet_key": parquet_key,
        })

    return {"statusCode": 200, "compacted": results}


def _list_jsonl_files(bucket: str, prefix: str) -> list:
    """List all .jsonl files under an S3 prefix."""
    keys = []
    paginator = s3.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
        for obj in page.get("Contents", []):
            if obj["Key"].endswith(".jsonl"):
                keys.append(obj["Key"])
    return keys


def _delete_keys(bucket: str, keys: list) -> tuple[int, list[str]]:
    """Delete S3 objects in batches of 1000 (S3 limit).

    Returns (deleted_count, list_of_failed_keys).
    """
    deleted = 0
    errors = []
    for i in range(0, len(keys), 1000):
        batch = keys[i:i + 1000]
        response = s3.delete_objects(
            Bucket=bucket,
            Delete={"Objects": [{"Key": k} for k in batch]},
        )
        deleted += len(response.get("Deleted", []))
        for err in response.get("Errors", []):
            errors.append(err.get("Key", "unknown"))
    return deleted, errors
