"""Tests for the Parquet converter Lambda."""

import pytest

import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lambdas", "parquet_converter"))
from handler import _swap_extension, _optimize_types


class TestSwapExtension:
    def test_csv_to_parquet(self):
        assert _swap_extension("data.csv", ".parquet") == "data.parquet"

    def test_json_to_parquet(self):
        assert _swap_extension("export.json", ".parquet") == "export.parquet"

    def test_no_extension(self):
        assert _swap_extension("myfile", ".parquet") == "myfile.parquet"

    def test_multiple_dots(self):
        assert _swap_extension("my.data.file.csv", ".parquet") == "my.data.file.parquet"


class TestOptimizeTypes:
    def test_converts_numeric_strings(self):
        import pandas as pd
        df = pd.DataFrame({"price": ["9.99", "14.50", "7.25"], "name": ["a", "b", "c"]})
        result = _optimize_types(df)
        assert result["price"].dtype in ("float64", "Float64")
        assert result["name"].dtype == object  # stays string

    def test_keeps_mixed_columns_as_string(self):
        import pandas as pd
        df = pd.DataFrame({"val": ["hello", "world", "foo"]})
        result = _optimize_types(df)
        assert result["val"].dtype == object

    def test_tolerates_some_unparseable_values(self):
        import pandas as pd
        # 95%+ are numeric, a few are '-' → should still convert
        values = ["1.0"] * 19 + ["-"]
        df = pd.DataFrame({"price": values})
        result = _optimize_types(df)
        assert result["price"].dtype == "float64"

    def test_rejects_mostly_unparseable(self):
        import pandas as pd
        # Only 50% numeric → should NOT convert
        values = ["1.0"] * 5 + ["N/A"] * 5
        df = pd.DataFrame({"val": values})
        result = _optimize_types(df)
        assert result["val"].dtype == object

    def test_empty_dataframe(self):
        import pandas as pd
        df = pd.DataFrame()
        result = _optimize_types(df)
        assert result.empty
