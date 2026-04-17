from fastapi import Header, HTTPException, Security
from fastapi.security import APIKeyHeader
import os

API_KEY_NAME = "X-API-KEY"
api_key_header = APIKeyHeader(name=API_KEY_NAME, auto_error=False)

# In production, these should be loaded from the database
# For Sprint 1, we use an ENV variable for static auth.
ALLOWED_API_KEYS = os.getenv("ALLOWED_API_KEYS", "dev_guardian_key").split(",")

async def get_api_key(api_key: str = Security(api_key_header)):
    if api_key in ALLOWED_API_KEYS:
        return api_key
    raise HTTPException(
        status_code=403,
        detail="Unauthorized. Invalid API Key."
    )
