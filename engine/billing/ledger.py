import hashlib
import json
import time
from redis import Redis

class LedgerManager:
    """
    Financial Reconciliation Ledger: Ensures every verification is cryptographically
    linked to a billing event and audit trail.
    """
    def __init__(self, redis_client: Redis):
        self.redis = redis_client

    def create_audit_fingerprint(self, payload: dict) -> str:
        """
        Generates a deterministic SHA256 hash of the forensic results.
        Keys are sorted to ensure the same payload always produces the same hash.
        """
        canonical_json = json.dumps(payload, sort_keys=True).encode('utf-8')
        return hashlib.sha256(canonical_json).hexdigest()

    def record_entry(self, api_key: str, session_id: str, forensic_payload: dict, amount: float) -> str:
        """
        Records a ledger entry in Redis for reconciliation.
        Returns the unique forensic fingerprint.
        """
        fingerprint = self.create_audit_fingerprint(forensic_payload)
        
        entry = {
            "session_id": session_id,
            "api_key": api_key,
            "fingerprint": fingerprint,
            "amount_billed": amount,
            "timestamp": time.time(),
            "reconciled": False
        }
        
        # Store entry
        self.redis.set(f"ledger:entry:{session_id}", json.dumps(entry))
        
        # Add to organization's reconciliation queue
        self.redis.hset(f"org:{api_key}:reconciliation_queue", session_id, json.dumps(entry))
        
        return fingerprint

    def get_ledger_for_reconciliation(self, api_key: str) -> dict:
        """
        Fetches all unreconciled entries for an organization.
        """
        raw_queue = self.redis.hgetall(f"org:{api_key}:reconciliation_queue")
        return {k: json.loads(v) for k, v in raw_queue.items()}

    def mark_reconciled(self, api_key: str, session_id: str):
        """
        Marks an entry as reconciled and moves it from the active queue.
        """
        self.redis.hdel(f"org:{api_key}:reconciliation_queue", session_id)
        
        data = self.redis.get(f"ledger:entry:{session_id}")
        if data:
            entry = json.loads(data)
            entry["reconciled"] = True
            entry["reconciled_at"] = time.time()
            self.redis.set(f"ledger:entry:{session_id}", json.dumps(entry))
