"""Tests for the crawler trigger Lambda."""

import os
import json
import pytest
from unittest.mock import patch, MagicMock

os.environ["CRAWLER_MAP"] = json.dumps({
    "order-reports": "mlc-data-lake-order-reports",
    "brand-sales": "mlc-data-lake-brand-sales",
})

from lambdas.crawler_trigger.handler import handler


class TestCrawlerTrigger:
    def _make_s3_event(self, keys: list[str]) -> dict:
        return {
            "Records": [
                {"s3": {"object": {"key": key}}}
                for key in keys
            ]
        }

    @patch("lambdas.crawler_trigger.handler.glue")
    def test_triggers_correct_crawler(self, mock_glue):
        event = self._make_s3_event(["tables/order-reports/data.csv"])
        result = handler(event, None)
        mock_glue.start_crawler.assert_called_once_with(Name="mlc-data-lake-order-reports")
        assert "mlc-data-lake-order-reports" in result["crawlers_triggered"]

    @patch("lambdas.crawler_trigger.handler.glue")
    def test_ignores_non_table_keys(self, mock_glue):
        event = self._make_s3_event(["athena-results/query.csv"])
        result = handler(event, None)
        mock_glue.start_crawler.assert_not_called()
        assert result["crawlers_triggered"] == []

    @patch("lambdas.crawler_trigger.handler.glue")
    def test_unknown_table_name(self, mock_glue):
        event = self._make_s3_event(["tables/unknown-table/data.csv"])
        result = handler(event, None)
        mock_glue.start_crawler.assert_not_called()
        assert result["crawlers_triggered"] == []

    @patch("lambdas.crawler_trigger.handler.glue")
    def test_deduplicates_crawler_triggers(self, mock_glue):
        event = self._make_s3_event([
            "tables/order-reports/file1.csv",
            "tables/order-reports/file2.csv",
        ])
        result = handler(event, None)
        mock_glue.start_crawler.assert_called_once()

    @patch("lambdas.crawler_trigger.handler.glue")
    def test_handles_crawler_already_running(self, mock_glue):
        mock_glue.exceptions.CrawlerRunningException = type("CrawlerRunningException", (Exception,), {})
        mock_glue.start_crawler.side_effect = mock_glue.exceptions.CrawlerRunningException()
        event = self._make_s3_event(["tables/order-reports/data.csv"])
        result = handler(event, None)
        assert result["statusCode"] == 200

    @patch("lambdas.crawler_trigger.handler.glue")
    def test_empty_records(self, mock_glue):
        result = handler({"Records": []}, None)
        assert result["crawlers_triggered"] == []
