"""
FastAPI application for the Data Lake Query API.

Endpoints:
- GET  /          - Web GUI
- GET  /health    - Health check (shallow + deep)
- GET  /tables    - List registered tables and their schemas
- POST /query     - Natural language query -> SQL -> results
- GET  /history   - Recent query history
- POST /cache/invalidate - Force-refresh schema cache
"""

from __future__ import annotations

import os
import time
import logging
from pathlib import Path
from collections import deque
from typing import Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from services.schema_service import get_database_tables, get_schema_description, invalidate_cache
from services.nlq_service import text_to_sql, SQLValidationError, MAX_QUESTION_LENGTH
from services.athena_service import execute_query, start_query, get_query_status
from services.analysis_service import analyze_results
from services.visualization_service import recommend_visualization
from services.refinement_service import suggest_refinements
from services.summary_service import summarize_large_result
from services.auth_service import validate_token

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="MLC Data Lake", version="2.0.0", description="Natural Language Query API for your data lake")

# CORS - allow all origins for the embedded GUI; tighten for production
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

STATIC_DIR = Path(__file__).parent / "static"

DATABASE = os.environ.get("GLUE_DATABASE", "mlc_data_lake")
WORKGROUP = os.environ.get("ATHENA_WORKGROUP", "mlc-data-lake")
OUTPUT_LOCATION = os.environ.get("ATHENA_OUTPUT_LOCATION", "s3://mlc-data-lake/athena-results/")

# In-memory query history (last 50 queries, per Lambda instance)
MAX_HISTORY = 50
_query_history: deque[dict] = deque(maxlen=MAX_HISTORY)


# --- Models ---

class QueryRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=MAX_QUESTION_LENGTH)
    table: Optional[str] = None


class AnalyzeRequest(BaseModel):
    question: str = Field(..., min_length=1)
    sql: str = Field(..., min_length=1)
    columns: list[str] = []
    rows: list[dict] = []
    row_count: int = 0


class VisualizeRequest(BaseModel):
    question: str = Field(..., min_length=1)
    sql: str = Field(..., min_length=1)
    columns: list[str] = []
    rows: list[dict] = []
    row_count: int = 0


class RefineRequest(BaseModel):
    question: str = Field(..., min_length=1)
    sql: Optional[str] = None
    error: Optional[str] = None


class SummarizeRequest(BaseModel):
    question: str = Field(..., min_length=1)
    sql: str = Field(..., min_length=1)
    columns: list[str] = []
    rows: list[dict] = []
    row_count: int = 0
    total_rows: int = 0


class QueryResponse(BaseModel):
    question: str
    sql: str
    columns: list = []
    rows: list = []
    row_count: int = 0
    truncated: bool = False
    download_url: Optional[str] = None
    execution_time_ms: Optional[int] = None
    error: Optional[str] = None


class HealthResponse(BaseModel):
    status: str
    version: str
    database: str
    workgroup: str


# --- Error handler ---

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.error(f"Unhandled error on {request.method} {request.url.path}: {exc}", exc_info=True)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error. Check logs for details."},
    )


# --- Endpoints ---

@app.get("/")
def root():
    """Serve the GUI."""
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/health", response_model=HealthResponse)
def health():
    """Shallow health check - returns config info without hitting external services."""
    return HealthResponse(
        status="ok",
        version=app.version,
        database=DATABASE,
        workgroup=WORKGROUP,
    )


@app.get("/health/deep")
def health_deep():
    """Deep health check - verifies Glue catalog connectivity."""
    checks = {}
    try:
        tables = get_database_tables(DATABASE, bypass_cache=True)
        checks["glue"] = {"status": "ok", "table_count": len(tables)}
    except Exception as e:
        checks["glue"] = {"status": "error", "error": str(e)}

    all_ok = all(c["status"] == "ok" for c in checks.values())
    return {"status": "ok" if all_ok else "degraded", "checks": checks}


@app.get("/tables")
def list_tables():
    """List all tables in the data lake with their schemas."""
    tables = get_database_tables(DATABASE)
    return {"database": DATABASE, "table_count": len(tables), "tables": tables}


@app.post("/query", response_model=QueryResponse)
def query(request: QueryRequest):
    """Convert natural language to SQL, execute, and return results."""
    start_time = time.time()

    schema = get_schema_description(DATABASE)

    if not schema or "No tables found" in schema:
        raise HTTPException(status_code=404, detail="No tables registered in the data lake yet.")

    try:
        sql = text_to_sql(request.question, schema, DATABASE)
    except SQLValidationError as e:
        raise HTTPException(status_code=400, detail=f"Unsafe SQL generated: {e}")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=f"Invalid query: {e}")
    except Exception as e:
        logger.error(f"NLQ generation failed: {e}", exc_info=True)
        raise HTTPException(status_code=502, detail="Failed to generate SQL. Please try rephrasing your question.")

    result = execute_query(sql, DATABASE, WORKGROUP, OUTPUT_LOCATION)
    elapsed_ms = int((time.time() - start_time) * 1000)

    response = QueryResponse(
        question=request.question,
        sql=result.get("sql", sql),
        columns=result.get("columns", []),
        rows=result.get("rows", []),
        row_count=result.get("row_count", 0),
        truncated=result.get("truncated", False),
        download_url=result.get("download_url"),
        execution_time_ms=result.get("execution_time_ms", elapsed_ms),
        error=result.get("error"),
    )

    # Record in history
    _query_history.appendleft({
        "question": request.question,
        "sql": sql,
        "row_count": response.row_count,
        "error": response.error,
        "elapsed_ms": elapsed_ms,
        "timestamp": time.time(),
    })

    if response.error:
        return response

    return response


@app.post("/analyze")
def analyze(request: AnalyzeRequest):
    """Analyze query results and return business insights."""
    if not request.rows:
        raise HTTPException(status_code=400, detail="No data to analyze")

    try:
        insights = analyze_results(
            question=request.question,
            sql=request.sql,
            columns=request.columns,
            rows=request.rows,
            row_count=request.row_count,
        )
        return {"insights": insights}
    except Exception as e:
        logger.error(f"Analysis failed: {e}", exc_info=True)
        raise HTTPException(status_code=502, detail="Failed to generate insights. Please try again.")


@app.post("/visualize")
def visualize(request: VisualizeRequest):
    """Recommend a chart type and configuration for query results."""
    if not request.rows:
        return {"chart_type": "none", "reason": "No data to visualize"}

    try:
        config = recommend_visualization(
            question=request.question,
            sql=request.sql,
            columns=request.columns,
            rows=request.rows,
            row_count=request.row_count,
        )
        return config
    except Exception as e:
        logger.error(f"Visualization recommendation failed: {e}", exc_info=True)
        return {"chart_type": "none", "reason": "Failed to generate visualization recommendation"}


@app.post("/refine")
def refine(request: RefineRequest):
    """Suggest alternative queries when the original fails or returns empty."""
    schema = get_schema_description(DATABASE)
    try:
        result = suggest_refinements(
            question=request.question,
            sql=request.sql,
            error=request.error,
            schema_description=schema,
        )
        return result
    except Exception as e:
        logger.error(f"Refinement suggestion failed: {e}", exc_info=True)
        return {"diagnosis": "Unable to suggest alternatives.", "suggestions": []}


@app.post("/summarize")
def summarize(request: SummarizeRequest):
    """Generate an executive summary for large result sets."""
    if not request.rows:
        raise HTTPException(status_code=400, detail="No data to summarize")

    try:
        summary = summarize_large_result(
            question=request.question,
            sql=request.sql,
            columns=request.columns,
            rows=request.rows,
            row_count=request.row_count,
            total_rows=request.total_rows,
        )
        return {"summary": summary}
    except Exception as e:
        logger.error(f"Summarization failed: {e}", exc_info=True)
        raise HTTPException(status_code=502, detail="Failed to generate summary.")


@app.get("/history")
def query_history(limit: int = 20):
    """Return recent query history (in-memory, per Lambda instance)."""
    entries = list(_query_history)[:limit]
    return {"count": len(entries), "queries": entries}


@app.post("/cache/invalidate")
def invalidate_schema_cache():
    """Force-refresh the schema cache (useful after adding new data)."""
    invalidate_cache()
    return {"status": "ok", "message": "Schema cache invalidated"}


# ===== /api/* routes — served via Lambda Function URL (no API GW 29s timeout) =====
# JWT is validated in middleware instead of API Gateway Cognito authorizer.

from fastapi import APIRouter, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

api_router = APIRouter(prefix="/api")
_bearer_scheme = HTTPBearer()


def _require_auth(credentials: HTTPAuthorizationCredentials = Depends(_bearer_scheme)) -> dict:
    """Validate JWT from Authorization header. Raises 401 on failure."""
    try:
        return validate_token(f"Bearer {credentials.credentials}")
    except ValueError as e:
        raise HTTPException(status_code=401, detail=str(e))


# --- Async query: submit + poll ---

class AsyncSubmitResponse(BaseModel):
    job_id: str
    sql: str
    status: str = "running"


class AsyncPollResponse(BaseModel):
    job_id: str
    status: str  # running | succeeded | failed | cancelled
    sql: Optional[str] = None
    columns: list = []
    rows: list = []
    row_count: int = 0
    truncated: bool = False
    download_url: Optional[str] = None
    execution_time_ms: Optional[int] = None
    error: Optional[str] = None


@api_router.post("/query/submit", response_model=AsyncSubmitResponse)
def async_query_submit(request: QueryRequest, _user: dict = Depends(_require_auth)):
    """Generate SQL and start Athena execution. Returns job_id immediately."""
    schema = get_schema_description(DATABASE)
    if not schema or "No tables found" in schema:
        raise HTTPException(status_code=404, detail="No tables registered in the data lake yet.")

    try:
        sql = text_to_sql(request.question, schema, DATABASE)
    except SQLValidationError as e:
        raise HTTPException(status_code=400, detail=f"Unsafe SQL generated: {e}")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=f"Invalid query: {e}")
    except Exception as e:
        logger.error(f"NLQ generation failed: {e}", exc_info=True)
        raise HTTPException(status_code=502, detail="Failed to generate SQL. Please try rephrasing your question.")

    try:
        job_id = start_query(sql, DATABASE, WORKGROUP, OUTPUT_LOCATION)
    except Exception as e:
        logger.error(f"Failed to start Athena query: {e}", exc_info=True)
        raise HTTPException(status_code=502, detail=f"Failed to start query: {e}")

    return AsyncSubmitResponse(job_id=job_id, sql=sql)


@api_router.get("/query/{job_id}", response_model=AsyncPollResponse)
def async_query_poll(job_id: str, _user: dict = Depends(_require_auth)):
    """Poll for async query results by Athena query execution ID."""
    try:
        result = get_query_status(job_id)
    except Exception as e:
        logger.error(f"Failed to poll query {job_id}: {e}", exc_info=True)
        raise HTTPException(status_code=502, detail=f"Failed to check query status: {e}")

    return AsyncPollResponse(
        job_id=job_id,
        status=result.get("status", "running"),
        sql=result.get("sql"),
        columns=result.get("columns", []),
        rows=result.get("rows", []),
        row_count=result.get("row_count", 0),
        truncated=result.get("truncated", False),
        download_url=result.get("download_url"),
        execution_time_ms=result.get("execution_time_ms"),
        error=result.get("error"),
    )


# Mirror existing endpoints on /api/* with JWT auth

@api_router.get("/tables")
def api_list_tables(_user: dict = Depends(_require_auth)):
    return list_tables()


@api_router.post("/query", response_model=QueryResponse)
def api_query(request: QueryRequest, _user: dict = Depends(_require_auth)):
    return query(request)


@api_router.get("/history")
def api_history(limit: int = 20, _user: dict = Depends(_require_auth)):
    return query_history(limit)


@api_router.post("/analyze")
def api_analyze(request: AnalyzeRequest, _user: dict = Depends(_require_auth)):
    return analyze(request)


@api_router.post("/visualize")
def api_visualize(request: VisualizeRequest, _user: dict = Depends(_require_auth)):
    return visualize(request)


@api_router.post("/refine")
def api_refine(request: RefineRequest, _user: dict = Depends(_require_auth)):
    return refine(request)


@api_router.post("/summarize")
def api_summarize(request: SummarizeRequest, _user: dict = Depends(_require_auth)):
    return summarize(request)


@api_router.post("/cache/invalidate")
def api_invalidate_cache(_user: dict = Depends(_require_auth)):
    return invalidate_schema_cache()


@api_router.get("/health")
def api_health():
    return health()


app.include_router(api_router)
