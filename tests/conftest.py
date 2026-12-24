"""Every test uses a temporary database, so running tests never touches real data."""
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ["TELCOPULSE_DB"] = os.path.join(tempfile.mkdtemp(), "test.db")
os.environ["TELCOPULSE_LOGIN"] = "on"
os.environ.pop("TELCOPULSE_ADMIN_USER", None)
os.environ.pop("TELCOPULSE_ADMIN_PASSWORD", None)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from src import auth, config, store  # noqa: E402
from src.app import app  # noqa: E402

PASSWORD = "a-test-password"


@pytest.fixture(autouse=True)
def fresh_database():
    if os.path.exists(config.DB_PATH):
        os.remove(config.DB_PATH)
    store.init()
    auth._failed.clear()


@pytest.fixture
def visitor():
    with TestClient(app, client=("127.0.0.1", 5000)) as c:
        yield c


@pytest.fixture
def admin(visitor):
    assert visitor.post("/api/setup", json={"username": "boss", "password": PASSWORD}).status_code == 200
    return visitor


@pytest.fixture
def loaded(admin):
    assert admin.post("/api/upload/sample").status_code == 200
    return admin
