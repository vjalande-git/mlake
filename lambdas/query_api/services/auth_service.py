"""
JWT validation for Cognito tokens.

Used when requests come via Lambda Function URL (no API Gateway authorizer).
Validates the Bearer token against the Cognito User Pool's JWKS.
"""

import os
import json
import logging
import time
from typing import Optional
from urllib.request import urlopen

import jwt

logger = logging.getLogger(__name__)

COGNITO_REGION = os.environ.get("AWS_REGION", "eu-west-1")
USER_POOL_ID = os.environ.get("COGNITO_USER_POOL_ID", "")

_jwks_cache: dict = {"keys": None, "fetched_at": 0}
JWKS_CACHE_TTL = 3600  # 1 hour


def _get_jwks() -> list[dict]:
    """Fetch and cache JWKS from Cognito."""
    now = time.time()
    if _jwks_cache["keys"] and now - _jwks_cache["fetched_at"] < JWKS_CACHE_TTL:
        return _jwks_cache["keys"]

    url = f"https://cognito-idp.{COGNITO_REGION}.amazonaws.com/{USER_POOL_ID}/.well-known/jwks.json"
    with urlopen(url, timeout=5) as resp:
        data = json.loads(resp.read())

    _jwks_cache["keys"] = data["keys"]
    _jwks_cache["fetched_at"] = now
    return data["keys"]


def validate_token(authorization: Optional[str]) -> dict:
    """Validate a Cognito JWT and return the decoded payload.

    Args:
        authorization: The Authorization header value (e.g., "Bearer <token>")

    Returns:
        Decoded token payload dict.

    Raises:
        ValueError: If the token is missing, invalid, or expired.
    """
    if not USER_POOL_ID:
        # No user pool configured — skip validation (local dev)
        return {}

    if not authorization:
        raise ValueError("Missing Authorization header")

    parts = authorization.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise ValueError("Authorization header must be: Bearer <token>")

    token = parts[1]
    issuer = f"https://cognito-idp.{COGNITO_REGION}.amazonaws.com/{USER_POOL_ID}"

    try:
        jwks = _get_jwks()

        # Get the key ID from the token header
        unverified_header = jwt.get_unverified_header(token)
        kid = unverified_header.get("kid")

        # Find the matching public key
        key_data = None
        for key in jwks:
            if key["kid"] == kid:
                key_data = key
                break

        if not key_data:
            raise ValueError("Token signed with unknown key")

        public_key = jwt.algorithms.RSAAlgorithm.from_jwk(key_data)

        payload = jwt.decode(
            token,
            public_key,
            algorithms=["RS256"],
            issuer=issuer,
            options={"verify_aud": False},  # Cognito ID tokens use no audience claim
        )

        return payload

    except jwt.ExpiredSignatureError:
        raise ValueError("Token has expired")
    except jwt.InvalidTokenError as e:
        raise ValueError(f"Invalid token: {e}")
