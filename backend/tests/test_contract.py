from collections.abc import Iterator

import pytest
from fastapi.routing import APIRoute, iter_route_contexts
from fastapi.testclient import TestClient

from assets_and_funds.auth import current_user
from assets_and_funds.main import app, create_app

client = TestClient(app, base_url="http://localhost", raise_server_exceptions=False)


@pytest.fixture(autouse=True)
def signed_in() -> Iterator[None]:
    """Most tests are about the contract, not about who calls: skip the session lookup."""
    app.dependency_overrides[current_user] = lambda: "user"
    yield
    app.dependency_overrides.clear()


@pytest.fixture
def db_client(database: None) -> TestClient:
    """A client on a fresh app bound to the empty test database."""
    fresh = create_app()
    fresh.dependency_overrides[current_user] = lambda: "user"
    return TestClient(fresh, base_url="http://localhost", raise_server_exceptions=False)


SESSION = "/connections/{connection_id}/session"
PERSONAL = "/profile/personal"
VALUE = "/profile/values/{key}"
SIMULATION = "/simulation"
# The only writes, all of A&F's own state: none reaches a provider.
WRITES = {(SESSION, "post"), (PERSONAL, "put"), (VALUE, "put"), (VALUE, "delete")}
# Not GET only so private inputs travel in the body: they compute and store nothing.
COMPUTATIONS = {(SIMULATION, "post")}
EXPECTED = {
    "/summary", "/net-worth/history", "/positions", "/accounts", "/movements", "/orders",
    "/withholdings", "/realized-gains", "/xray", "/xray/report", "/documents",
    "/documents/{document_id}/file", "/instruments/{isin}/prices", "/connections",
    "/notifications", "/callbacks/psd2",
    "/profile", "/profile/income", "/profile/expenses", "/health", SESSION, PERSONAL, VALUE,
    SIMULATION,
}  # fmt: skip
EMPTY_OK = sorted(
    EXPECTED
    - {
        "/xray/report",
        "/documents/{document_id}/file",
        "/instruments/{isin}/prices",
        "/callbacks/psd2",
        SESSION,
        PERSONAL,
        VALUE,
        SIMULATION,
    }
)


def test_only_the_allowed_routes_write() -> None:
    # Included routers are nested in ``app.routes``; this also sees routes hidden from OpenAPI.
    declared = {
        (route.path, method.lower())
        for route in iter_route_contexts(app.routes)
        if isinstance(route.original_route, APIRoute)
        for method in route.methods or ()
        if method != "GET"
    }
    documented = {
        (path, method)
        for path, ops in app.openapi()["paths"].items()
        for method in ops
        if method != "get"
    }
    assert declared == documented == WRITES | COMPUTATIONS


def test_every_screen_endpoint_exists_and_nothing_else() -> None:
    assert set(app.openapi()["paths"]) == EXPECTED


def test_every_operation_has_an_id_and_a_tag() -> None:
    for ops in app.openapi()["paths"].values():
        for method, op in ops.items():
            assert op["operationId"].startswith(f"{method}_")
            assert op["tags"]
            assert op["description"]


@pytest.mark.parametrize("path", EMPTY_OK)
def test_empty_responses_are_valid(path: str, db_client: TestClient) -> None:
    response = db_client.get(path)
    assert response.status_code == 200, response.text


def test_lists_are_paged(db_client: TestClient) -> None:
    body = db_client.get("/positions?page=2&page_size=10").json()
    assert (body["items"], body["page"], body["page_size"], body["total"]) == ([], 2, 10, 0)


@pytest.mark.parametrize(
    ("path", "status", "code"),
    [
        ("/positions?page=0", 422, "invalid-filter"),
        ("/positions?page_size=999", 422, "invalid-filter"),
        ("/positions?unknown=1", 422, "invalid-filter"),
        ("/orders?status=bogus", 422, "invalid-filter"),
        ("/xray/report", 404, "not-found"),
        ("/no-such-route", 404, "not-found"),
        ("/callbacks/psd2?state=a&code=b", 400, "invalid-state"),
    ],
)
def test_errors_are_problem_documents(path: str, status: int, code: str) -> None:
    response = client.get(path)
    assert response.status_code == status
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == code


def test_unknown_document_is_a_problem_document(db_client: TestClient) -> None:
    response = db_client.get("/documents/x/file")
    assert (response.status_code, response.json()["code"]) == (404, "not-found")


def test_from_filter_is_named_from(db_client: TestClient) -> None:
    names = {p["name"] for p in app.openapi()["paths"]["/movements"]["get"]["parameters"]}
    assert {"from", "to", "q", "sort", "page", "page_size", "provider", "account"} <= names
    assert db_client.get("/movements?from=2026-01-01&to=2026-12-31").status_code == 200


PRIVATE = sorted(EXPECTED - {"/health", "/callbacks/psd2"})


@pytest.mark.parametrize("path", PRIVATE)
def test_private_routes_need_a_session(path: str) -> None:
    app.dependency_overrides.clear()
    url = path.replace("{document_id}", "x").replace("{connection_id}", "x")
    url = url.replace("{key}", "base-salary")
    for method in app.openapi()["paths"][path]:
        response = client.request(method, url, json={"token": "t"} if path == SESSION else {})
        assert (response.status_code, response.json()["code"]) == (401, "unauthenticated"), method


def test_health_and_callback_stay_public() -> None:
    app.dependency_overrides.clear()
    assert client.get("/callbacks/psd2?state=a&code=b").status_code == 400


def test_post_is_refused() -> None:
    assert client.post("/summary").status_code == 405
