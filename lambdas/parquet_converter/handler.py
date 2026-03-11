import os
import logging
import urllib.parse

logger = logging.getLogger()
logger.setLevel(logging.INFO)

BUCKET = os.environ.get("DATA_LAKE_BUCKET", "")


def handler(event, context):
    converted = []
    errors = []

    for record in event.get("Records", []):
        source_key = urllib.parse.unquote_plus(record["s3"]["object"]["key"])
        source_bucket = record["s3"]["bucket"]["name"]
        logger.info(f"Processing: s3://{source_bucket}/{source_key}")

        parts = source_key.split("/")
        if len(parts) < 3 or parts[0] != "raw":
            logger.info(f"Ignoring key outside raw/ prefix: {source_key}")
            continue

        table_name = parts[1]
        filename = parts[-1]

        lower = filename.lower()
        if lower.endswith(".parquet"):
            logger.info(f"Already Parquet, copying directly: {source_key}")
            _copy_to_tables(source_bucket, source_key, table_name, filename)
            converted.append(source_key)
            continue

        try:
            df = _read_source(source_bucket, source_key, lower)
        except Exception as e:
            logger.error(f"Failed to read {source_key}: {e}")
            errors.append({"key": source_key, "error": str(e)})
            continue

        if df.empty:
            logger.warning(f"Empty file, skipping: {source_key}")
            continue

        df = _optimize_types(df)

        parquet_filename = _swap_extension(filename, ".parquet")
        dest_key = f"tables/{table_name}/{parquet_filename}"
        dest_path = f"s3://{BUCKET}/{dest_key}"

        try:
            import awswrangler as wr
            wr.s3.to_parquet(
                df=df,
                path=dest_path,
                compression="snappy",
            )
            logger.info(
                f"Converted {source_key} → {dest_key} "
                f"({len(df)} rows, {len(df.columns)} cols)"
            )
            converted.append(dest_key)
        except Exception as e:
            logger.error(f"Failed to write Parquet for {source_key}: {e}")
            errors.append({"key": source_key, "error": str(e)})

    return {
        "statusCode": 200,
        "converted": converted,
        "errors": errors,
    }


def _read_source(bucket: str, key: str, lower_filename: str):
    import awswrangler as wr

    path = f"s3://{bucket}/{key}"

    if lower_filename.endswith(".csv"):
        return wr.s3.read_csv(path=path, dtype_backend="numpy_nullable")
    elif lower_filename.endswith(".json") or lower_filename.endswith(".jsonl"):
        return wr.s3.read_json(path=path, lines=lower_filename.endswith(".jsonl"))
    else:
        raise ValueError(f"Unsupported file format: {lower_filename}")


def _optimize_types(df):
    import pandas as pd

    for col in df.columns:
        if df[col].dtype == object:
            numeric = pd.to_numeric(df[col], errors="coerce")
            non_null_original = df[col].notna().sum()
            non_null_converted = numeric.notna().sum()

            if non_null_original > 0 and non_null_converted / non_null_original >= 0.95:
                df[col] = numeric
    return df


def _swap_extension(filename: str, new_ext: str) -> str:
    base = filename.rsplit(".", 1)[0] if "." in filename else filename
    return f"{base}{new_ext}"


def _copy_to_tables(bucket: str, source_key: str, table_name: str, filename: str):
    import boto3
    s3 = boto3.client("s3")
    dest_key = f"tables/{table_name}/{filename}"
    s3.copy_object(
        Bucket=BUCKET,
        Key=dest_key,
        CopySource={"Bucket": bucket, "Key": source_key},
    )
    logger.info(f"Copied {source_key} → {dest_key}")
