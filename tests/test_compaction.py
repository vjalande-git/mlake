"""Tests for the compaction Lambda helper functions."""

import sys
import os
import importlib
import pytest
from unittest.mock import patch, MagicMock, call

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lambdas", "compaction"))
os.environ["DATA_LAKE_BUCKET"] = "test-bucket"
os.environ["SOURCE_METADATA"] = "[]"

# Import as a unique module name to avoid clashing with other handler.py files
import importlib.util
_spec = importlib.util.spec_from_file_location(
    "compaction_handler",
    os.path.join(os.path.dirname(__file__), "..", "lambdas", "compaction", "handler.py"),
)
compaction_handler = importlib.util.module_from_spec(_spec)
sys.modules["compaction_handler"] = compaction_handler
_spec.loader.exec_module(compaction_handler)
_list_jsonl_files = compaction_handler._list_jsonl_files
_delete_keys = compaction_handler._delete_keys


class TestListJsonlFiles:
    @patch("compaction_handler.s3")
    def test_lists_only_jsonl(self, mock_s3):
        mock_paginator = MagicMock()
        mock_s3.get_paginator.return_value = mock_paginator
        mock_paginator.paginate.return_value = [
            {
                "Contents": [
                    {"Key": "tables/items/year=2026/file1.jsonl"},
                    {"Key": "tables/items/year=2026/file2.jsonl"},
                    {"Key": "tables/items/compacted/data.parquet"},
                ]
            }
        ]

        keys = _list_jsonl_files("test-bucket", "tables/items/")
        assert len(keys) == 2
        assert all(k.endswith(".jsonl") for k in keys)

    @patch("compaction_handler.s3")
    def test_empty_prefix(self, mock_s3):
        mock_paginator = MagicMock()
        mock_s3.get_paginator.return_value = mock_paginator
        mock_paginator.paginate.return_value = [{"Contents": []}]

        keys = _list_jsonl_files("test-bucket", "tables/empty/")
        assert keys == []

    @patch("compaction_handler.s3")
    def test_no_contents_key(self, mock_s3):
        mock_paginator = MagicMock()
        mock_s3.get_paginator.return_value = mock_paginator
        mock_paginator.paginate.return_value = [{}]

        keys = _list_jsonl_files("test-bucket", "tables/missing/")
        assert keys == []


class TestDeleteKeys:
    @patch("compaction_handler.s3")
    def test_deletes_in_batches(self, mock_s3):
        # 2500 keys → 3 batches (1000 + 1000 + 500)
        keys = [f"key-{i}.jsonl" for i in range(2500)]
        mock_s3.delete_objects.side_effect = [
            {"Deleted": [{"Key": k} for k in keys[:1000]], "Errors": []},
            {"Deleted": [{"Key": k} for k in keys[1000:2000]], "Errors": []},
            {"Deleted": [{"Key": k} for k in keys[2000:]], "Errors": []},
        ]
        deleted, errors = _delete_keys("test-bucket", keys)
        assert deleted == 2500
        assert errors == []
        assert mock_s3.delete_objects.call_count == 3

    @patch("compaction_handler.s3")
    def test_single_batch(self, mock_s3):
        keys = ["a.jsonl", "b.jsonl"]
        mock_s3.delete_objects.return_value = {
            "Deleted": [{"Key": "a.jsonl"}, {"Key": "b.jsonl"}],
            "Errors": [],
        }
        deleted, errors = _delete_keys("test-bucket", keys)
        assert deleted == 2
        assert errors == []
        mock_s3.delete_objects.assert_called_once()

    @patch("compaction_handler.s3")
    def test_empty_list(self, mock_s3):
        deleted, errors = _delete_keys("test-bucket", [])
        assert deleted == 0
        assert errors == []
        mock_s3.delete_objects.assert_not_called()
