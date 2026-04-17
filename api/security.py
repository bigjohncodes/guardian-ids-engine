from jose import jwt
import datetime
import os

SECRET_KEY = os.getenv("GUARDIAN_MASTER_SECRET", "super-secret-key-keep-it-safe")
ALGORITHM = "HS256"

class SessionManager:
    """
    Manages short-lived, ephemeral verification sessions.
    Issues JWT tokens that the SDK uses to sign postMessage events.
    """
    @staticmethod
    def create_session_token(session_id: str, org_id: str) -> str:
        """Issues a 15-minute scoped session token."""
        expire = datetime.datetime.utcnow() + datetime.timedelta(minutes=15)
        to_encode = {
            "sub": session_id,
            "org": org_id,
            "exp": expire,
            "permissions": ["verify", "sign_events"]
        }
        return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

    @staticmethod
    def verify_token(token: str) -> dict:
        """Validates the session token from the SDK."""
        try:
            return jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        except Exception:
            return {}
