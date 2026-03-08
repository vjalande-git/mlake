"""
Retry utility with exponential backoff for AWS API calls.
"""

import time
import logging
from functools import wraps

logger = logging.getLogger(__name__)

RETRYABLE_EXCEPTIONS = (
    "ThrottlingException",
    "TooManyRequestsException",
    "ServiceUnavailableException",
    "InternalServerException",
    "RequestLimitExceeded",
)


def retry_with_backoff(max_retries: int = 3, base_delay: float = 1.0, max_delay: float = 30.0):
    """Decorator that retries AWS API calls with exponential backoff on transient errors."""

    def decorator(func):
        @wraps(func)
        def wrapper(*args, **kwargs):
            last_exception = None
            for attempt in range(max_retries + 1):
                try:
                    return func(*args, **kwargs)
                except Exception as e:
                    error_code = getattr(e, "response", {}).get("Error", {}).get("Code", "")
                    error_name = type(e).__name__

                    is_retryable = (
                        error_code in RETRYABLE_EXCEPTIONS
                        or error_name in RETRYABLE_EXCEPTIONS
                        or "throttl" in str(e).lower()
                        or "rate" in str(e).lower()
                    )

                    if not is_retryable or attempt == max_retries:
                        raise

                    delay = min(base_delay * (2 ** attempt), max_delay)
                    logger.warning(
                        f"Retrying {func.__name__} (attempt {attempt + 1}/{max_retries}) "
                        f"after {delay:.1f}s due to: {e}"
                    )
                    last_exception = e
                    time.sleep(delay)

            raise last_exception  # Should not reach here, but safety net

        return wrapper

    return decorator
