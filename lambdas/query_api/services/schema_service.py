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
_tables_config = None

# Schema cache: avoids re-fetching Glue catalog on every query
_schema_cache = {"tables": None, "description": None, "expires_at": 0}
SCHEMA_CACHE_TTL = int(os.environ.get("SCHEMA_CACHE_TTL", "300"))  # 5 min default


def _get_source_metadata() -> list[dict]:
    global _source_metadata
    if _source_metadata is None:
        raw = os.environ.get("SOURCE_METADATA", "[]")
        _source_metadata = json.loads(raw)
    return _source_metadata


def _get_tables_config() -> list[dict]:
    """Load the full tables.json config (bundled with Lambda) for example queries."""
    global _tables_config
    if _tables_config is None:
        config_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "tables.json")
        try:
            with open(config_path) as f:
                _tables_config = json.load(f)
        except FileNotFoundError:
            _tables_config = []
    return _tables_config


def _find_example_queries(table_name: str) -> list[str]:
    """Find example queries for a table from the bundled tables.json."""
    for cfg in _get_tables_config():
        normalized = cfg["name"].replace("-", "_")
        if normalized == table_name or table_name in normalized or normalized in table_name:
            return cfg.get("exampleQueries", [])
    return []


def _is_hidden(table_name: str) -> bool:
    """Check if a table is marked as hidden in tables.json."""
    for cfg in _get_tables_config():
        normalized = cfg["name"].replace("-", "_")
        if normalized == table_name or table_name in normalized or normalized in table_name:
            return cfg.get("hidden", False)
    return False


def _find_metadata(table_name: str) -> Optional[dict]:
    """Match a Glue table name to its source metadata by name.

    Merges columnDescriptions from bundled tables.json (since env vars
    have a 4KB limit and can't hold them).
    """
    for meta in _get_source_metadata():
        # Glue crawler converts hyphens to underscores in table names
        normalized = meta["name"].replace("-", "_")
        if normalized == table_name or table_name == normalized or \
           normalized in table_name or table_name in normalized:
            # Return a copy to avoid mutating the cached _source_metadata
            result = dict(meta)
            # Merge columnDescriptions and key info from tables.json if not in env var
            for cfg in _get_tables_config():
                cfg_norm = cfg["name"].replace("-", "_")
                if cfg_norm == table_name or table_name in cfg_norm or cfg_norm in table_name:
                    if "columnDescriptions" not in result:
                        result["columnDescriptions"] = cfg.get("columnDescriptions", {})
                    if "primaryKey" not in result and cfg.get("primaryKey"):
                        result["primaryKey"] = cfg["primaryKey"]
                    if "sortKey" not in result and cfg.get("sortKey"):
                        result["sortKey"] = cfg["sortKey"]
                    break
            return result

    # Fallback: check tables.json directly for tables not in SOURCE_METADATA env var
    for cfg in _get_tables_config():
        cfg_norm = cfg["name"].replace("-", "_")
        if cfg_norm == table_name or table_name in cfg_norm or cfg_norm in table_name:
            if cfg.get("hidden"):
                return None
            return {
                "name": cfg["name"],
                "type": cfg.get("type"),
                "format": cfg.get("format"),
                "primaryKey": cfg.get("primaryKey"),
                "sortKey": cfg.get("sortKey"),
                "columnDescriptions": cfg.get("columnDescriptions", {}),
            }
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
            if _is_hidden(table["Name"]):
                logger.debug(f"Skipping hidden table: {table['Name']}")
                continue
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

            examples = _find_example_queries(table["Name"])
            if examples:
                table_info["example_queries"] = examples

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
    _schema_cache["expires_at"] = time.time() + SCHEMA_CACHE_TTL
    return description
