import pytest
from engine.forensics.ela import ELAProcessor
from engine.billing.ledger import LedgerManager

def test_ledger_fingerprinting_integrity(ledger_manager, org_api_key):
    """
    Verifies that the same payload ALWAYS produces the same SHA256 fingerprint.
    """
    payload_1 = {"name": "John Doe", "id": "123", "fraud_score": 0.05}
    payload_2 = {"fraud_score": 0.05, "name": "John Doe", "id": "123"} # Reordered keys
    
    hash_1 = ledger_manager.create_audit_fingerprint(payload_1)
    hash_2 = ledger_manager.create_audit_fingerprint(payload_2)
    
    assert hash_1 == hash_2
    assert len(hash_1) == 64 # SHA256 length

def test_ledger_reconciliation_queue(ledger_manager, org_api_key):
    """
    Verifies that we can fetch unreconciled ledger entries.
    """
    payload = {"match_score": 0.992}
    ledger_manager.record_entry(org_api_key, "sess_ledger_1", payload, 0.50)
    
    unreconciled = ledger_manager.get_ledger_for_reconciliation(org_api_key)
    
    assert "sess_ledger_1" in unreconciled
    assert unreconciled["sess_ledger_1"]["amount_billed"] == 0.50

def test_forensics_ela_basic(org_api_key):
    """
    Verifies the ELA processor can generate a valid audit log structure.
    """
    ela = ELAProcessor()
    # Mock analysis result
    analysis = {"is_tampered": False, "score": 0.02}
    
    audit_log = ela.generate_audit_log("sess_ela_int", analysis)
    
    assert audit_log["session_id"] == "sess_ela_int"
    assert "compliance_status" in audit_log
    assert audit_log["compliance_status"] == "NDPR_COMPLIANT"
