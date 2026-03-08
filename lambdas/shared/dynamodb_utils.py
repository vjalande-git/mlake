"""
Shared DynamoDB utilities.

Common serialization/deserialization used by both stream_processor and initial_loader.
"""

from __future__ import annotations

import base64
import json
from decimal import Decimal
from typing import List

from boto3.dynamodb.types import TypeDeserializer, Binary


class DynamoDBEncoder(json.JSONEncoder):
    """JSON encoder that handles Decimal and Binary types from DynamoDB."""

    def default(self, o):
        if isinstance(o, Decimal):
            if o == int(o):
                return int(o)
            return float(o)
        if isinstance(o, (Binary, bytes, bytearray)):
            return base64.b64encode(bytes(o)).decode("ascii")
        if isinstance(o, set):
            return list(o)
        return super().default(o)


_deserializer = TypeDeserializer()


def deserialize_dynamodb_item(raw: dict) -> dict:
    """Convert DynamoDB JSON format to plain Python dict."""
    return {k: _deserializer.deserialize(v) for k, v in raw.items()}


def serialize_to_jsonl(items: List[dict]) -> str:
    """Serialize a list of items to JSON Lines format."""
    return "\n".join(json.dumps(item, cls=DynamoDBEncoder) for item in items)
