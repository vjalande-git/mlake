# MLC Data Lake

A config-driven, serverless data lake with **natural language querying**. Upload CSV/JSON files to S3, and query them in plain English — powered by Claude (AWS Bedrock) and Athena.

Add a new data source by adding one entry to `tables.json` and redeploying. The system automatically discovers schemas, builds a Glue catalog, and makes data queryable via English or SQL.

---

## Table of Contents

- [Architecture](#architecture)
  - [High-Level Flow](#high-level-flow)
  - [Data Ingestion Pipeline](#data-ingestion-pipeline)
  - [Query Pipeline (Low-Level)](#query-pipeline-low-level)
  - [AWS Infrastructure](#aws-infrastructure)
- [How It Works](#how-it-works)
- [Project Structure](#project-structure)
- [API Reference](#api-reference)
- [Web GUI](#web-gui)
- [Configuration](#configuration)
- [Development](#development)
- [Deployment](#deployment)
- [Adding a New Data Source](#adding-a-new-data-source)
- [Authentication](#authentication)
- [Security](#security)
- [DynamoDB Streams (CDC)](#dynamodb-streams-cdc)
- [Compaction](#compaction)

---

## Architecture

### High-Level Flow

```mermaid
flowchart LR
    subgraph Sources["Data Sources"]
        S3F["CSV / JSON files"]
        DDB["DynamoDB Tables"]
    end

    subgraph Ingestion["Auto-Ingestion"]
        S3Event["S3 Event\nNotification"]
        CT["Crawler Trigger\nLambda"]
        GC["Glue Crawler"]
        SP["Stream Processor\nLambda"]
        CMP["Compaction\nLambda (hourly)"]
    end

    subgraph Catalog["Schema Discovery"]
        GLU["Glue Data Catalog\n(auto-discovered schema)"]
        CFG["tables.json\n(column descriptions)"]
    end

    subgraph Query["NLQ Pipeline"]
        GUI["Web GUI"]
        API["FastAPI\n(Lambda + API GW)"]
        LLM["Claude\n(Bedrock)"]
        ATH["Athena\n(SQL Engine)"]
    end

    User((User)) -->|"plain English"| GUI
    GUI --> API
    S3F -->|upload| S3Event -->|trigger| CT --> GC --> GLU
    DDB -->|"streams"| SP -->|"JSONL"| S3F
    CMP -->|"hourly merge\nJSONL → Parquet"| S3F
    API -->|schema + question| LLM
    LLM -->|SQL| API
    API -->|execute SQL| ATH
    ATH -->|read schema| GLU
    ATH -->|scan data| S3F
    CFG -->|enrich| API
    ATH -->|results| API -->|JSON| GUI -->|table/JSON| User
```

### Data Ingestion Pipeline

Shows how uploaded files become queryable Athena tables automatically.

```mermaid
flowchart TB
    subgraph Upload["1. Upload"]
        USER_UP["User / Pipeline"] -->|"aws s3 cp file.csv\ns3://bucket/tables/{name}/"| S3["S3 Bucket\nmlc-data-lake-{account}"]
    end

    subgraph Trigger["2. Auto-Trigger"]
        S3 -->|"S3 ObjectCreated event\n(prefix: tables/)"| TRIG["Crawler Trigger Lambda\n(128MB, 30s)"]
        TRIG -->|"reads CRAWLER_MAP env\nextracts table name from key"| TRIG
        TRIG -->|"glue:StartCrawler"| CRAWL["Glue Crawler\n(per-table, CSV classifier)"]
    end

    subgraph Discover["3. Schema Discovery (~1-2 min)"]
        CRAWL -->|"scans S3 path\ndetects CSV headers & types"| CATALOG["Glue Data Catalog\nDatabase: mlc_data_lake"]
        CATALOG --> TABLE["Table: margin_pricing\n44 columns auto-discovered\nCSV SerDe configured"]
    end

    subgraph Ready["4. Queryable"]
        TABLE -->|"available via"| ATHENA["Athena SQL"]
        TABLE -->|"available via"| NLQ["English NLQ"]
    end

    style Upload fill:#1a1d27,stroke:#4f8ff7,color:#e1e4e8
    style Trigger fill:#1a1d27,stroke:#f0883e,color:#e1e4e8
    style Discover fill:#1a1d27,stroke:#2ea043,color:#e1e4e8
    style Ready fill:#1a1d27,stroke:#a371f7,color:#e1e4e8
```

### Query Pipeline (Low-Level)

Detailed sequence of what happens when a user asks a question in English.

```mermaid
sequenceDiagram
    actor User
    participant GUI as Web GUI
    participant FastAPI as FastAPI Lambda
    participant Schema as Schema Service
    participant Glue as Glue Data Catalog
    participant NLQ as NLQ Service
    participant Bedrock as AWS Bedrock<br/>(Claude)
    participant Validator as SQL Validator
    participant Athena as Athena

    User->>GUI: "What is the average margin per marketplace?"
    GUI->>FastAPI: POST /query { question }

    rect rgb(30, 33, 45)
        Note over FastAPI,Glue: Step 1: Schema Resolution (cached 5 min)
        FastAPI->>Schema: get_schema_description(database)
        Schema->>Glue: glue.get_tables(mlc_data_lake)
        Glue-->>Schema: Table definitions (columns, types, partitions)
        Schema->>Schema: Enrich with tables.json metadata<br/>(column descriptions, source type, format)
        Schema-->>FastAPI: Formatted schema string
    end

    rect rgb(25, 35, 50)
        Note over FastAPI,Bedrock: Step 2: English → SQL
        FastAPI->>NLQ: text_to_sql(question, schema, database)
        NLQ->>Bedrock: bedrock.invoke_model()<br/>System: SQL rules + schema<br/>User: question
        Bedrock-->>NLQ: Raw SQL text
        NLQ->>NLQ: Strip code fences if present
        NLQ->>Validator: _validate_sql(sql)
        Note over Validator: Multi-layer validation:<br/>1. Strip comments & strings<br/>2. Reject forbidden keywords<br/>3. Reject multiple statements<br/>4. Require SELECT/WITH prefix
        Validator-->>NLQ: Valid
        NLQ-->>FastAPI: SQL query string
    end

    rect rgb(30, 40, 30)
        Note over FastAPI,Athena: Step 3: Execute & Return
        FastAPI->>Athena: start_query_execution(sql)
        loop Poll (max 60s, exponential backoff)
            FastAPI->>Athena: get_query_execution()
            Athena-->>FastAPI: RUNNING / SUCCEEDED / FAILED
        end
        FastAPI->>Athena: get_query_results()
        Note over Athena: Paginated results<br/>(follows NextToken)
        Athena-->>FastAPI: Rows + columns
    end

    FastAPI-->>GUI: { sql, columns, rows, row_count, execution_time_ms }
    GUI-->>User: Step 1: SQL | Step 2: Status | Step 3: Table/JSON
```

### AWS Infrastructure

All resources deployed via a single CDK stack.

```mermaid
graph TB
    subgraph CDK["MlcDataLakeStack (CDK v2, TypeScript)"]
        subgraph Storage["Storage"]
            S3["S3 Bucket\nmlc-data-lake-{account}\n- SSE-S3 encryption\n- Block all public access\n- Enforce SSL\n- 90d → IA lifecycle\n- 7d Athena results expiry\n- RETAIN on delete"]
        end

        subgraph GlueLayer["Glue (Schema Discovery)"]
            GDB["Glue Database\nmlc_data_lake"]
            GCLS["CSV Classifier\nmlc-csv-with-headers\n- header: PRESENT\n- delimiter: comma\n- quote: double-quote"]
            GCR1["Crawler: order-reports"]
            GCR2["Crawler: brand-sales"]
            GCR3["Crawler: margin-pricing"]
            GROLE["Glue Crawler IAM Role\n+ AWSGlueServiceRole\n+ S3 read"]
        end

        subgraph AthenaLayer["Athena"]
            AWG["Workgroup: mlc-data-lake\n- Output: s3://bucket/athena-results/\n- SSE-S3 encryption\n- 10GB scan cutoff\n- CloudWatch metrics"]
        end

        subgraph Lambdas["Lambda Functions"]
            CTL["Crawler Trigger\nPython 3.12 | 128MB | 30s\nTrigger: S3 ObjectCreated\nEnv: CRAWLER_MAP"]
            QAL["Query API\nPython 3.12 | 512MB | 60s\nBundled: pip + FastAPI\nEnv: GLUE_DATABASE,\nATHENA_WORKGROUP,\nSOURCE_METADATA"]
            PCL["Parquet Converter\nPython 3.12 | 1024MB | 5min\nTrigger: S3 raw/ ObjectCreated\nLayer: awswrangler"]
            SPL["Stream Processor\nPython 3.12 | 256MB | 60s\nTrigger: DynamoDB Streams\nBatch: 100, 30s window"]
            ILL["Initial Loader\nPython 3.12 | 1024MB | 15min\nManual invoke\nFull table scan → S3"]
            CML["Compaction\nPython 3.12 | 2048MB | 10min\nTrigger: EventBridge (hourly)\nLayer: awswrangler"]
        end

        subgraph AuthLayer["Authentication"]
            POOL["Cognito User Pool\nmlc-data-lake-users\n- Email sign-in\n- No self-signup\n- Hosted UI"]
            CLIENT["User Pool Client\nOAuth2 Authorization Code\nScopes: openid email profile"]
            AUTHZ["Cognito Authorizer\nValidates JWT on\n/tables, /query,\n/history, /cache"]
        end

        subgraph APILayer["API Gateway"]
            APIGW["REST API: mlc-data-lake\nStage: v1\nRate limit: 50 req/s\nBurst: 100\nEndpoints:\n  GET / (GUI)\n  GET /health\n  GET /health/deep\n  GET /tables 🔒\n  POST /query 🔒\n  GET /history 🔒\n  POST /cache/invalidate 🔒"]
        end

        subgraph Frontend["Frontend (S3 + CloudFront)"]
            FE_S3["S3 Bucket\nmlc-data-lake-frontend-{account}\nStatic Next.js export"]
            CF["CloudFront Distribution\nHTTPS, SPA routing\nOAC (no public bucket)"]
        end

        subgraph Monitoring["CloudWatch"]
            ALARM1["Error Alarm\n>10 errors in 5 min"]
            ALARM2["Latency Alarm\np99 > 30s"]
        end
    end

    S3 -->|event notification| CTL
    CTL -->|start crawler| GCR1 & GCR2 & GCR3
    GCR1 & GCR2 & GCR3 -->|discover schema| GDB
    GCLS -->|classify CSVs| GCR1 & GCR2 & GCR3
    GROLE -->|assumed by| GCR1 & GCR2 & GCR3
    CF -->|serve| FE_S3
    CF -->|"user login"| POOL
    POOL -->|validate JWT| AUTHZ
    AUTHZ -->|authorize| APIGW
    APIGW -->|proxy| QAL
    QAL -->|query| AWG
    AWG -->|catalog| GDB
    AWG -->|scan| S3
    QAL -->|invoke| BEDROCK["AWS Bedrock\n(Claude)"]
    QAL -->|metrics| ALARM1 & ALARM2

    style CDK fill:#0d1117,stroke:#30363d,color:#e6edf3
    style Storage fill:#1a1d27,stroke:#4f8ff7,color:#e1e4e8
    style GlueLayer fill:#1a1d27,stroke:#f0883e,color:#e1e4e8
    style AthenaLayer fill:#1a1d27,stroke:#a371f7,color:#e1e4e8
    style Lambdas fill:#1a1d27,stroke:#2ea043,color:#e1e4e8
    style AuthLayer fill:#1a1d27,stroke:#d29922,color:#e1e4e8
    style APILayer fill:#1a1d27,stroke:#da3633,color:#e1e4e8
    style Frontend fill:#1a1d27,stroke:#3fb950,color:#e1e4e8
    style Monitoring fill:#1a1d27,stroke:#7a8190,color:#e1e4e8
```

---

## How It Works

### 1. Config-Driven Setup

All data sources are defined in a single `tables.json` file. At deploy time, CDK reads this file and provisions one Glue Crawler per source.

### 2. Upload & Auto-Discover

When a CSV/JSON file is uploaded to `s3://bucket/tables/{table-name}/`, an S3 event triggers a Lambda that starts the corresponding Glue Crawler. The crawler scans the files, detects column names and types, and registers a table in the Glue Data Catalog. The table is queryable within ~1-2 minutes.

### 3. Natural Language Query

The user types an English question. The system:

1. **Schema Resolution** — reads the Glue catalog (cached for 5 min) and enriches with human-readable descriptions from `tables.json`
2. **English to SQL** — sends the schema + question to Claude (Bedrock) with a system prompt tailored for Athena/Presto SQL dialect
3. **Multi-Layer Validation** — strips comments/strings, rejects DDL/DML keywords, blocks multiple statements, ensures SELECT/WITH prefix
4. **Execution** — runs the SQL on Athena with exponential backoff polling (max 60s), fetches paginated results
5. **Response** — returns the generated SQL, column names, rows, execution time, and row count as JSON

---

## Project Structure

```
mlc-data-lake/
├── tables.json                              # Single source of truth for all data sources
├── Makefile                                 # Dev commands: test, lint, deploy, clean
├── pytest.ini                               # Test configuration
├── requirements-dev.txt                     # Dev/test dependencies
├── .gitignore
│
├── tests/                                   # Unit tests (66 tests)
│   ├── conftest.py                          # Shared fixtures + env setup
│   ├── test_sql_validation.py               # SQL safety validation (20 tests)
│   ├── test_api.py                          # FastAPI endpoint tests (9 tests)
│   ├── test_schema_service.py               # Schema service tests (4 tests)
│   ├── test_dynamodb_utils.py               # Shared utilities tests (7 tests)
│   ├── test_crawler_trigger.py              # Crawler trigger tests (6 tests)
│   ├── test_parquet_converter.py            # Parquet conversion tests (9 tests)
│   └── test_compaction.py                   # Compaction Lambda tests (6 tests)
│
├── lambdas/
│   ├── shared/                              # Shared utilities across Lambdas
│   │   ├── __init__.py
│   │   ├── dynamodb_utils.py                # DynamoDB deserialization + JSONL encoding
│   │   └── retry.py                         # Exponential backoff retry decorator
│   │
│   ├── parquet_converter/
│   │   ├── handler.py                       # raw/ CSV/JSON → tables/ Parquet conversion
│   │   └── requirements.txt
│   │
│   ├── crawler_trigger/
│   │   ├── handler.py                       # S3 event → Glue Crawler start
│   │   └── requirements.txt
│   │
│   ├── query_api/
│   │   ├── handler.py                       # Lambda entrypoint (Mangum → FastAPI)
│   │   ├── app.py                           # FastAPI app: 7 endpoints, CORS, history
│   │   ├── requirements.txt                 # boto3, fastapi, mangum, pydantic
│   │   ├── static/
│   │   │   └── index.html                   # Legacy GUI (replaced by Next.js frontend)
│   │   └── services/
│   │       ├── __init__.py
│   │       ├── nlq_service.py               # Claude via Bedrock: English → SQL + validation
│   │       ├── schema_service.py            # Glue catalog reader + TTL cache + enrichment
│   │       └── athena_service.py            # Athena execution + exponential backoff polling
│   │
│   ├── stream_processor/
│   │   ├── handler.py                       # DynamoDB Streams → S3 JSON Lines (CDC)
│   │   └── requirements.txt
│   │
│   ├── initial_loader/
│   │   ├── handler.py                       # Full DynamoDB scan → S3 backfill
│   │   └── requirements.txt
│   │
│   └── compaction/
│       ├── handler.py                       # Hourly JSONL → Parquet merge job
│       └── requirements.txt
│
├── frontend/                                # Next.js frontend (static export)
│   ├── app/
│   │   ├── layout.tsx                       # Root layout (AuthProvider + ToastProvider)
│   │   ├── page.tsx                         # Main page (query orchestration)
│   │   └── globals.css                      # Tailwind + theme tokens (fe-style light theme)
│   ├── components/
│   │   ├── header.tsx                       # Title + user email + sign-out
│   │   ├── table-chips.tsx                  # Registered tables bar
│   │   ├── query-input.tsx                  # NLQ input + submit
│   │   ├── query-steps.tsx                  # 3-step progress display
│   │   ├── results-table.tsx                # Data table + JSON toggle
│   │   ├── history-panel.tsx                # Query history
│   │   └── toast.tsx                        # Toast notification system
│   ├── providers/
│   │   └── auth-provider.tsx                # Cognito auth gate (Amplify v6)
│   ├── lib/
│   │   ├── api.ts                           # API client (auto-injects Bearer token)
│   │   ├── types.ts                         # TypeScript interfaces
│   │   └── amplify-config.ts                # Amplify v6 Cognito configuration
│   ├── next.config.ts                       # output: "export" (static)
│   └── .env.local.example                   # Cognito + API env vars
│
└── infra/
    ├── bin/app.ts                           # CDK app entrypoint (account guard)
    ├── lib/mlc-data-lake-stack.ts           # Full stack: S3, Glue, Athena, Lambda, API GW, Cognito, CloudFront
    ├── cdk.json                             # CDK configuration
    ├── package.json                         # CDK dependencies
    └── tsconfig.json                        # TypeScript configuration
```

### Key Components

| Component | Language | Purpose |
|-----------|----------|---------|
| **CDK Stack** | TypeScript | Provisions all AWS infra from `tables.json` |
| **Parquet Converter** | Python | raw/ CSV/JSON → Parquet conversion with type inference |
| **Crawler Trigger** | Python | S3 event → extracts table name → starts Glue Crawler |
| **Query API** | Python (FastAPI) | NLQ endpoint: schema + Claude + Athena + results |
| **NLQ Service** | Python | Sends schema + question to Claude, validates SQL output |
| **Schema Service** | Python | Reads Glue catalog with TTL cache, enriches with `tables.json` metadata |
| **Athena Service** | Python | Starts query, polls with exponential backoff, fetches paginated results |
| **Stream Processor** | Python | DynamoDB Streams CDC → S3 as JSONL with event metadata |
| **Initial Loader** | Python | Full DynamoDB table scan → S3 backfill before enabling streams |
| **Compaction** | Python | Hourly merge of small JSONL files → Snappy Parquet for Athena |
| **Shared Utils** | Python | DynamoDB deserialization, JSONL encoding, retry decorator |
| **Frontend** | TypeScript (Next.js) | Cognito auth, NLQ interface, query history, results table |
| **Auth Provider** | TypeScript (Amplify v6) | Cognito login gate, token management, session state |

---

## API Reference

Base URL: `https://{api-id}.execute-api.eu-west-1.amazonaws.com/v1`

### `GET /`

Serves the web GUI.

### `GET /health`

Shallow health check — returns config info without hitting external services.

```json
{
  "status": "ok",
  "version": "2.0.0",
  "database": "mlc_data_lake",
  "workgroup": "mlc-data-lake"
}
```

### `GET /health/deep`

Deep health check — verifies Glue catalog connectivity.

```json
{
  "status": "ok",
  "checks": {
    "glue": { "status": "ok", "table_count": 3 }
  }
}
```

### `GET /tables`

Lists all tables in the Glue catalog with their schemas, enriched with `tables.json` metadata.

**Response:**
```json
{
  "database": "mlc_data_lake",
  "table_count": 3,
  "tables": [
    {
      "name": "margin_pricing",
      "columns": [
        { "name": "offer_sku", "type": "string", "comment": "SKU of the offer" },
        { "name": "marketplace", "type": "string", "comment": "Amazon marketplace" }
      ],
      "partitions": [],
      "location": "s3://mlc-data-lake-{account}/tables/margin-pricing/",
      "record_count": "9667",
      "last_updated": "2025-01-15T10:30:00",
      "source_type": "s3",
      "format": "csv"
    }
  ]
}
```

### `POST /query`

Converts a natural language question to SQL, executes it on Athena, and returns results.

**Request:**
```json
{
  "question": "What is the average target GP3 per marketplace?"
}
```

**Response:**
```json
{
  "question": "What is the average target GP3 per marketplace?",
  "sql": "SELECT marketplace, AVG(CAST(target_gp3 AS DOUBLE)) AS avg_target_gp3 FROM \"mlc_data_lake\".\"margin_pricing\" WHERE target_gp3 != '-' GROUP BY marketplace ORDER BY avg_target_gp3 DESC LIMIT 100",
  "columns": ["marketplace", "avg_target_gp3"],
  "rows": [
    { "marketplace": "AMAZON_UK", "avg_target_gp3": "0.2847" },
    { "marketplace": "AMAZON_GERMANY", "avg_target_gp3": "0.2134" }
  ],
  "row_count": 5,
  "execution_time_ms": 1250,
  "error": null
}
```

**Input validation:**
- Question must be 1-2000 characters
- Empty or excessively long questions are rejected with HTTP 422

**Error responses:**
- `400` — Unsafe SQL generated (DDL/DML detected)
- `404` — No tables registered yet
- `502` — Bedrock/Claude call failed

### `GET /history?limit=20`

Returns recent queries from this Lambda instance (in-memory, up to 50 entries).

```json
{
  "count": 2,
  "queries": [
    {
      "question": "Show top products",
      "sql": "SELECT ...",
      "row_count": 10,
      "error": null,
      "elapsed_ms": 2100,
      "timestamp": 1710000000.0
    }
  ]
}
```

### `POST /cache/invalidate`

Force-refresh the Glue schema cache. Useful after uploading new data.

```json
{ "status": "ok", "message": "Schema cache invalidated" }
```

---

## Web GUI

The frontend is a **Next.js** app deployed as a static export to S3 + CloudFront, styled to match the internal platform (ManropeVariable + Inter fonts, blue/mint/sea palette).

**Features:**
- Cognito authentication gate — login required for all data access
- Type questions in plain English
- 3-step progress visualization: SQL Generation → Athena Execution → Results
- Toggle between table view and raw JSON
- Timing displayed per step (includes Athena execution time)
- Registered tables shown as chips with column counts (blue for S3, orange for DynamoDB)
- Query history panel — click to re-run previous queries
- User email display + sign-out in header
- Cache refresh button — force-refresh schema after new uploads
- Toast notifications for actions
- Input validation (max 2000 chars)

---

## Configuration

### `tables.json`

Single source of truth for all data sources. Read by CDK at deploy time.

```json
[
  {
    "type": "s3",
    "name": "margin-pricing",
    "format": "csv",
    "columnDescriptions": {
      "offer_sku": "SKU of the offer",
      "marketplace": "Amazon marketplace (e.g. AMAZON_BELGIUM)",
      "target_price": "Algorithm target price",
      "target_gp3": "Target gross profit 3",
      "cogs": "Cost of goods sold"
    }
  }
]
```

| Field | Required | Description |
|-------|----------|-------------|
| `type` | Yes | `s3` or `dynamodb` |
| `name` | Yes | Identifier — used as S3 folder name, Glue table name, crawler name |
| `format` | S3 only | `csv`, `json`, or `parquet` |
| `tableName` | DynamoDB only | DynamoDB table name |
| `tableArn` | DynamoDB only | DynamoDB table ARN |
| `streamArn` | DynamoDB only | DynamoDB stream ARN |
| `primaryKey` | DynamoDB only | Partition key attribute name |
| `sortKey` | DynamoDB only | Sort key attribute name (optional) |
| `columnDescriptions` | No | Human-readable hints passed to Claude for better SQL generation |

**DynamoDB source example:**
```json
{
  "type": "dynamodb",
  "name": "offers",
  "tableName": "OffersTable",
  "tableArn": "arn:aws:dynamodb:eu-west-1:123456789012:table/OffersTable",
  "streamArn": "arn:aws:dynamodb:eu-west-1:123456789012:table/OffersTable/stream/2024-01-01T00:00:00.000",
  "primaryKey": "offer_id",
  "sortKey": "marketplace",
  "columnDescriptions": {
    "offer_id": "Unique offer identifier",
    "price": "Current offer price",
    "_event_type": "CDC event type: INSERT, MODIFY, or REMOVE"
  }
}
```

**How `columnDescriptions` helps:** When Claude generates SQL, it receives the full schema enriched with these descriptions. For example, knowing that `target_gp3` means "Target gross profit 3 percentage" helps Claude write correct aggregations and filters instead of guessing from the column name alone.

### S3 Layout

```
s3://mlc-data-lake-{account}/
├── raw/                         ← Upload CSV/JSON here (auto-converts to Parquet)
│   ├── order-reports/
│   │   └── data.csv             → converted to tables/order-reports/data.parquet
│   └── margin-pricing/
│       └── pricing.csv          → converted to tables/margin-pricing/pricing.parquet
├── tables/                      ← Queryable by Athena
│   ├── order-reports/
│   │   └── data.parquet         ← S3 source (Parquet)
│   ├── margin-pricing/
│   │   └── pricing.parquet      ← S3 source (Parquet)
│   └── offers/                  ← DynamoDB CDC source
│       ├── 2026/03/08/14/       ← JSONL from Stream Processor (hourly partitions)
│       │   └── batch-001.jsonl
│       └── compacted/           ← Merged Parquet from Compaction Lambda
│           └── 20260308T140000-5000-records.parquet
└── athena-results/              ← Query output (auto-expires after 7 days)
```

**Two upload paths:**

| Path | What happens |
|------|-------------|
| `raw/{name}/file.csv` | Parquet Converter Lambda converts to Parquet → writes to `tables/{name}/` → Crawler triggers |
| `tables/{name}/file.parquet` | Crawler triggers directly (skip conversion) |

Raw files auto-expire after 30 days. Where `{name}` matches the `name` field in `tables.json`.

### Environment Variables (Lambda)

| Variable | Lambda | Description |
|----------|--------|-------------|
| `CRAWLER_MAP` | Crawler Trigger | JSON map: `{ "table-name": "crawler-name" }` |
| `GLUE_DATABASE` | Query API | Glue database name (`mlc_data_lake`) |
| `ATHENA_WORKGROUP` | Query API | Athena workgroup name |
| `ATHENA_OUTPUT_LOCATION` | Query API | S3 path for Athena query results |
| `SOURCE_METADATA` | Query API | JSON array from `tables.json` (for schema enrichment) |
| `BEDROCK_MODEL_ID` | Query API | Claude model ID (default: `anthropic.claude-3-haiku-20240307-v1:0`) |
| `SCHEMA_CACHE_TTL` | Query API | Schema cache duration in seconds (default: `300`) |
| `CORS_ORIGINS` | Query API | Comma-separated allowed origins (default: `*`) |
| `DATA_LAKE_BUCKET` | Stream Processor, Initial Loader, Compaction | Target S3 bucket name |
| `TABLE_PREFIX` | Stream Processor | S3 key prefix for JSONL output (e.g. `tables/offers/`) |
| `TABLE_NAME` | Initial Loader | DynamoDB table to scan |
| `PRIMARY_KEY` | Initial Loader | Partition key attribute |
| `SORT_KEY` | Initial Loader | Sort key attribute (optional) |
| `BATCH_SIZE` | Initial Loader | Scan page size (default: `100`) |
| `SOURCE_METADATA` | Compaction | JSON array of source configs from `tables.json` |

---

## Development

### Prerequisites

- Python 3.9+
- Node.js 18+ (for CDK)
- AWS CLI configured

### Setup

```bash
# Install dev dependencies
make install

# Or manually:
pip install -r requirements-dev.txt
cd infra && npm install
```

### Running Tests

```bash
# Run all 66 tests
make test

# With coverage
make test-cov

# Run specific test file
python3 -m pytest tests/test_sql_validation.py -v
```

### Available Make Targets

| Target | Description |
|--------|-------------|
| `make test` | Run all tests |
| `make test-cov` | Run tests with coverage report |
| `make lint` | Compile-check all Python files |
| `make synth` | Synthesize CDK stack (no deploy) |
| `make deploy` | Deploy CDK stack |
| `make diff` | Show CDK diff |
| `make clean` | Clean build artifacts |
| `make validate-config` | Validate `tables.json` schema |

### Test Coverage

66 tests across 8 test files:

| Test File | Tests | Covers |
|-----------|-------|--------|
| `test_sql_validation.py` | 20 | SQL validation: valid queries, DDL/DML rejection, comment/string bypass, multi-statement blocking |
| `test_api.py` | 9 | All FastAPI endpoints: health, tables, query, history, cache invalidation, error codes |
| `test_dynamodb_utils.py` | 7 | Decimal encoding, JSONL serialization, edge cases |
| `test_parquet_converter.py` | 9 | Extension swapping, numeric type inference, tolerance thresholds, edge cases |
| `test_crawler_trigger.py` | 6 | Crawler triggering, deduplication, unknown tables, already-running handling |
| `test_schema_service.py` | 4 | Glue metadata matching, schema description formatting, empty catalog |
| `test_parquet_converter.py` | 9 | Extension swapping, numeric type inference, tolerance thresholds |
| `test_compaction.py` | 6 | JSONL listing, batch deletion, empty prefix handling |
| `test_sql_validation.py (strip)` | 5 | Comment stripping, string literal removal, escaped quotes |

---

## Deployment

### Deploy (First Time — Two-Pass)

The frontend needs Cognito IDs from CDK outputs, but CDK also deploys the frontend. First deploy creates infra, second includes the built frontend.

```bash
cd infra && npm install

# Pass 1: Deploy infra (Cognito, API Gateway, Lambdas)
AWS_PROFILE=dev-varun npx cdk deploy

# Extract Cognito outputs
export NEXT_PUBLIC_API_URL=$(aws cloudformation describe-stacks \
  --stack-name MlcDataLakeStack \
  --query "Stacks[0].Outputs[?OutputKey=='ApiEndpoint'].OutputValue" --output text)
export NEXT_PUBLIC_COGNITO_USER_POOL_ID=$(aws cloudformation describe-stacks \
  --stack-name MlcDataLakeStack \
  --query "Stacks[0].Outputs[?OutputKey=='UserPoolId'].OutputValue" --output text)
export NEXT_PUBLIC_COGNITO_CLIENT_ID=$(aws cloudformation describe-stacks \
  --stack-name MlcDataLakeStack \
  --query "Stacks[0].Outputs[?OutputKey=='UserPoolClientId'].OutputValue" --output text)
export NEXT_PUBLIC_COGNITO_DOMAIN=$(aws cloudformation describe-stacks \
  --stack-name MlcDataLakeStack \
  --query "Stacks[0].Outputs[?OutputKey=='CognitoDomain'].OutputValue" --output text)
export NEXT_PUBLIC_APP_URL=$(aws cloudformation describe-stacks \
  --stack-name MlcDataLakeStack \
  --query "Stacks[0].Outputs[?OutputKey=='FrontendUrl'].OutputValue" --output text)

# Build frontend with Cognito config baked in
cd ../frontend && npm run build

# Pass 2: Deploy frontend to S3 + invalidate CloudFront
cd ../infra && AWS_PROFILE=dev-varun npx cdk deploy
```

Subsequent deploys only need pass 2 (unless Cognito config changes).

### Outputs

After deployment, CDK outputs:

| Output | Example |
|--------|---------|
| `ApiEndpoint` | `https://abc123.execute-api.eu-west-1.amazonaws.com/v1/` |
| `DataLakeBucketName` | `mlc-data-lake-911078380829` |
| `FrontendUrl` | `https://d1234abcdef.cloudfront.net` |
| `UserPoolId` | `eu-west-1_aBcDeFgH` |
| `UserPoolClientId` | `1a2b3c4d5e6f7g8h9i` |
| `CognitoDomain` | `mlc-data-lake-911078380829.auth.eu-west-1.amazoncognito.com` |
| `UploadCsvCommand` | `aws s3 cp my-file.csv s3://mlc-data-lake-911078380829/raw/{table-name}/` |
| `UploadParquetCommand` | `aws s3 cp my-file.parquet s3://mlc-data-lake-911078380829/tables/{table-name}/` |

---

## Adding a New Data Source

**3 steps, ~2 minutes:**

1. **Add entry to `tables.json`:**
   ```json
   {
     "type": "s3",
     "name": "sales-reports",
     "format": "csv",
     "columnDescriptions": {
       "asin": "Amazon product ID",
       "units_sold": "Number of units sold"
     }
   }
   ```

2. **Redeploy** (creates the Glue Crawler):
   ```bash
   AWS_PROFILE=my-profile npx cdk deploy
   ```

3. **Upload data** (CSV auto-converts to Parquet):
   ```bash
   # Upload CSV → auto-converts to Parquet → triggers crawler
   aws s3 cp sales-data.csv s3://mlc-data-lake-{account}/raw/sales-reports/

   # Or upload Parquet directly → triggers crawler immediately
   aws s3 cp sales-data.parquet s3://mlc-data-lake-{account}/tables/sales-reports/
   ```

The Parquet converter runs automatically (~30s), then the crawler picks up the Parquet files (~1-2 min), discovers the schema, and the table becomes queryable in English.

---

## Parquet Conversion

CSV files uploaded to `raw/` are automatically converted to Parquet by a dedicated Lambda. This provides major performance and cost benefits for Athena queries.

### Why Parquet?

| | CSV | Parquet |
|--|-----|---------|
| **Storage** | Row-oriented, uncompressed | Columnar, Snappy compressed (5-10x smaller) |
| **Query `SELECT price`** | Reads all columns | Reads only the `price` column |
| **Types** | Everything is a string | Native int/float/string (no `CAST()` needed) |
| **Cost** | Full table scan | Column pruning reduces scanned bytes by 90-99% |

### How It Works

```
raw/{name}/file.csv
  → S3 event triggers Parquet Converter Lambda (1024 MB, 5 min timeout)
    → Reads CSV with awswrangler (AWS SDK for pandas layer)
    → Infers numeric types (converts "9.99" strings to float64)
    → Writes Snappy-compressed Parquet to tables/{name}/file.parquet
      → S3 event triggers Crawler → Glue discovers Parquet schema
```

**Type inference:** The converter attempts to cast string columns to numeric types. If 95%+ of non-null values parse as numbers, the column is stored as `float64` in Parquet. This means Athena can aggregate without `CAST()` and Parquet stores numbers efficiently.

**Already-Parquet files** uploaded to `raw/` are copied directly to `tables/` without conversion.

---

## Authentication

All API endpoints (except health checks) are protected by **AWS Cognito**. Only internal employees with provisioned accounts can access the data lake.

### Architecture

```
User opens CloudFront URL
  → Next.js checks auth state (Amplify v6)
    → Not authenticated? → Redirect to Cognito Hosted UI
    → Authenticated? → Render app, attach JWT to all API calls
      → API Gateway validates JWT via Cognito Authorizer
        → Valid? → Forward to Lambda
        → Invalid/expired? → 401 Unauthorized
```

### What's Protected

| Endpoint | Auth Required |
|----------|:------------:|
| `GET /` | No |
| `GET /health` | No |
| `GET /health/deep` | No |
| `GET /tables` | Yes |
| `POST /query` | Yes |
| `GET /history` | Yes |
| `POST /cache/invalidate` | Yes |

### Cognito User Pool

- **Self-signup disabled** — users are admin-provisioned only
- **Email sign-in** with strict password policy (12+ chars, uppercase, digits, symbols)
- **Hosted UI** for login/password change flows
- **OAuth2 Authorization Code** grant with PKCE
- Tokens: 1h access/ID, 30d refresh

### Creating Users

Since self-signup is disabled, create users via AWS CLI:

```bash
aws cognito-idp admin-create-user \
  --user-pool-id <UserPoolId> \
  --username employee@company.com \
  --user-attributes Name=email,Value=employee@company.com Name=email_verified,Value=true \
  --temporary-password "TempP@ssw0rd123"
```

On first login, Cognito Hosted UI automatically prompts the user to set a new permanent password.

### Frontend Auth Flow

The Next.js frontend uses **AWS Amplify v6** for Cognito integration:

1. `AuthProvider` wraps the app — checks auth state on mount
2. Unauthenticated users see a login screen → click redirects to Cognito Hosted UI
3. After login, Cognito redirects back with an authorization code
4. Amplify exchanges the code for tokens (ID + access + refresh)
5. `fetchAuthSession()` in the API client retrieves the current token (auto-refreshes if expired)
6. Every API call includes `Authorization: Bearer <idToken>`

### Environment Variables (Auth)

| Variable | Description |
|----------|-------------|
| `NEXT_PUBLIC_COGNITO_USER_POOL_ID` | Cognito User Pool ID (e.g. `eu-west-1_aBcDeFgH`) |
| `NEXT_PUBLIC_COGNITO_CLIENT_ID` | User Pool Client ID |
| `NEXT_PUBLIC_COGNITO_DOMAIN` | Hosted UI domain (e.g. `mlc-data-lake-{account}.auth.eu-west-1.amazoncognito.com`) |
| `NEXT_PUBLIC_APP_URL` | Frontend URL for OAuth callbacks |

### Corporate SSO (Future)

To integrate with corporate identity (Okta, Azure AD, Google Workspace):

1. Add a SAML or OIDC Identity Provider to the Cognito User Pool
2. Update the User Pool Client to include the new provider
3. Users see a "Sign in with SSO" button on the Hosted UI — no frontend code changes needed

---

## Security

### SQL Safety

Multi-layer validation prevents SQL injection and data modification:

1. **Comment/string stripping** — removes `-- ...`, `/* ... */`, and `'...'` literals before keyword inspection (prevents bypass via `SELECT /* DROP TABLE */ FROM ...`)
2. **Keyword blocking** — rejects `INSERT`, `UPDATE`, `DELETE`, `DROP`, `CREATE`, `ALTER`, `TRUNCATE`, `MERGE`, `GRANT`, `REVOKE`, `EXEC`, `EXECUTE`, `CALL` as whole-word matches
3. **Multi-statement blocking** — rejects queries with `;` separating statements
4. **Prefix enforcement** — only `SELECT` and `WITH` (CTE) are allowed as starting keywords
5. **Athena workgroup cutoff** — 10 GB scan limit prevents runaway costs

### Infrastructure

- **Cognito**: JWT-based authentication on all data endpoints, no self-signup, admin-provisioned users only
- **S3**: Block all public access, enforce SSL, SSE-S3 encryption
- **CloudFront**: OAC (Origin Access Control) — frontend bucket is never public
- **IAM**: Least-privilege per Lambda (scoped to specific crawlers, workgroup, database)
- **API Gateway**: Cognito Authorizer on protected endpoints, rate limiting (50 req/s, burst 100)
- **Lambda**: Scoped Bedrock access (Anthropic models only)
- **Input validation**: Pydantic models with length constraints
- **CORS**: Explicit `Authorization` header in allowed headers, configurable origins

---

## DynamoDB Streams (CDC)

Real-time Change Data Capture (CDC) from DynamoDB tables into the data lake. Every INSERT, MODIFY, and REMOVE event is captured as an append-only event log.

### How It Works

```
DynamoDB Table (Streams enabled)
  → Stream Processor Lambda (batch: 100, window: 30s)
    → Writes JSONL to s3://bucket/tables/{name}/YYYY/MM/DD/HH/batch-{id}.jsonl
      → Each record includes: all item attributes + _event_type + _event_timestamp + _sequence_number
```

### Event Metadata

Every CDC record includes three metadata columns:

| Column | Description |
|--------|-------------|
| `_event_type` | `INSERT`, `MODIFY`, or `REMOVE` |
| `_event_timestamp` | ISO 8601 timestamp when the change occurred |
| `_sequence_number` | DynamoDB stream sequence number for ordering |

### Querying Current State

Since data is append-only (every change creates a new record), use `ROW_NUMBER()` to get the latest state:

```sql
-- Get current price for each offer
WITH ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (
      PARTITION BY offer_id, marketplace
      ORDER BY _event_timestamp DESC
    ) AS rn
  FROM "mlc_data_lake"."offers"
  WHERE _event_type != 'REMOVE'
)
SELECT offer_id, marketplace, price
FROM ranked
WHERE rn = 1
```

### Price History Over Time

The append-only log makes time-series analysis natural:

```sql
-- Track price changes for a specific offer
SELECT offer_id, marketplace, price, _event_timestamp, _event_type
FROM "mlc_data_lake"."offers"
WHERE offer_id = 'SKU-123'
ORDER BY _event_timestamp DESC
```

### Initial Backfill

Before enabling streams, run the Initial Loader to backfill existing data:

```bash
# Invoke via AWS CLI (or Lambda console)
aws lambda invoke --function-name mlc-data-lake-initial-loader \
  --payload '{"batch_size": 500}' output.json
```

This performs a full DynamoDB Scan and writes all items as `INSERT` events to S3.

### Adding a DynamoDB Source

1. Enable DynamoDB Streams on your table (NEW_AND_OLD_IMAGES)
2. Add entry to `tables.json`:
   ```json
   {
     "type": "dynamodb",
     "name": "offers",
     "tableName": "OffersTable",
     "tableArn": "arn:aws:dynamodb:eu-west-1:123456789012:table/OffersTable",
     "streamArn": "arn:aws:dynamodb:eu-west-1:123456789012:table/OffersTable/stream/...",
     "primaryKey": "offer_id",
     "sortKey": "marketplace"
   }
   ```
3. Redeploy: `npx cdk deploy`
4. Run initial backfill (one-time)
5. Stream processor starts capturing changes automatically

---

## Compaction

The compaction Lambda merges many small JSONL files (from DynamoDB Streams) into fewer large Parquet files. This solves the "small files problem" that degrades Athena query performance.

### Why Compaction?

DynamoDB Streams produce one JSONL file per batch (~every 30 seconds). After a day, that's ~2,880 tiny files. Athena performs poorly with many small files because each file requires a separate S3 GET request.

| | Before Compaction | After Compaction |
|--|-------------------|------------------|
| **Files per day** | ~2,880 JSONL (one per batch) | 24 Parquet (one per hour) |
| **Format** | JSON Lines (text) | Snappy Parquet (columnar, compressed) |
| **Athena scan** | Reads every tiny file | Reads fewer, larger files with column pruning |

### Schedule

Runs hourly via EventBridge. For each configured DynamoDB source:

1. Lists all `.jsonl` files under `tables/{name}/`
2. Reads them into a single DataFrame
3. Writes as Snappy-compressed Parquet to `tables/{name}/compacted/`
4. Deletes the original JSONL files

### Manual / Dry Run

```bash
# Dry run — logs what would happen without writing/deleting
aws lambda invoke --function-name mlc-data-lake-compaction \
  --payload '{"dry_run": true}' output.json

# Compact specific prefixes only
aws lambda invoke --function-name mlc-data-lake-compaction \
  --payload '{"prefixes": ["offers"]}' output.json
```

---

## Changelog

### v2.3.0

**Authentication**
- Cognito User Pool with Hosted UI for internal employee login
- API Gateway Cognito Authorizer on all data endpoints (`/tables`, `/query`, `/history`, `/cache/invalidate`)
- Health endpoints remain unauthenticated for monitoring
- Self-signup disabled — admin-provisioned users only
- OAuth2 Authorization Code grant with PKCE
- Token management: 1h access/ID tokens, 30d refresh tokens

**Next.js Frontend**
- Migrated from single-file HTML to Next.js 16 (TypeScript, Tailwind, App Router)
- Static export to S3 + CloudFront with OAC (no public bucket)
- Theme ported from internal platform: ManropeVariable + Inter fonts, blue/mint/sea color palette
- AWS Amplify v6 for Cognito integration (login gate, token injection, session management)
- Auth provider with login screen, loading state, automatic token refresh
- User email display + sign-out button in header
- All API calls automatically include Bearer token

**Infrastructure**
- S3 + CloudFront for frontend hosting (separate from data lake bucket)
- CDK account guard — refuses to deploy to unauthorized accounts
- CDK outputs: `FrontendUrl`, `UserPoolId`, `UserPoolClientId`, `CognitoDomain`
- Two-pass deployment flow documented for Cognito + frontend bootstrapping

### v2.2.0

**DynamoDB CDC Pipeline**
- Stream Processor Lambda: captures DynamoDB Streams events as append-only JSONL in S3, partitioned by date/hour
- Initial Loader Lambda: full table scan for one-time backfill before enabling streams
- Each record enriched with `_event_type`, `_event_timestamp`, `_sequence_number` metadata
- CDK wires DynamoDB event source (batch 100, 30s window, bisect on error, report failures)

**Compaction**
- New Compaction Lambda: merges small JSONL files into Snappy-compressed Parquet hourly
- EventBridge scheduled rule triggers compaction for all DynamoDB sources
- Supports `dry_run` mode and per-prefix targeting
- Batched S3 deletes (1000 objects per batch)
- 2048 MB memory, 10 min timeout with awswrangler layer

**Infrastructure**
- `tables.json` now supports `dynamodb` source type with `tableName`, `tableArn`, `streamArn`, `primaryKey`, `sortKey`
- DynamoDB infrastructure conditionally created only when dynamodb sources exist
- S3 lifecycle: raw/ 30d expiry, athena-results/ 7d expiry

**Tests**
- 6 new compaction tests (JSONL listing, batch deletion, empty handling)
- Fixed test isolation: compaction and parquet_converter both have handler.py — use importlib for unique module names
- 66 total tests across 8 test files

### v2.1.0

**Parquet Pipeline**
- New `parquet_converter` Lambda: auto-converts CSV/JSON uploads in `raw/` to Snappy-compressed Parquet in `tables/`
- Smart type inference: converts numeric string columns to `float64` (95% threshold)
- AWS SDK for pandas (awswrangler) Lambda layer for efficient S3 I/O
- Already-Parquet files pass through directly
- Raw file lifecycle: auto-expires after 30 days
- 9 new tests for type inference and conversion utilities

### v2.0.0

**New Features**
- `GET /history` — query history endpoint (in-memory, last 50 queries per Lambda instance)
- `GET /health/deep` — deep health check verifying Glue catalog connectivity
- `POST /cache/invalidate` — force-refresh schema cache on demand
- Schema caching with configurable TTL (default 5 min) to reduce Glue API calls
- Web GUI: query history panel, cache refresh button, column counts on table chips, Athena execution time display, toast notifications
- CORS middleware with configurable origins

**Security Hardening**
- Multi-layer SQL validation: strips comments (`/* */`, `--`) and string literals before keyword inspection
- Additional blocked keywords: `GRANT`, `REVOKE`, `EXEC`, `EXECUTE`, `CALL`
- Multi-statement blocking (semicolons between statements)
- Input length validation (max 2000 characters via Pydantic)
- S3 bucket: block all public access + enforce SSL
- API Gateway: rate limiting (50 req/s, burst 100)

**Robustness**
- Exponential backoff polling for Athena (0.5s → 5s cap)
- Global exception handler with structured error logging
- Proper HTTP error codes: 400, 404, 422, 502
- Shared retry decorator for AWS API throttling

**Code Quality**
- 51 unit tests across SQL validation, API endpoints, schema service, DynamoDB utils, crawler trigger
- Shared utilities module (`lambdas/shared/`) — eliminated duplicate code across Lambdas
- Custom `SQLValidationError` exception type
- Makefile for development workflow
- `pytest.ini` + `requirements-dev.txt`

**Infrastructure**
- CloudWatch alarms: error rate (>10 errors/5 min), p99 latency (>30s)
- Lambda log retention: 2 weeks
- Athena results auto-expire after 7 days
- Resource tagging (`Project`, `ManagedBy`)
- Constants extracted from CDK stack (no scattered hardcoded strings)
