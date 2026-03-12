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


def _safe_amount(obj, key="amount"):
    if isinstance(obj, dict):
        return obj.get(key)
    return None


def _derive_curation_entity_type(sk: str) -> str:
    if sk == "BRAND":
        return "brand"
    if sk.startswith("PRODUCT#"):
        return "product"
    if sk.startswith("historicalSales#"):
        return "historical"
    if sk == "reportTracker":
        return "report_tracker"
    if sk == "RATECARD_METADATA":
        return "ratecard_metadata"
    if sk.startswith("RATECARD_v"):
        return "ratecard_version"
    return "unknown"


def _flatten_curation_record(rec: dict) -> dict:
    flat = {}
    for k, v in rec.items():
        if isinstance(v, (dict, list)):
            continue
        flat[k] = v

    sk = rec.get("sk", "")
    entity_type = _derive_curation_entity_type(sk)
    flat["entity_type"] = entity_type

    if entity_type == "brand":
        _flatten_brand(rec, flat)
    elif entity_type == "product":
        _flatten_product(rec, flat)
    elif entity_type == "historical":
        flat["marketplace"] = sk.split("#", 1)[1] if "#" in sk else None
    elif entity_type == "ratecard_metadata":
        flat["ratecard_name"] = rec.get("name")
        flat["ratecard_category"] = rec.get("category")
        flat["ratecard_valid_from"] = rec.get("validFrom")

    return flat


def _flatten_brand(rec: dict, flat: dict):
    bi = rec.get("brandInfo")
    if isinstance(bi, dict):
        flat["brand_name"] = bi.get("brandName")
        flat["poc_name"] = bi.get("pocName")
        flat["poc_email_address"] = bi.get("pocEmailAddress")
        flat["poc_phone_number"] = bi.get("pocPhoneNumber")
        flat["vat_id"] = bi.get("vatID")
        flat["manufacturer"] = bi.get("manufacturer")
        flat["comment"] = bi.get("comment")
        flat["main_marketplace"] = bi.get("mainMarketplace")
        flat["legal_entity_name"] = bi.get("legalEntityName")
        flat["address"] = bi.get("address")
        flat["post_code"] = bi.get("postCode")
        flat["locality"] = bi.get("locality")
        flat["business_registration_country"] = bi.get("businessRegistrationCountry")

    ct = rec.get("commercialTerms")
    if isinstance(ct, dict):
        flat["contract_status"] = ct.get("contractStatus")
        flat["date_of_signature"] = ct.get("dateOfSignature")
        flat["revenue_model"] = ct.get("revenueModel")
        flat["payment_method_due_date_in_days"] = ct.get("paymentMethodDueDateInDays")
        flat["product_order_discount"] = ct.get("productOrderDiscount")
        flat["product_order_discount_duration_in_months"] = ct.get("productOrderDiscountDurationInMonths")
        flat["po_closure_days_terms"] = ct.get("poClosureDaysTerms")
        flat["commercial_minimum_order_quantity"] = ct.get("minimumOrderQuantity")
        flat["unsellable_brand_contribution"] = ct.get("unsellableBrandContribution")
        flat["brand_return_rights"] = ct.get("brandReturnRights")
        flat["marketplace_strategy"] = ct.get("marketplaceStrategy")
        flat["termination_reason"] = ct.get("terminationReason")
        flat["termination_date"] = ct.get("terminationDate")
        flat["termination_notice_date"] = ct.get("terminationNoticeDate")

    spf = rec.get("sourcingProductsFilters")
    if isinstance(spf, dict):
        flat["sourcing_min_asp"] = spf.get("minASP")
        flat["sourcing_max_asp"] = spf.get("maxASP")
        flat["sourcing_min_rating"] = spf.get("minRating")
        flat["sourcing_min_reviews"] = spf.get("minReviews")

    ss = rec.get("sourcingStatus")
    if isinstance(ss, dict):
        flat["sourcing_status"] = ss.get("status")
        flat["sourcing_error_reason"] = ss.get("errorReason")
        flat["sourcing_status_updated_at"] = ss.get("statusUpdatedAt")


def _flatten_product(rec: dict, flat: dict):
    img = rec.get("image")
    if isinstance(img, dict):
        flat["image_link"] = img.get("link")
        flat["image_width"] = img.get("width")
        flat["image_height"] = img.get("height")

    lc = rec.get("logisticConstraints")
    if not isinstance(lc, dict):
        lc = rec.get("logisticConstraintsManualOverride")
    if isinstance(lc, dict):
        flat["logistic_units_per_box"] = lc.get("numberOfUnitsPerBox")
        flat["logistic_units_per_pallet"] = lc.get("numberOfUnitsPerPallet")
        flat["logistic_units_per_20ft"] = lc.get("numberOfUnitsPer20ftContainer")
        flat["logistic_units_per_40ft"] = lc.get("numberOfUnitsPer40ftContainer")


def _flatten_record(rec: dict, prefix: str = "items") -> dict:
    if prefix == "curation":
        return _flatten_curation_record(rec)

    flat = {}
    for k, v in rec.items():
        if isinstance(v, (dict, list)):
            continue
        flat[k] = v

    sk = rec.get("sortKey", "")
    if not sk.startswith("offer#"):
        main_img = rec.get("mainImage")
        if isinstance(main_img, dict):
            flat["mainimage"] = main_img.get("link")
        bp = rec.get("bulletPoints")
        if isinstance(bp, list):
            flat["bulletpoints"] = " | ".join(str(b) for b in bp)
        kw = rec.get("keywords")
        if isinstance(kw, list):
            flat["keywords"] = ", ".join(str(k) for k in kw)
        gi = rec.get("globalInsights")
        if isinstance(gi, dict):
            flat["global_reviews"] = gi.get("reviews")
            flat["global_rating"] = gi.get("rating")
            flat["global_price"] = _safe_amount(gi.get("price"))
        return flat

    sp = rec.get("sellingPrice")
    flat["selling_price"] = _safe_amount(sp)
    flat["selling_currency"] = _safe_amount(sp, "currency")

    op = rec.get("originalPrice")
    flat["original_price"] = _safe_amount(op)

    bp = rec.get("basePrice")
    flat["base_price"] = _safe_amount(bp)

    bcs = rec.get("bcsProfitability")
    if isinstance(bcs, dict):
        flat["margin"] = _safe_amount(bcs.get("margin"))
        flat["margin_percentage"] = bcs.get("marginPercentage")
        flat["bcs_price"] = _safe_amount(bcs.get("price"))
        flat["total_cost"] = _safe_amount(bcs.get("totalCost"))

    cbc = rec.get("costsByCategory")
    if isinstance(cbc, dict):
        flat["cost_total"] = _safe_amount(cbc.get("total"))
        flat["cost_marketplace"] = _safe_amount(cbc.get("marketplace"))
        flat["cost_cogs"] = _safe_amount(cbc.get("cogs"))
        flat["cost_marketing"] = _safe_amount(cbc.get("marketing"))
        flat["cost_fulfillment"] = _safe_amount(cbc.get("fulfillmentAndDelivery"))
        flat["cost_first_mile"] = _safe_amount(cbc.get("firstMileLogistics"))
        flat["cost_sales_tax"] = _safe_amount(cbc.get("salesTax"))

    flat["vat_rate"] = rec.get("vatRateDecimal")
    flat["fulfillment_channel"] = rec.get("fulfillmentChannel")
    flat["is_published"] = rec.get("isPublished") or rec.get("published")

    return flat


def _flatten_dataframe(df, prefix: str = "items"):
    import pandas as pd
    records = df.to_dict("records")
    flattened = [_flatten_record(r, prefix) for r in records]
    return pd.DataFrame(flattened)


def handler(event, context):
    import awswrangler as wr
    import pandas as pd

    dry_run = event.get("dry_run", False)
    requested_prefixes = event.get("prefixes")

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

        jsonl_keys = _list_jsonl_files(BUCKET, s3_prefix)

        if not jsonl_keys:
            logger.info(f"No JSONL files found for {prefix}, skipping")
            results.append({"prefix": prefix, "status": "skipped", "reason": "no_jsonl_files"})
            continue

        logger.info(f"Found {len(jsonl_keys)} JSONL files for {prefix}")

        try:
            all_records = []
            for i, key in enumerate(jsonl_keys):
                body = s3.get_object(Bucket=BUCKET, Key=key)["Body"].read().decode("utf-8")
                for line in body.strip().split("\n"):
                    if line:
                        all_records.append(_flatten_record(json.loads(line), prefix))
                if (i + 1) % 500 == 0:
                    logger.info(f"Read {i + 1}/{len(jsonl_keys)} files, {len(all_records)} records so far")

            if not all_records:
                logger.info(f"All JSONL files empty for {prefix}, skipping")
                results.append({"prefix": prefix, "status": "skipped", "reason": "all_empty"})
                continue

            logger.info(f"Read {len(all_records)} records from {len(jsonl_keys)} files for {prefix}")
            combined = pd.DataFrame(all_records)
            logger.info(f"DataFrame with {len(combined)} rows, {len(combined.columns)} columns for {prefix}")
            del all_records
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

        now = datetime.now(timezone.utc)
        dt_partition = now.strftime("%Y-%m-%d")
        parquet_key = (
            f"{s3_prefix}compacted/dt={dt_partition}/"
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

        try:
            s3.head_object(Bucket=BUCKET, Key=parquet_key)
        except Exception as e:
            logger.error(f"Parquet verification failed for {parquet_key}, skipping JSONL deletion: {e}")
            results.append({"prefix": prefix, "status": "error", "error": f"Parquet verify failed: {e}"})
            continue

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
    keys = []
    paginator = s3.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
        for obj in page.get("Contents", []):
            if obj["Key"].endswith(".jsonl"):
                keys.append(obj["Key"])
    return keys


def _delete_keys(bucket: str, keys: list) -> tuple[int, list[str]]:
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
