import hashlib
from redis import Redis
from typing import Optional

class DuplicateProcessor:
    """
    Privacy-First Duplicate Rejection.
    Stores only a SHA-256 hash of the face vector to prevent identity theft/reuse.
    """
    def __init__(self, redis_client: Redis, ttl: int = 172800): # 48 hour default TTL
        self.redis = redis_client
        self.ttl = ttl

    def _generate_face_hash(self, client_id: str, face_embedding: list) -> str:
        """
        Creates a client-specific hash of the 512-dim face vector.
        We salt it with the Client_ID for privacy.
        """
        # Convert list of floats to a stable string
        vector_str = ",".join([f"{v:.4f}" for v in face_embedding])
        combined = f"{client_id}:{vector_str}".encode('utf-8')
        return hashlib.sha256(combined).hexdigest()

    def check_and_record(self, client_id: str, face_embedding: list, session_id: str) -> dict:
        """
        Checks if this face hash exists. If not, records it.
        Returns is_duplicate = True if seen in the last 48 hours.
        """
        face_hash = self._generate_face_hash(client_id, face_embedding)
        key = f"dup:{client_id}:{face_hash}"

        existing_session = self.redis.get(key)
        
        if existing_session:
            return {
                "is_duplicate": True,
                "first_seen_session": existing_session,
                "face_hash": face_hash
            }

        # Record this new face for the next 48 hours
        self.redis.setex(key, self.ttl, session_id)
        
        return {
            "is_duplicate": False,
            "face_hash": face_hash
        }
