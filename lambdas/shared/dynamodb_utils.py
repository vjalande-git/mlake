"""
Shared DynamoDB utilities.

Common serialization/deserialization used by both stream_processor and initial_loader.
"""

from __future__ import annotations

import json
from decimal import Decimal
from typing import List

import boto3


class DecimalEncoder(json.JSONEncoder):
    """JSON encoder that handles Decimal types from DynamoDB."""

    def default(self, o):
        if isinstance(o, Decimal):
            if o == int(o):
                return int(o)
            return float(o)
        return super().default(o)


def deserialize_dynamodb_item(raw: dict) -> dict:
    """Convert DynamoDB JSON format to plain Python dict."""
    deserializer = boto3.dynamodb.types.TypeDeserializer()
    return {k: deserializer.deserialize(v) for k, v in raw.items()}


def serialize_to_jsonl(items: List[dict]) -> str:
    """Serialize a list of items to JSON Lines format."""
    return "\n".join(json.dumps(item, cls=DecimalEncoder) for item in items)
