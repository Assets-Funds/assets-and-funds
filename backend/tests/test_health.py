import pytest
from fastapi.testclient import TestClient

from assets_and_funds.main import app

client = TestClient(app, base_url="http://localhost")


def test_health_ok() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_unknown_host_is_rejected() -> None:
    assert client.get("/health", headers={"Host": "evil.example"}).status_code == 400


@pytest.mark.usefixtures("database")
def test_health_reports_a_reachable_database() -> None:
    from assets_and_funds.main import create_app

    body = TestClient(create_app(), base_url="http://localhost").get("/health").json()
    assert body["database"] == "ok"
