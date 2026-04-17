import requests
from redis import Redis
import os
import random

class OTPService:
    """
    Handles SMS verification using Termii (Primary) and Africa's Talking (Fallback).
    Includes rate-limiting to prevent SMS fraud.
    """
    def __init__(self, redis_client: Redis):
        self.redis = redis_client
        self.termii_key = os.getenv("TERMII_API_KEY", "dev_termii_key")
        self.termii_sender = os.getenv("TERMII_SENDER_ID", "GuardianIds")
        self.at_key = os.getenv("AT_API_KEY")
        self.at_username = os.getenv("AT_USERNAME")
        self.OTP_LIMIT = 5

    def _check_rate_limit(self, phone: str) -> bool:
        """Limits user to 5 OTPs per hour."""
        key = f"otp_limit:{phone}"
        count = self.redis.incr(key)
        if count == 1:
            self.redis.expire(key, 3600)
        return count <= self.OTP_LIMIT

    def send_otp(self, phone: str) -> dict:
        """
        Sends an OTP via Termii. If it fails, falls back to Africa's Talking.
        """
        if not self._check_rate_limit(phone):
            return {"status": "error", "message": "OTP limit reached. Try again in an hour."}

        # Try Termii (Primary)
        try:
            url = "https://api.termii.com/api/sms/otp/send"
            payload = {
                "api_key": self.termii_key,
                "message_type": "NUMERIC",
                "to": phone,
                "from": self.termii_sender,
                "channel": "generic",
                "pin_attempts": 3,
                "pin_time_to_live": 5,
                "pin_length": 6,
                "message_text": "Your GuardianIds code is < 1234 >",
                "pin_placeholder": "< 1234 >"
            }
            response = requests.post(url, json=payload, timeout=5)
            data = response.json()
            
            if data.get("pinId"):
                return {"status": "success", "pin_id": data["pinId"], "provider": "termii"}
        except Exception:
            pass # Silent fail to attempt fallback

        # Fallback to Africa's Talking (Simplified)
        if self.at_key:
            # Here you would implement AT logic
            return {"status": "error", "message": "Termii failed. Fallback logic needed."}

        return {"status": "error", "message": "Failed to send SMS."}

    def verify_otp(self, pin_id: str, pin: str) -> bool:
        """Validates the PIN via Termii."""
        try:
            url = "https://api.termii.com/api/sms/otp/verify"
            payload = {
                "api_key": self.termii_key,
                "pin_id": pin_id,
                "pin": pin
            }
            response = requests.post(url, json=payload, timeout=5)
            # Termii returns verified=True if successful
            return response.json().get("verified", False)
        except Exception:
            return False
