# MLC Data Lake

A serverless data lake that lets you query your data in plain English. Drop a CSV into S3 or point it at a DynamoDB table, and start asking questions — Claude translates them to SQL, Athena runs them, and you get results back.

All data sources are defined in `tables.json`. Add an entry, redeploy, upload your data, and it's queryable.

## Architecture

```mermaid
flowchart LR
    subgraph Sources["Data Sources"]
        S3F["CSV / JSON files"]
        DDB["DynamoDB Tables"]
    end

    subgraph Ingestion["Ingestion"]
        S3Event["S3 Event"]
        CT["Crawler Trigger"]
        GC["Glue Crawler"]
        SP["Stream Processor"]
        DLQ["SQS DLQ"]
        CMP["Compaction (hourly)"]
    end

    subgraph Catalog["Schema"]
        GLU["Glue Data Catalog"]
        CFG["tables.json"]
    end

    subgraph Query["Query"]
        GUI["Web GUI"]
        API["FastAPI Lambda"]
        LLM["Claude (Bedrock)"]
        ATH["Athena"]
    end

    User((User)) -->|"plain English"| GUI
    GUI --> API
    S3F -->|upload| S3Event -->|trigger| CT --> GC --> GLU
    DDB -->|"streams"| SP -->|"JSONL"| S3F
    SP -->|"poison records"| DLQ
    CMP -->|"JSONL → Parquet"| S3F
    API -->|schema + question| LLM
    LLM -->|SQL| API
    API -->|execute| ATH
    ATH -->|read schema| GLU
    ATH -->|scan data| S3F
    CFG -->|enrich| API
    ATH -->|results| API -->|JSON| GUI -->|table| User
```

## How It Works

1. **Upload** — drop a CSV/JSON into `s3://bucket/raw/{table-name}/` (auto-converts to Parquet) or Parquet directly into `tables/`
2. **Discover** — S3 event triggers a Glue Crawler that registers the schema automatically
3. **Query** — user types English, Claude generates SQL using the Glue schema + column descriptions from `tables.json`, Athena executes it
4. **DynamoDB CDC** — stream processor captures INSERT/MODIFY/REMOVE events as JSONL, compaction merges them hourly into Parquet. Poison records are isolated via bisect-on-error and sent to an SQS dead-letter queue

## Project Structure

```
tables.json                  # Data source definitions (single source of truth)
lambdas/
  query_api/                 # FastAPI: English → SQL → Athena → results
  crawler_trigger/           # S3 event → start Glue Crawler
  parquet_converter/         # raw/ CSV/JSON → Parquet
  stream_processor/          # DynamoDB Streams → S3 JSONL
  initial_loader/            # One-time DynamoDB full scan backfill
  compaction/                # Hourly JSONL → Parquet merge
  shared/                    # DynamoDB utils, retry decorator
frontend/                    # Next.js (static export to S3 + CloudFront)
infra/                       # CDK stack (single stack, all resources)
tests/                       # Unit tests
```

## Configuration

### tables.json

S3 source:
```json
{
  "type": "s3",
  "name": "margin-pricing",
  "format": "csv",
  "columnDescriptions": {
    "offer_sku": "SKU of the offer",
    "marketplace": "Amazon marketplace"
  }
}
```

DynamoDB source:
```json
{
  "type": "dynamodb",
  "name": "offers",
  "tableName": "OffersTable",
  "tableArn": "arn:aws:dynamodb:eu-west-1:123456789012:table/OffersTable",
  "streamArn": "arn:aws:dynamodb:eu-west-1:123456789012:table/OffersTable/stream/...",
  "primaryKey": "offer_id",
  "sortKey": "marketplace",
  "columnDescriptions": {
    "offer_id": "Unique offer identifier",
    "price": "Current offer price"
  }
}
```

`columnDescriptions` are passed to Claude so it understands what each column means.

### S3 Layout

```
s3://mlc-data-lake-{account}/
  raw/                  # Upload here (auto-converts to Parquet, expires after 30d)
  tables/               # Queryable by Athena
    {name}/             # S3 sources: Parquet files
    {name}/YYYY/MM/DD/  # DynamoDB CDC: hourly JSONL + compacted Parquet
  athena-results/       # Query output (expires after 7d)
```

## Development

```bash
pip install -r requirements-dev.txt
cd infra && npm install

make test          # run all tests
make test-cov      # with coverage
make synth         # CDK synth (no deploy)
make deploy        # CDK deploy
make diff          # CDK diff
```

## Deployment

First deploy is two passes — CDK creates Cognito, then the frontend needs those IDs baked in:

```bash
# Pass 1: deploy infra
cd infra && AWS_PROFILE=dev-varun npx cdk deploy

# Extract Cognito outputs into env vars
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

# Build frontend, then redeploy
cd ../frontend && npm run build
cd ../infra && AWS_PROFILE=dev-varun npx cdk deploy
```

After the first time, only the second `cdk deploy` is needed.

## Adding a Data Source

1. Add an entry to `tables.json`
2. `npx cdk deploy`
3. Upload data:
   ```bash
   # CSV (auto-converts to Parquet)
   aws s3 cp data.csv s3://mlc-data-lake-{account}/raw/{name}/

   # Or Parquet directly
   aws s3 cp data.parquet s3://mlc-data-lake-{account}/tables/{name}/
   ```

Queryable in ~2 minutes.

## Authentication

All data endpoints are behind Cognito (JWT). Health checks are public. Self-signup is disabled — users are admin-provisioned:

```bash
aws cognito-idp admin-create-user \
  --user-pool-id <UserPoolId> \
  --username employee@company.com \
  --user-attributes Name=email,Value=employee@company.com Name=email_verified,Value=true \
  --temporary-password "TempP@ssw0rd123"
```

The frontend uses Amplify v6 to handle login, token refresh, and session management.

## Security

- **SQL validation** — strips comments/strings, blocks DDL/DML keywords, rejects multi-statement queries, enforces SELECT/WITH prefix
- **Athena** — 10 GB scan cutoff per query
- **S3** — block public access, enforce SSL, SSE-S3
- **CloudFront** — OAC (bucket is never public)
- **API Gateway** — rate limited (50 req/s, burst 100)
- **IAM** — least-privilege per Lambda
