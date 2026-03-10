"""Tests for shared DynamoDB utilities."""

import json
from decimal import Decimal

from dynamodb_utils import DynamoDBEncoder, serialize_to_jsonl


class TestDynamoDBEncoder:
    def test_integer_decimal(self):
        result = json.dumps({"val": Decimal("42")}, cls=DynamoDBEncoder)
        assert result == '{"val": 42}'

    def test_float_decimal(self):
        result = json.dumps({"val": Decimal("3.14")}, cls=DynamoDBEncoder)
        assert result == '{"val": 3.14}'

    def test_regular_types_pass_through(self):
        result = json.dumps({"str": "hello", "int": 5, "bool": True}, cls=DynamoDBEncoder)
        data = json.loads(result)
        assert data == {"str": "hello", "int": 5, "bool": True}


class TestSerializeToJsonl:
    def test_single_item(self):
        items = [{"id": 1, "name": "test"}]
        result = serialize_to_jsonl(items)
        assert json.loads(result) == {"id": 1, "name": "test"}

    def test_multiple_items(self):
        items = [{"id": 1}, {"id": 2}]
        result = serialize_to_jsonl(items)
        lines = result.split("\n")
        assert len(lines) == 2
        assert json.loads(lines[0]) == {"id": 1}
        assert json.loads(lines[1]) == {"id": 2}

    def test_empty_list(self):
        result = serialize_to_jsonl([])
        assert result == ""

    def test_with_decimals(self):
        items = [{"price": Decimal("9.99")}]
        result = serialize_to_jsonl(items)
        assert json.loads(result) == {"price": 9.99}
