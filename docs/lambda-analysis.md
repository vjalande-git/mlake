# Lambda Functions Analysis

_Generated: 2026-03-12_

## Architecture Overview

```
DynamoDB (ItemsTable, cross-account)
  ├── DynamoDB Streams ──► stream_processor ──► S3 JSONL (tables/items/year=.../hour=.../*.jsonl)
  └── Manual ──► initial_loader ──► S3 JSONL (tables/items/year=.../initial-load-*.jsonl)
                                          │
                                          ▼
                                    crawler_trigger ──► Glue Crawler (if S3 source)
                                          │
S3 raw/ uploads                           │
  └── parquet_converter ──► S3 Parquet (tables/{name}/*.parquet)
          │                               │
          └───────────────────────────────►│
                                          │
EventBridge (hourly) ──► compaction ──► S3 Parquet (tables/items/compacted/*.parquet)
                                          │
                                          ▼
                                    Glue Catalog ◄── CDK-managed table definitions
                                          │
HTTP (CloudFront + Lambda URL) ──► query_api ──► Bedrock (Claude) + Athena
```

## Lambda Functions

### 1. stream_processor
| Property | Value |
|----------|-------|
| **Purpose** | Processes DynamoDB Streams CDC events, writes time-partitioned JSONL to S3 |
| **Trigger** | DynamoDB Streams (same-account) / EventBridge (cross-account) |
| **Runtime** | Python 3.12, 256 MB, 2 min timeout |
| **Reads** | DynamoDB Stream records |
| **Writes** | S3 `tables/{prefix}/year={Y}/month={M}/day={D}/hour={H}/{ts}.jsonl` |
| **Status** | **Active, essential** — primary data ingestion path |

Enriches each record with `_event_type` (INSERT/MODIFY/REMOVE), `_event_timestamp`, `_sequence_number`. Has a DLQ (SQS, 14-day retention) for failed batches.

---

### 2. initial_loader
| Property | Value |
|----------|-------|
| **Purpose** | Full DynamoDB table scan → S3 JSONL export |
| **Trigger** | Manual invocation only (no automated trigger) |
| **Runtime** | Python 3.12, 512 MB, 15 min timeout |
| **Reads** | DynamoDB table (full scan, supports cross-account via STS AssumeRole) |
| **Writes** | S3 `tables/{prefix}/year={Y}/month={M}/day={D}/initial-load-{i}.jsonl` |
| **Status** | **Active, low-frequency** — used once per table onboarding, then idle |

Records tagged with `_event_type: "INITIAL_LOAD"`.

---

### 3. compaction
| Property | Value |
|----------|-------|
| **Purpose** | Compacts JSONL files into a single Parquet file per table, flattening nested offer financial data |
| **Trigger** | EventBridge schedule — every 1 hour |
| **Runtime** | Python 3.12, 2048 MB, 10 min timeout, AWS Pandas layer |
| **Reads** | S3 `tables/{prefix}/*.jsonl` |
| **Writes** | S3 `tables/{prefix}/compacted/{ts}-{count}-records.parquet` |
| **Deletes** | Source JSONL files after successful compaction |
| **Status** | **Active, essential** — keeps the compacted table fresh |

Flattens nested maps into top-level columns: `selling_price`, `margin`, `margin_percentage`, `cost_*`, `vat_rate`, `fulfillment_channel`, `is_published`.

---

### 4. query_api
| Property | Value |
|----------|-------|
| **Purpose** | REST API for natural language data lake queries |
| **Trigger** | Lambda Function URL (via CloudFront) + API Gateway |
| **Runtime** | Python 3.12, 3008 MB, 15 min timeout |
| **Services** | Bedrock (Claude), Athena, Glue, S3, Cognito |
| **Status** | **Active, essential** — the user-facing API |

**Endpoints:**
- `POST /query` — NLQ → SQL → Athena execution → results
- `POST /analyze` — AI analysis of query results
- `POST /visualize` — chart type recommendation
- `POST /refine` — alternative query suggestions on error
- `POST /summarize` — executive summary of large result sets
- `GET /tables` — list available tables with schemas
- `GET /history` — last 50 queries
- `POST /cache/invalidate` — clear schema cache
- `POST /api/query/submit` + `GET /api/query/{job_id}` — async query (authenticated)

**Service modules:** `nlq_service`, `athena_service`, `schema_service`, `analysis_service`, `visualization_service`, `refinement_service`, `summary_service`, `auth_service`

---

### 5. crawler_trigger
| Property | Value |
|----------|-------|
| **Purpose** | Triggers Glue crawlers when files land in `tables/` S3 prefix |
| **Trigger** | S3 OBJECT_CREATED on `tables/*` prefix |
| **Runtime** | Python 3.12, 128 MB, 30 sec timeout |
| **Status** | **Effectively unused** (see below) |

**Why it's unused:** Crawlers are only created for S3 sources (`type: "s3"` in tables.json). There are currently **zero S3 sources** — all S3 sources were removed in commit `c0d4c52`. The only data source is `items` (DynamoDB), whose Glue tables are created directly in CDK (both the raw JSONL table and the compacted Parquet table). The `CRAWLER_MAP` environment variable is an empty JSON object `{}`.

The lambda still fires on every S3 write to `tables/` (stream_processor writes, compaction writes) but does nothing because no table name maps to a crawler.

---

### 6. parquet_converter
| Property | Value |
|----------|-------|
| **Purpose** | Converts CSV/JSON uploads in `raw/` prefix to Parquet in `tables/` prefix |
| **Trigger** | S3 OBJECT_CREATED on `raw/*` prefix |
| **Runtime** | Python 3.12, 1024 MB, 5 min timeout, AWS Pandas layer |
| **Status** | **Idle** — still deployed, but no data flows through `raw/` currently |

This lambda supports ad-hoc CSV/JSON uploads. It works correctly but isn't actively used because all current data comes from DynamoDB Streams, not raw file uploads. It would become active again if a new S3 source type is added to `tables.json`.

---

## Shared Utilities

### `lambdas/shared/dynamodb_utils.py`
- `DynamoDBEncoder` — JSON encoder for DynamoDB types (Decimal, Binary, Sets)
- `deserialize_dynamodb_item()` — DynamoDB wire format → Python dict
- `serialize_to_jsonl()` — list of dicts → JSONL string

**Used by:** stream_processor, initial_loader

### `lambdas/shared/retry.py`
- `retry_with_backoff()` — decorator for exponential backoff on transient AWS errors

**Used by:** **Nothing** — defined but never imported anywhere. Dead code.

---

## Summary: What's Not Doing Anything

| Component | Status | Reason | Recommendation |
|-----------|--------|--------|----------------|
| **crawler_trigger** | Deployed, fires on every S3 write, does nothing | No S3 sources → no crawlers → empty CRAWLER_MAP | Remove or skip if no S3 sources planned |
| **parquet_converter** | Deployed, never triggered | No files uploaded to `raw/` prefix | Keep if ad-hoc uploads planned, otherwise remove |
| **shared/retry.py** | Dead code | Never imported by any lambda | Remove or start using it |
| **Glue crawler infrastructure** | Crawler role + CSV classifier deployed | No crawlers created (0 S3 sources) | Remove if S3 sources not planned |
| **items raw Glue table** | Deployed in CDK | Points to JSONL location but compaction deletes JSONL files; table is hidden in UI | Remove from CDK (hidden=true means users can't query it anyway) |

## Cost Implications

- **crawler_trigger** invokes on every S3 object created under `tables/` — this includes every JSONL file from stream_processor (batches of ~100 records) and every compaction output. Each invocation is billed even though the function does nothing.
- **parquet_converter** only invokes on `raw/` writes, so no cost if nothing uploads there.
- **Glue crawler role** and **CSV classifier** are free when idle (no crawler runs).
