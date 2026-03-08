"""Shared test fixtures."""

import os
import sys
import pytest

# Add lambda paths so services can be imported
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lambdas", "query_api"))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lambdas", "shared"))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lambdas", "crawler_trigger"))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lambdas", "stream_processor"))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lambdas", "initial_loader"))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lambdas", "parquet_converter"))
# Note: compaction path NOT added here — it conflicts with parquet_converter
# (both have handler.py). test_compaction.py manages its own sys.path.

# Set required environment variables before importing modules
os.environ.setdefault("GLUE_DATABASE", "test_db")
os.environ.setdefault("ATHENA_WORKGROUP", "test-workgroup")
os.environ.setdefault("ATHENA_OUTPUT_LOCATION", "s3://test-bucket/athena-results/")
os.environ.setdefault("SOURCE_METADATA", "[]")
os.environ.setdefault("CRAWLER_MAP", "{}")
os.environ.setdefault("AWS_DEFAULT_REGION", "eu-west-1")
os.environ.setdefault("AWS_REGION", "eu-west-1")
os.environ.setdefault("DATA_LAKE_BUCKET", "test-bucket")
