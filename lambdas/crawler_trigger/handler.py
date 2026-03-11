import os
import json
import logging
import urllib.parse

import boto3

logger = logging.getLogger()
logger.setLevel(logging.INFO)

glue = boto3.client("glue")

CRAWLER_MAP = json.loads(os.environ.get("CRAWLER_MAP", "{}"))


def handler(event, context):
    triggered_crawlers = set()

    for record in event.get("Records", []):
        key = urllib.parse.unquote_plus(record["s3"]["object"]["key"])
        logger.info(f"File uploaded: {key}")

        parts = key.split("/")
        if len(parts) < 2 or parts[0] != "tables":
            logger.info(f"Ignoring key outside tables/ prefix: {key}")
            continue

        table_name = parts[1]
        crawler_name = CRAWLER_MAP.get(table_name)

        if not crawler_name:
            logger.warning(f"No crawler mapped for table prefix: {table_name}")
            continue

        if crawler_name in triggered_crawlers:
            continue

        try:
            glue.start_crawler(Name=crawler_name)
            triggered_crawlers.add(crawler_name)
            logger.info(f"Started crawler: {crawler_name}")
        except glue.exceptions.CrawlerRunningException:
            logger.info(f"Crawler already running: {crawler_name}")
        except Exception as e:
            logger.error(f"Failed to start crawler {crawler_name}: {e}")

    return {
        "statusCode": 200,
        "crawlers_triggered": list(triggered_crawlers),
    }
