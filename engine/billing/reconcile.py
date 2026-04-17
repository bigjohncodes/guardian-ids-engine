import requests
import datetime
from redis import Redis
import json

class ReconciliationAgent:
    """
    Automated Daily Job: Reconciles internal ledger against Paystack Settlements.
    Implements a Dual-Threshold Model for NGN/USD accuracy.
    """
    def __init__(self, redis_client: Redis, paystack_key: str):
        self.redis = redis_client
        self.api_key = paystack_key
        self.headers = {"Authorization": f"Bearer {self.api_key}"}
        
        # Dual-Threshold Constants
        self.PER_TX_TOLERANCE = 1.0 # 1 Naira / 1 Cent
        self.AGGREGATE_TOLERANCE_ABS = 1000.0 # 1,000 Naira
        self.AGGREGATE_TOLERANCE_REL = 0.0001 # 0.01%

    def run_daily_reconcile(self, org_id: str):
        """
        Reconciles the previous day's volume.
        1. Fetch Paystack Settlements
        2. Fetch Internal Ledger
        3. Flag Discrepancies
        """
        # --- 1. Fetch Internal Commercial Truth ---
        ledger_data = self.redis.hgetall(f"ledger:{org_id}")
        internal_total = sum(json.loads(v)["amount_billed"] for v in ledger_data.values())

        # --- 2. Fetch Paystack Truth (Mocked for now) ---
        # paystack_settlement = requests.get("https://api.paystack.co/settlement", headers=self.headers)
        # paystack_total = ...
        
        # Dummy Paystack total for logic demonstration
        paystack_total = internal_total - 0.50 # Simulate a minor drift

        # --- 3. Threshold Analysis ---
        discrepancy = abs(internal_total - paystack_total)
        rel_diff = discrepancy / (internal_total or 1)
        
        is_anomaly = (discrepancy >= self.AGGREGATE_TOLERANCE_ABS or 
                     rel_diff >= self.AGGREGATE_TOLERANCE_REL)

        if is_anomaly:
            self.trigger_alert(org_id, discrepancy, rel_diff)
        
        return {
            "status": "ANOMALY_DETECTED" if is_anomaly else "RECONCILED",
            "internal_total": internal_total,
            "paystack_total": paystack_total,
            "discrepancy": round(discrepancy, 4)
        }

    def trigger_alert(self, org_id: str, diff: float, rel: float):
        """Dispatches an alert to the platform's Universal Webhook."""
        alert_payload = {
            "type": "BILLING_RECONCILIATION_FAILED",
            "org_id": org_id,
            "absolute_diff": diff,
            "relative_diff": f"{rel*100:.4f}%",
            "severity": "CRITICAL",
            "timestamp": datetime.datetime.utcnow().isoformat()
        }
        # dispatch_webhook(alert_payload)
        print(f"!!! CRITICAL BILLING ALERT: {alert_payload}")
