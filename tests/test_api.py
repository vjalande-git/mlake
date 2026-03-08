"""Tests for the FastAPI app endpoints."""

import os
import pytest
from unittest.mock import patch, MagicMock
from fastapi.testclient import TestClient

# Must set env vars before importing app
os.environ["GLUE_DATABASE"] = "test_db"
os.environ["ATHENA_WORKGROUP"] = "test-wg"
os.environ["ATHENA_OUTPUT_LOCATION"] = "s3://test/results/"
os.environ["SOURCE_METADATA"] = "[]"

from app import app

client = TestClient(app)


class TestHealthEndpoint:
    def test_health_returns_ok(self):
        response = client.get("/health")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "ok"
        assert data["version"] == "2.0.0"
        assert data["database"] == "test_db"


class TestTablesEndpoint:
    @patch("app.get_database_tables")
    def test_list_tables(self, mock_get_tables):
        mock_get_tables.return_value = [
            {"name": "test_table", "columns": [], "partitions": [], "location": "s3://x"}
        ]
        response = client.get("/tables")
        assert response.status_code == 200
        data = response.json()
        assert data["table_count"] == 1
        assert data["tables"][0]["name"] == "test_table"


class TestQueryEndpoint:
    @patch("app.execute_query")
    @patch("app.text_to_sql")
    @patch("app.get_schema_description")
    def test_successful_query(self, mock_schema, mock_nlq, mock_exec):
        mock_schema.return_value = "Database: test_db\nTable: t\n  Columns:\n    - id (int)"
        mock_nlq.return_value = "SELECT * FROM t LIMIT 10"
        mock_exec.return_value = {
            "columns": ["id"],
            "rows": [{"id": "1"}, {"id": "2"}],
            "row_count": 2,
            "sql": "SELECT * FROM t LIMIT 10",
        }

        response = client.post("/query", json={"question": "Show all data"})
        assert response.status_code == 200
        data = response.json()
        assert data["sql"] == "SELECT * FROM t LIMIT 10"
        assert data["row_count"] == 2

    @patch("app.get_schema_description")
    def test_no_tables_returns_404(self, mock_schema):
        mock_schema.return_value = "No tables found in the data catalog."
        response = client.post("/query", json={"question": "Show data"})
        assert response.status_code == 404

    def test_empty_question_returns_422(self):
        response = client.post("/query", json={"question": ""})
        assert response.status_code == 422

    def test_question_too_long_returns_422(self):
        response = client.post("/query", json={"question": "x" * 3000})
        assert response.status_code == 422

    @patch("app.text_to_sql")
    @patch("app.get_schema_description")
    def test_unsafe_sql_returns_400(self, mock_schema, mock_nlq):
        from services.nlq_service import SQLValidationError
        mock_schema.return_value = "Database: test_db\nTable: t"
        mock_nlq.side_effect = SQLValidationError("forbidden keyword: DROP")

        response = client.post("/query", json={"question": "Drop everything"})
        assert response.status_code == 400
        assert "Unsafe SQL" in response.json()["detail"]


class TestHistoryEndpoint:
    def test_history_empty(self):
        response = client.get("/history")
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data["queries"], list)


class TestCacheEndpoint:
    @patch("app.invalidate_cache")
    def test_invalidate_cache(self, mock_invalidate):
        response = client.post("/cache/invalidate")
        assert response.status_code == 200
        mock_invalidate.assert_called_once()
