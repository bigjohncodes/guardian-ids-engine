import pytest
import fakeredis
from engine.billing.meter import BillingMeter
from engine.billing.ledger import LedgerManager

@pytest.fixture
def mock_redis():
    """Provides a fresh in-memory Redis instance for each test."""
    return fakeredis.FakeRedis(decode_responses=True)

@pytest.fixture
def billing_meter(mock_redis):
    return BillingMeter(mock_redis)

@pytest.fixture
def ledger_manager(mock_redis):
    return LedgerManager(mock_redis)

@pytest.fixture
def org_api_key():
    return "test_api_key"
