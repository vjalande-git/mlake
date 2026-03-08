"""
Schema discovery service.

Reads Glue Data Catalog to discover registered tables,
their columns, types, and partitions. Enriches schema
with source metadata (column descriptions, primary keys)
from tables.json config.

Includes TTL-based caching to avoid redundant Glue API calls.
"""

from __future__ import annotations

import json
import os
import time
import logging
from typing import Optional

import boto3

logger = logging.getLogger(__name__)

glue = boto3.client("glue")

_source_metadata = None

# Schema cache: avoids re-fetching Glue catalog on every query
_schema_cache = {"tables": None, "description": None, "expires_at": 0}
SCHEMA_CACHE_TTL = int(os.environ.get("SCHEMA_CACHE_TTL", "300"))  # 5 min default


def _get_source_metadata() -> list[dict]:
    global _source_metadata
    if _source_metadata is None:
        raw = os.environ.get("SOURCE_METADATA", "[]")
        _source_metadata = json.loads(raw)
    return _source_metadata


def _find_metadata(table_name: str) -> Optional[dict]:
    """Match a Glue table name to its source metadata by name."""
    for meta in _get_source_metadata():
        # Glue crawler converts hyphens to underscores in table names
        normalized = meta["name"].replace("-", "_")
        if normalized == table_name or table_name == normalized:
            return meta
        # Fallback: substring match for prefixed table names
        if normalized in table_name or table_name in normalized:
            return meta
    return None


def invalidate_cache():
    """Force-clear the schema cache (useful after crawler runs)."""
    _schema_cache["tables"] = None
    _schema_cache["description"] = None
    _schema_cache["expires_at"] = 0
    logger.info("Schema cache invalidated")


def get_database_tables(database: str, bypass_cache: bool = False) -> list[dict]:
    """Get all tables in a Glue database with their schemas.

    Results are cached for SCHEMA_CACHE_TTL seconds to reduce Glue API calls.
    """
    now = time.time()
    if not bypass_cache and _schema_cache["tables"] is not None and now < _schema_cache["expires_at"]:
        logger.debug("Returning cached table list")
        return _schema_cache["tables"]

    tables = []
    paginator = glue.get_paginator("get_tables")

    for page in paginator.paginate(DatabaseName=database):
        for table in page.get("TableList", []):
            meta = _find_metadata(table["Name"])
            col_descriptions = meta.get("columnDescriptions", {}) if meta else {}

            columns = []
            for col in table.get("StorageDescriptor", {}).get("Columns", []):
                desc = col_descriptions.get(col["Name"], col.get("Comment", ""))
                columns.append({
                    "name": col["Name"],
                    "type": col["Type"],
                    "comment": desc,
                })

            partitions = [
                {"name": p["Name"], "type": p["Type"]}
                for p in table.get("PartitionKeys", [])
            ]

            table_info = {
                "name": table["Name"],
                "columns": columns,
                "partitions": partitions,
                "location": table.get("StorageDescriptor", {}).get("Location", ""),
                "record_count": table.get("Parameters", {}).get("recordCount", "unknown"),
                "last_updated": table.get("UpdateTime", "").isoformat() if table.get("UpdateTime") else None,
            }

            if meta:
                table_info["source_type"] = meta.get("type")
                if meta.get("primaryKey"):
                    table_info["primary_key"] = meta["primaryKey"]
                if meta.get("sortKey"):
                    table_info["sort_key"] = meta["sortKey"]
                if meta.get("format"):
                    table_info["format"] = meta["format"]

            tables.append(table_info)

    # Update cache
    _schema_cache["tables"] = tables
    _schema_cache["expires_at"] = now + SCHEMA_CACHE_TTL
    logger.info(f"Fetched {len(tables)} tables from Glue catalog (cached for {SCHEMA_CACHE_TTL}s)")

    return tables


def get_schema_description(database: str) -> str:
    """Generate a human-readable schema description for the LLM prompt."""
    now = time.time()
    if _schema_cache["description"] is not None and now < _schema_cache["expires_at"]:
        return _schema_cache["description"]

    tables = get_database_tables(database)

    if not tables:
        return "No tables found in the data catalog."

    lines = [f"Database: {database}", ""]

    for table in tables:
        source_label = f" (source: {table['source_type']})" if table.get("source_type") else ""
        lines.append(f"Table: {table['name']}{source_label}")

        if table.get("primary_key"):
            pk = table["primary_key"]
            sk = f", sort_key={table['sort_key']}" if table.get("sort_key") else ""
            lines.append(f"  Primary key: {pk}{sk}")

        if table.get("format"):
            lines.append(f"  Format: {table['format']}")

        if table.get("record_count") and table["record_count"] != "unknown":
            lines.append(f"  Approximate rows: {table['record_count']}")

        lines.append("  Columns:")
        for col in table["columns"]:
            comment = f" -- {col['comment']}" if col["comment"] else ""
            lines.append(f"    - {col['name']} ({col['type']}){comment}")

        if table["partitions"]:
            lines.append("  Partitions:")
            for p in table["partitions"]:
                lines.append(f"    - {p['name']} ({p['type']})")
        lines.append("")

    description = "\n".join(lines)
    _schema_cache["description"] = description
    return description
