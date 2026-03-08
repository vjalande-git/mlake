"""Tests for the schema service."""

import os
import json
import pytest
from unittest.mock import patch, MagicMock

os.environ["SOURCE_METADATA"] = json.dumps([
    {
        "name": "margin-pricing",
        "type": "s3",
        "format": "csv",
        "columnDescriptions": {"price": "Current listing price"},
    }
])

from services.schema_service import (
    _find_metadata,
    get_schema_description,
    invalidate_cache,
    _get_source_metadata,
)


class TestFindMetadata:
    def test_exact_match_with_underscore(self):
        result = _find_metadata("margin_pricing")
        assert result is not None
        assert result["name"] == "margin-pricing"

    def test_no_match(self):
        result = _find_metadata("nonexistent_table")
        assert result is None


class TestGetSchemaDescription:
    @patch("services.schema_service.glue")
    def test_returns_formatted_schema(self, mock_glue):
        invalidate_cache()
        mock_paginator = MagicMock()
        mock_glue.get_paginator.return_value = mock_paginator
        mock_paginator.paginate.return_value = [
            {
                "TableList": [
                    {
                        "Name": "margin_pricing",
                        "StorageDescriptor": {
                            "Columns": [
                                {"Name": "price", "Type": "string"},
                                {"Name": "marketplace", "Type": "string"},
                            ],
                            "Location": "s3://bucket/tables/margin-pricing/",
                        },
                        "PartitionKeys": [],
                        "Parameters": {"recordCount": "1000"},
                    }
                ]
            }
        ]

        result = get_schema_description("test_db")
        assert "Database: test_db" in result
        assert "margin_pricing" in result
        assert "price (string) -- Current listing price" in result
        assert "marketplace (string)" in result

    @patch("services.schema_service.glue")
    def test_no_tables(self, mock_glue):
        invalidate_cache()
        mock_paginator = MagicMock()
        mock_glue.get_paginator.return_value = mock_paginator
        mock_paginator.paginate.return_value = [{"TableList": []}]

        result = get_schema_description("empty_db")
        assert "No tables found" in result
