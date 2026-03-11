import os
import sys
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lambdas", "query_api"))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lambdas", "shared"))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lambdas", "crawler_trigger"))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lambdas", "stream_processor"))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lambdas", "initial_loader"))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lambdas", "parquet_converter"))

os.environ.setdefault("GLUE_DATABASE", "test_db")
os.environ.setdefault("ATHENA_WORKGROUP", "test-workgroup")
os.environ.setdefault("ATHENA_OUTPUT_LOCATION", "s3://test-bucket/athena-results/")
os.environ.setdefault("SOURCE_METADATA", "[]")
os.environ.setdefault("CRAWLER_MAP", "{}")
os.environ.setdefault("AWS_DEFAULT_REGION", "eu-west-1")
os.environ.setdefault("AWS_REGION", "eu-west-1")
os.environ.setdefault("DATA_LAKE_BUCKET", "test-bucket")
