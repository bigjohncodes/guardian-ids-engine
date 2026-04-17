import time
from fastapi import Request, HTTPException
from redis import Redis
from starlette.middleware.base import BaseHTTPMiddleware
import os

class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, redis_client: Redis, rate_limit: int = 100, window_seconds: int = 60):
        super().__init__(app)
        self.redis = redis_client
        self.rate_limit = rate_limit
        self.window_seconds = window_seconds

    async def dispatch(self, request: Request, call_next):
        # We identify the client by their API Key (header: X-API-KEY)
        api_key = request.headers.get("X-API-KEY", "anon")
        
        # Don't rate limit health checks
        if request.url.path == "/health":
            return await call_next(request)

        current_time = int(time.time())
        key = f"rl:{api_key}:{current_time // self.window_seconds}"

        # Increment count for this minute/window
        count = self.redis.incr(key)
        
        # Set expiry for the key so it cleans up automatically
        if count == 1:
            self.redis.expire(key, self.window_seconds)

        if count > self.rate_limit:
            raise HTTPException(status_code=429, detail="Too many requests. Please try again later.")

        response = await call_next(request)
        return response
