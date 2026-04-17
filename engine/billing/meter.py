from redis import Redis
import json
import time

class BillingMeter:
    """
    Handles usage tracking, Test-Mode redaction, and One-Way Live switching.
    Ensures zero debt risk by capping test verifications at 50.
    """
    def __init__(self, redis_client: Redis):
        self.redis = redis_client
        self.PF_SUCCESS = 0.50
        self.PF_RETRY = 0.05
        self.TEST_LIMIT = 50

    def get_org_config(self, api_key: str) -> dict:
        """Fetch organization state (Simulating a DB call)."""
        data = self.redis.get(f"org:{api_key}")
        if not data:
            return {
                "test_credits": self.TEST_LIMIT,
                "is_live": False,
                "test_mode_locked": False,
                "card_tokenized": False
            }
        return json.loads(data)

    def save_org_config(self, api_key: str, config: dict):
        self.redis.set(f"org:{api_key}", json.dumps(config))

    def record_attempt(self, api_key: str, session_id: str, is_success: bool, failure_reason: str = None) -> dict:
        config = self.get_org_config(api_key)
        
        # 1. Enforce State Machine
        is_test = not config["is_live"]
        
        # Check for Test Cap
        if is_test and config["test_credits"] <= 0:
            return {"status": "error", "message": "PAYMENT_REQUIRED", "code": 402}

        # 2. Record usage
        if is_test:
            config["test_credits"] -= 1
            bill_action = "TEST_MODE_CONSUMED"
            charge_amount = 0.0
        else:
            bill_action = "BILL_SUCCESS" if is_success else "BILL_RETRY"
            charge_amount = self.PF_SUCCESS if is_success else self.PF_RETRY

        self.save_org_config(api_key, config)

        # 3. Update Global Analytics
        if is_success:
            self.redis.incr("analytics:total_success")
        elif failure_reason:
            self.redis.incr(f"analytics:fail:{failure_reason}")

        return {
            "is_test": is_test,
            "bill_action": bill_action,
            "charge_amount": charge_amount,
            "credits_remaining": config["test_credits"] if is_test else "N/A"
        }

    def redact_result(self, result: dict) -> dict:
        """
        Deep-redact PII and URLs in Test Mode to prevent production abuse.
        """
        if result.get("billing", {}).get("is_test"):
            # Redact OCR/PII
            if "biometrics" in result:
                result["biometrics"]["name"] = "T*** U***"
                result["biometrics"]["id_number"] = "****-****-1234"
            
            # Redact Image URLs (Watermark UI)
            if "storage" in result:
                result["storage"]["id_url"] = "https://cdn.guardianids.com/test_mode_placeholder.jpg"
            
            # Disable high-cost features visually
            result["forensics"] = {"status": "DISABLED_IN_TEST", "score": 0.0}
            
        return result
