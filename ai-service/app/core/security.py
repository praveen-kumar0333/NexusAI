"""
NexusAI - Core Security
Validates requests coming from Express backend using constant-time shared secret verification,
and sanitizes error messages to prevent accidental credential exposure.
"""

import hmac
import os
import re
from fastapi import Security, HTTPException, status
from fastapi.security import APIKeyHeader
from app.core.config import settings

api_key_header = APIKeyHeader(name="X-AI-Service-Secret", auto_error=False)


def redact_sensitive(text: object) -> str:
    s = str(text if text is not None else "")
    s = re.sub(r"AIza[0-9A-Za-z_-]{15,}", "[REDACTED_GOOGLE_KEY]", s)
    s = re.sub(r"Bearer\s+[A-Za-z0-9\-_.]+", "Bearer [REDACTED_TOKEN]", s, flags=re.IGNORECASE)
    s = re.sub(
        r"((?:password|secret|token|api_key|apikey)[\"']?\s*[:=]\s*[\"']?)[^\s\"',}]+",
        r"\1[REDACTED]",
        s,
        flags=re.IGNORECASE,
    )
    return s


async def verify_internal_secret(api_key: str = Security(api_key_header)) -> bool:
    """
    Enforces authorization on internal API endpoints.
    Verifies that the caller possesses the configured shared AI_SERVICE_SECRET.
    """
    expected = (os.getenv("AI_SERVICE_SECRET") or settings.AI_SERVICE_SECRET or "").strip()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Inter-service authentication secret is not configured on AI service.",
        )

    if not api_key or not hmac.compare_digest(api_key.strip(), expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-AI-Service-Secret header for inter-service communication.",
            headers={"WWW-Authenticate": "ApiKey"},
        )
    return True
