"""The web app and API, used the way people and other systems use them."""
import csv
import io

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from src.app import app

ROW = {"tenure": 3, "MonthlyCharges": 85, "Contract": "Month-to-month", "InternetService": "Fiber optic"}


def send(c, text, name="list.csv", url="/api/upload", **data):
    return c.post(url, files={"file": (name, text if isinstance(text, bytes) else text.encode())}, data=data)


# ---------- Sign-in ----------
@pytest.mark.parametrize("path", ["/api/overview", "/api/customers", "/api/customers/export", "/api/offers", "/api/offers/export",
                                  "/api/results", "/api/calls", "/api/customer/history?id=1", "/api/dashboard", "/api/past-customers", "/api/proof", "/api/customer?id=1", "/api/admin/model-checks", "/api/admin/model", "/api/admin/team", "/api/admin/settings", "/api/sample-file"])
def test_nothing_is_visible_without_signing_in(visitor, path):
    assert visitor.get(path).status_code == 401


def test_predict_needs_sign_in(visitor):
    assert visitor.post("/predict", json=ROW).status_code == 401


def test_setup_works_once(admin):
    assert admin.post("/api/setup", json={"username": "other", "password": "another-pass"}).status_code == 409


def test_setup_from_another_computer_needs_the_code():
    with TestClient(app, client=("203.0.113.9", 5000)) as c:
        assert c.get("/api/me").json()["needs_code"] is True
        assert c.post("/api/setup", json={"username": "boss", "password": "long-enough"}).status_code == 403


def test_repeated_wrong_passwords_are_blocked(admin):
    codes = [admin.post("/api/login", json={"username": "boss", "password": "wrong"}).status_code for _ in range(6)]
    assert codes == [401] * 5 + [429]


def test_staff_cannot_use_admin(admin):
    admin.post("/api/admin/team", json={"username": "asha", "password": "asha-password", "role": "staff"})
    with TestClient(app, client=("127.0.0.1", 5001)) as staff:
        assert staff.post("/api/login", json={"username": "asha", "password": "asha-password"}).status_code == 200
        assert staff.get("/api/overview").status_code == 200
        assert staff.get("/api/admin/team").status_code == 403
        member = next(u for u in admin.get("/api/admin/team").json()["users"] if u["username"] == "asha")
        admin.delete(f"/api/admin/team/{member['id']}")
        assert staff.get("/api/overview").status_code == 401


def test_sign_out_ends_the_session(admin):
    admin.post("/api/logout")
    assert admin.get("/api/overview").status_code == 401


def test_api_key_reaches_only_the_system_endpoints(admin):
    key = {"X-API-Key": admin.post("/api/admin/keys", json={"name": "CRM"}).json()["key"]}
    with TestClient(app) as system:
        r = system.post("/predict", json=ROW, headers=key)
        assert r.status_code == 200 and {"probability", "level", "reasons", "offers"} <= set(r.json())
        assert system.get("/api/offers", headers=key).status_code == 200
        assert system.get("/api/admin/team", headers=key).status_code == 401
        assert system.post("/predict", json=ROW, headers={"X-API-Key": "tp_wrong"}).status_code == 401


def test_testing_mode_needs_no_account(visitor, monkeypatch):
    monkeypatch.setenv("TELCOPULSE_LOGIN", "off")
    local = {"host": "localhost:8000"}
    me = visitor.get("/api/me", headers=local).json()
    assert me["state"] == "signed_in" and me["testing"] is True
    assert visitor.post("/api/upload/sample", headers=local).json()["customers"] == 1409
    assert visitor.get("/api/admin/model", headers=local).status_code == 200


@pytest.mark.parametrize("headers", [{"host": "evil.example"}, {"host": "localhost:8000", "origin": "https://evil.example"},
                                     {"host": "localhost:8000", "sec-fetch-site": "cross-site"},
                                     {"host": "localhost:8000", "x-forwarded-for": "203.0.113.9"}])
def test_testing_mode_ignores_other_websites(visitor, monkeypatch, headers):
    monkeypatch.setenv("TELCOPULSE_LOGIN", "off")
    assert visitor.post("/api/upload/sample", headers=headers).status_code == 401


def test_testing_mode_is_closed_to_other_computers(monkeypatch):
    monkeypatch.setenv("TELCOPULSE_LOGIN", "off")
    with TestClient(app, client=("203.0.113.9", 5000)) as c:
        assert c.get("/api/overview", headers={"host": "localhost:8000"}).status_code == 401


# ---------- Uploads ----------
def test_sample_upload_counts_add_up(loaded):
    o = loaded.get("/api/overview").json()
    assert o["customers"] == 1409 == sum(v["customers"] for v in o["levels"].values())
    assert o["notes"] == [] and len(o["top"]) == 5


def test_uploading_never_creates_offers(loaded):
    assert loaded.get("/api/offers").json()["total"] == 0


def test_unrelated_file_is_not_scored(admin):
    r = send(admin, "employee,salary\nann,50000\nbob,60000\n")
    assert r.status_code == 409 and set(r.json()["missing"]) == {"tenure", "MonthlyCharges", "Contract", "InternetService"}
    assert admin.get("/api/overview").json() == {"has_data": False}


def test_people_can_match_columns_themselves(admin):
    text = "Ref,Age,Rental,Term,Line\nA1,3,90,monthly,Fibre\nA2,40,50,24 months,ADSL\n"
    r = send(admin, text, mapping='{"tenure":"Age","MonthlyCharges":"Rental","Contract":"Term","InternetService":"Line"}')
    assert r.status_code == 200 and r.json()["customers"] == 2


def test_bad_rows_are_left_out_and_explained(admin):
    text = ("customerID,tenure,MonthlyCharges,Contract,InternetService,Churn\n1,5,70,Month-to-month,DSL,No\n1,6,70,One year,DSL,No\n"
            "2,abc,70,One year,DSL,No\n3,5,,One year,DSL,No\n4,5,70,Gold,DSL,No\n5,5,70,One year,Satellite,No\n6,5,70,One year,DSL,Yes\n")
    o = send(admin, text).json()
    skipped = [n for n in o["notes"] if n["type"] == "skipped"]
    assert o["customers"] == 1 and sum(n["count"] for n in skipped) == 6
    assert any('"Gold"' in n["text"] for n in skipped)


def test_excel_semicolons_and_money_symbols(admin):
    df = pd.DataFrame([{"Customer ID": "7", "Tenure Months": 4, "Monthly Bill": "$1,085.50", "Contract": "1 year", "Internet": "fiber"}])
    buf = io.BytesIO()
    df.to_excel(buf, index=False)
    assert send(admin, buf.getvalue(), "list.xlsx").status_code == 200
    assert admin.get("/api/customers?level=all").json()["customers"][0]["monthly"] == 1085.5
    assert send(admin, "tenure;MonthlyCharges;Contract;InternetService\n4;80;monthly;dsl\n").status_code == 200


@pytest.mark.parametrize("content", [b"", b"\x00\x01\x02\x03binary", b"\xd0\xcf\x11\xe0old excel", b"tenure,MonthlyCharges\n", b"PK\x03\x04broken"])
def test_unreadable_files_get_a_clear_message(admin, content):
    r = send(admin, content)
    assert r.status_code == 422 and len(r.json()["detail"]) > 20


def test_large_file_returns_every_row(admin):
    rows = "\n".join(f"{i},{i % 70},{20 + i % 90},Month-to-month,DSL" for i in range(3000))
    r = send(admin, "customerID,tenure,MonthlyCharges,Contract,InternetService\n" + rows, url="/predict/bulk").json()
    assert r["customers_scored"] == len(r["customers"]) == 3000


def test_unusual_bills_raise_a_warning(admin):
    text = "customerID,tenure,MonthlyCharges,Contract,InternetService\n" + "\n".join(f"{i},5,1499,Month-to-month,DSL" for i in range(10))
    assert any(n["type"] == "warning" for n in send(admin, text).json()["notes"])
    s = admin.get("/api/admin/settings").json()
    admin.put("/api/admin/settings", json={**s, "currency": "₹", "units_per_usd": 25})
    assert not any(n["type"] == "warning" for n in send(admin, text).json()["notes"])


# ---------- Customers and offers ----------
def test_levels_agree_with_the_prediction(loaded):
    for level, leaving in (("high", True), ("medium", True), ("low", False)):
        c = loaded.get(f"/api/customers?level={level}").json()["customers"][0]
        r = loaded.post("/predict", json={"tenure": c["tenure"], "MonthlyCharges": c["monthly"], **c["details"]}).json()
        assert r["level"] == level.upper() and r["will_likely_leave"] is leaving and abs(r["probability"] - c["prob"]) < 1e-3


def test_low_risk_customers_are_not_offered_discounts(loaded):
    for c in loaded.get("/api/customers?level=low").json()["customers"]:
        assert c["offers"][0]["key"] == "call"


def test_offer_from_approval_to_result(loaded):
    ids = [c["customer_id"] for c in loaded.get("/api/customers").json()["customers"][:3]]
    assert loaded.post("/api/offers", json={"customer_ids": ids}).json()["approved"] == 3
    assert loaded.post("/api/offers", json={"customer_ids": ids}).json() | {"offers": 0} == {"approved": 0, "skipped": 3, "offers": 0}
    offers = loaded.get("/api/offers").json()["offers"]
    for o, status in zip(offers, ("stayed", "left", "called")):
        assert loaded.patch(f"/api/offers/{o['id']}", json={"status": status}).json()["status"] == status
    r = loaded.get("/api/results").json()
    assert (r["total"], r["known"], r["stay_rate"]) == (3, 2, 0.5)
    assert loaded.delete(f"/api/offers/{offers[0]['id']}").status_code == 409


def test_search_treats_wildcards_as_text(loaded):
    assert loaded.get("/api/customers", params={"search": "%", "level": "all"}).json()["total"] == 0


def test_download_cannot_run_formulas(admin):
    send(admin, 'customerID,name,tenure,MonthlyCharges,Contract,InternetService\n1,"=HYPERLINK(""x"")",1,99,Month-to-month,Fiber optic\n')
    rows = list(csv.reader(io.StringIO(admin.get("/api/customers/export?level=all").text.lstrip("\ufeff"))))
    assert rows[1][1].startswith("'=")


# ---------- Dashboard ----------
def test_dashboard_matches_the_customer_list(loaded):
    d = loaded.get("/api/dashboard").json()
    o = loaded.get("/api/overview").json()
    assert d["customers"] == 1409 == sum(d["spread"])
    for dim, groups in d["groups"].items():
        assert sum(g["customers"] for g in groups) == 1409, dim
        assert sum(g["at_risk"] for g in groups) == d["at_risk"] == loaded.get("/api/customers").json()["total"]
    assert abs(d["expected_loss"] - o["levels"]["HIGH"]["expected_loss"] - o["levels"]["MEDIUM"]["expected_loss"]) < 1


def test_the_opening_scene_holds_every_customer_group(loaded):
    d = loaded.get("/api/dashboard").json()
    net = d["network"]
    assert sum(g["customers"] for g in net["groups"]) == 1409 and sum(g["at_risk"] for g in net["groups"]) == d["at_risk"]
    for g in net["groups"]:
        assert len(g["blocks"]) == -(-g["customers"] // net["per_block"]) and g["blocks"] == sorted(g["blocks"], reverse=True)
    # Choosing one group keeps the others on screen, and a filter with nobody in it is still a valid scene.
    assert loaded.get("/api/dashboard", params={"contract": "One year"}).json()["network"] == net
    send(loaded, "tenure,MonthlyCharges,Contract,InternetService\n70,20,2 years,no\n")
    assert loaded.get("/api/dashboard", params={"level": "HIGH"}).json()["network"]["groups"] == []


def test_a_plan_says_which_groups_it_calls(loaded):
    p = loaded.post("/api/plan", json={"calls": 120, "budget": 1e9, "acceptance_rate": 0.3, "call_cost": 2}).json()
    groups = {(g["contract"], g["internet"]): g["at_risk"] for g in loaded.get("/api/dashboard").json()["network"]["groups"]}
    assert sum(n for _, _, n in p["groups"]) == p["calls"] == 120
    assert all(n <= groups[(c, i)] for c, i, n in p["groups"])


def test_dashboard_filters(loaded):
    every = {g["name"]: g for g in loaded.get("/api/dashboard").json()["groups"]["contract"]}
    d = loaded.get("/api/dashboard", params={"contract": "One year"}).json()
    assert d["customers"] == every["One year"]["customers"] and d["at_risk"] == every["One year"]["at_risk"]
    assert {g["name"]: g for g in d["groups"]["contract"]} == every  # a graph keeps its other bars
    assert loaded.get("/api/dashboard", params={"contract": "One year", "level": "LOW"}).json()["at_risk"] == 0
    assert loaded.get("/api/dashboard", params={"contract": "Nope"}).status_code == 422


def test_dashboard_changes_with_a_new_list(loaded):
    send(loaded, "tenure,MonthlyCharges,Contract,InternetService\n1,99,monthly,fiber\n70,20,2 years,no\n")
    d = loaded.get("/api/dashboard").json()
    assert d["customers"] == 2 and d["is_sample"] is False


def test_past_customer_graphs_come_from_the_dataset(admin):
    p, df = admin.get("/api/past-customers").json(), pd.read_csv("data/telco_customers.csv")
    has = df[(df["InternetService"] != "No") & (df["TechSupport"] == "Yes")]
    support = next(s for s in p["services"] if s["name"] == "Tech support")
    assert support["with_rate"] == round((has["Churn"] == "Yes").mean(), 4)
    for curve in p["still_here"].values():
        assert curve[0] == 100 and all(a >= b for a, b in zip(curve, curve[1:]))


def test_trend_uses_only_your_own_lists(loaded):
    assert len(loaded.get("/api/dashboard").json()["history"]) == 1
    row = "tenure,MonthlyCharges,Contract,InternetService\n1,99,monthly,fiber\n"
    send(loaded, row, "January.csv")
    send(loaded, row + "70,20,2 years,no\n", "February.csv")
    h = loaded.get("/api/dashboard").json()["history"]
    assert [(x["filename"], x["customers"], x["at_risk"]) for x in h] == [("January.csv", 1, 1), ("February.csv", 2, 1)]


def test_plan_respects_the_limits_and_can_be_approved(loaded):
    body = {"calls": 40, "budget": 800, "acceptance_rate": 0.3, "call_cost": 2}
    p = loaded.post("/api/plan", json=body).json()
    assert 0 < p["calls"] <= 40 and p["offer_spend"] <= 800 and p["expected_value"] > 0
    assert sum(o["customers"] for o in p["offers"]) == p["calls"]
    assert loaded.post("/api/plan/approve", json=body).json() == {"approved": p["calls"], "skipped": 0, "held_back": 0}
    after = loaded.post("/api/plan", json=body).json()
    assert after["candidates"] == p["candidates"] - p["calls"]


def test_plan_stops_when_calls_cost_too_much(loaded):
    p = loaded.post("/api/plan", json={"calls": 500, "budget": 1e9, "call_cost": 100000}).json()
    assert p["calls"] == 0 and p["first"] == []
    assert loaded.post("/api/plan", json={"calls": 5, "budget": 0}).json()["calls"] == 0


def test_model_checks_agree_with_the_reported_results(loaded):
    k, m = loaded.get("/api/admin/model-checks").json(), loaded.get("/api/admin/model").json()
    assert k["customers"] == 1409 and all(r["caught"] + r["missed"] == k["left"] for r in k["cutoffs"])
    used = next(r for r in k["cutoffs"] if r["cut"] == k["in_use"])
    assert abs(used["recall"] - m["metrics"]["recall"]) < 0.02
    assert k["groups"][0]["customers"] + k["groups"][1]["customers"] == 1409


def test_testing_mode_opens_with_sample_customers(monkeypatch):
    monkeypatch.setenv("TELCOPULSE_LOGIN", "off")
    with TestClient(app, client=("127.0.0.1", 5000)) as c:
        assert c.get("/api/dashboard", headers={"host": "localhost:8000"}).json()["is_sample"] is True


# ---------- Predictions ----------
@pytest.mark.parametrize("change", [{"tenure": -5}, {"Contract": "Forever"}, {"MonthlyCharges": 0}, {"tenure": None}])
def test_bad_details_are_refused(admin, change):
    assert admin.post("/predict", json={**ROW, **change}).status_code == 422


def test_what_if_uses_the_model(admin):
    r = admin.post("/api/what-if", json={**ROW, "proposed_contract": "One year", "discount_monthly": 10}).json()
    same = admin.post("/predict", json={**ROW, "Contract": "One year", "MonthlyCharges": 75}).json()
    assert r["risk_after"] == same["probability"] < r["risk_before"]


def test_admin_page_shows_measured_numbers(loaded):
    m = loaded.get("/api/admin/model").json()
    assert m["test_rows"] == 1409 and m["drift"]["customers"] == 1409 and len(m["leaderboard"]) == 4


def test_pages_and_health(visitor):
    assert visitor.get("/health").json()["status"] == "ok"
    for path in ("/", "/customers", "/planner", "/check", "/analytics", "/proof", "/results", "/report", "/model", "/monitoring", "/admin"):
        r = visitor.get(path)
        assert r.status_code == 200 and "Content-Security-Policy" in r.headers
    assert "https://" not in visitor.get("/").text + visitor.get("/static/app.css").text


# ---------- Call queue ----------
def approve_top(c, n=3):
    ids = [x["customer_id"] for x in c.get("/api/customers").json()["customers"][:n]]
    c.post("/api/offers", json={"customer_ids": ids})
    return ids


def queue(c, today="2030-01-10"):
    return c.get("/api/calls", params={"today": today}).json()


def call(c, offer, result, **more):
    return c.post(f"/api/offers/{offer['id']}/calls", json={"result": result, "attempts_seen": offer["attempts"], **more})


def test_queue_puts_promised_call_backs_first(loaded):
    ids = approve_top(loaded)
    q = queue(loaded)
    assert [o["customer_id"] for o in q["ready"]] == ids and q["counts"]["ready"] == 3
    assert q["ready"][0]["customer"]["reasons"]["up"]
    assert call(loaded, q["ready"][2], "thinking", call_back_on="2030-01-12", note="Asking her husband").status_code == 200
    q = queue(loaded)
    assert (q["counts"]["ready"], q["counts"]["later"], q["counts"]["done_today"]) == (2, 1, 1)
    q = queue(loaded, "2030-01-12")
    assert q["ready"][0]["customer_id"] == ids[2] and q["counts"]["call_backs_due"] == 1
    assert q["ready"][0]["history"][0]["note"] == "Asking her husband"


def test_no_answer_keeps_the_customer_to_call(loaded):
    approve_top(loaded, 1)
    call(loaded, queue(loaded)["ready"][0], "no_answer", call_back_on="2030-01-11")
    assert queue(loaded)["counts"]["ready"] == 0
    o = queue(loaded, "2030-01-11")["ready"][0]
    assert (o["status"], o["attempts"]) == ("to_call", 1)


def test_every_open_offer_is_in_the_queue_or_later(loaded):
    approve_top(loaded, 3)
    loaded.patch(f"/api/offers/{queue(loaded)['ready'][0]['id']}", json={"status": "called"})
    q = queue(loaded)
    assert (len(q["ready"]), len(q["later"])) == (2, 1)


def test_call_results_reach_the_results_page(loaded):
    approve_top(loaded, 3)
    a, b, c = queue(loaded)["ready"]
    call(loaded, a, "stayed")
    call(loaded, b, "left", left_reason="Price", note="Rival is cheaper")
    r = loaded.get("/api/results").json()
    assert r["known"] == 2 and r["left_reasons"] == [{"name": "Price", "customers": 1}]
    assert sum(o["stayed"] for o in r["by_offer"]) == 1 and sum(o["known"] for o in r["by_offer"]) == 2
    events = loaded.get("/api/customer/history", params={"id": b["customer_id"]}).json()["events"]
    assert [e["kind"] for e in events] == ["left", "approved"] and events[0]["note"] == "Price; Rival is cheaper"


def test_a_call_can_be_undone(loaded):
    approve_top(loaded, 1)
    o = queue(loaded)["ready"][0]
    event = call(loaded, o, "left", left_reason="Price").json()["event_id"]
    assert loaded.delete(f"/api/offers/{o['id']}/calls/{event}").status_code == 200
    again = queue(loaded)["ready"][0]
    assert (again["status"], again["attempts"], again["left_reason"]) == ("to_call", 0, None)
    assert loaded.delete(f"/api/offers/{o['id']}/calls/{event}").status_code == 409


def test_two_people_cannot_record_the_same_call(loaded):
    approve_top(loaded, 1)
    o = queue(loaded)["ready"][0]
    assert call(loaded, o, "no_answer").status_code == 200
    assert call(loaded, o, "no_answer").status_code == 409
    o = queue(loaded)["ready"][0]
    call(loaded, o, "stayed")
    assert loaded.post(f"/api/offers/{o['id']}/calls", json={"result": "left"}).status_code == 409


@pytest.mark.parametrize("body", [{"result": "thinking"}, {"result": "maybe"}, {"result": "left", "left_reason": "Nope"},
                                  {"result": "no_answer", "call_back_on": "soon"}])
def test_bad_call_results_are_refused(loaded, body):
    approve_top(loaded, 1)
    assert loaded.post(f"/api/offers/{queue(loaded)['ready'][0]['id']}/calls", json=body).status_code == 422


def test_queue_needs_sign_in(visitor):
    assert visitor.get("/api/calls").status_code == 401 and visitor.get("/api/changes").status_code == 401
    assert visitor.post("/api/offers/1/calls", json={"result": "stayed"}).status_code == 401


# ---------- What changed between two lists ----------
HEAD = "customerID,tenure,MonthlyCharges,Contract,InternetService\n"
SAFE, RISKY = "70,20,Two year,No\n", "1,99,Month-to-month,Fiber optic\n"


def test_changes_between_two_lists(loaded):
    assert loaded.get("/api/changes").json() == {"available": False, "why": "sample"}
    send(loaded, HEAD + "A," + SAFE + "B," + RISKY + "C," + RISKY + "D," + SAFE, "January.csv")
    assert loaded.get("/api/changes").json()["why"] == "first_list"
    loaded.post("/api/upload/sample")  # Looking at the sample in between does not break the comparison.
    send(loaded, HEAD + "A," + RISKY + "B," + SAFE + "D," + SAFE + "E," + SAFE, "February.csv")
    x = loaded.get("/api/changes").json()
    assert (x["moved_up"], x["moved_down"], x["joined"], x["gone"], x["gone_flagged"]) == (1, 1, 1, 1, 1)
    assert x["previous_file"] == "January.csv" and x["gone_yearly"] == 99 * 12
    assert [c["customer_id"] for c in loaded.get("/api/customers?show=moved_up").json()["customers"]] == ["A"]
    assert loaded.get("/api/customers/export?show=moved_up").text.count("\n") == 2


def test_lists_without_ids_are_not_compared(loaded):
    for name in ("January.csv", "February.csv"):
        send(loaded, HEAD.replace("customerID,", "") + SAFE + RISKY, name)
    assert loaded.get("/api/changes").json()["why"] == "no_shared_ids"
    assert loaded.get("/api/customers?show=moved_up").json()["total"] == 0


def test_an_older_database_is_upgraded(loaded):
    """People who used an earlier version keep their offers."""
    from src import store
    approve_top(loaded, 2)
    with store.db() as con:
        con.executescript("DROP TABLE offer_events; DROP TABLE scores; ALTER TABLE offers DROP COLUMN attempts; "
                          "ALTER TABLE offers DROP COLUMN call_back_on; ALTER TABLE offers DROP COLUMN left_reason;")
    store.init()
    q = queue(loaded)
    assert q["counts"]["ready"] == 2 and call(loaded, q["ready"][0], "stayed").status_code == 200


# ---------- Public demo ----------
@pytest.fixture
def demo_site(monkeypatch):
    monkeypatch.setenv("TELCOPULSE_DEMO", "on")
    with TestClient(app, client=("203.0.113.9", 5000)) as c:
        yield c


def test_demo_visitors_do_not_see_each_other(demo_site):
    from src import store
    me = demo_site.get("/api/me").json()
    assert me["state"] == "signed_in" and me["demo"] is True
    approve_top(demo_site, 3)
    call(demo_site, queue(demo_site)["ready"][0], "stayed", note="Mine only")
    assert demo_site.get("/api/results").json()["total"] == 3
    other = TestClient(app, client=("203.0.113.10", 5000))
    other.get("/api/me")
    assert other.get("/api/results").json()["total"] == 0 and other.get("/api/dashboard").json()["customers"] == 1409
    with store.db() as con:
        assert con.execute("SELECT COUNT(*) FROM offers").fetchone()[0] == 0


@pytest.mark.parametrize("method,path", [("post", "/api/upload"), ("post", "/api/upload/sample"), ("post", "/predict/bulk"), ("post", "/api/admin/retrain"),
                                         ("put", "/api/admin/settings"), ("post", "/api/admin/keys"), ("post", "/api/admin/team"), ("post", "/api/setup"),
                                         ("delete", "/api/admin/keys/1"), ("post", "/api/offers/../upload")])
def test_demo_blocks_uploads_and_settings(demo_site, method, path):
    demo_site.get("/api/me")
    assert demo_site.request(method, path).status_code == 403


def test_demo_needs_a_session_to_change_anything(demo_site):
    assert demo_site.post("/api/offers", json={"customer_ids": ["x"]}).status_code == 409
    demo_site.cookies.set("telcopulse_demo", "../../etc/passwd")
    assert demo_site.post("/api/offers", json={"customer_ids": ["x"]}).status_code == 409
    assert demo_site.post("/predict", json=ROW).status_code == 200


def test_demo_removes_the_oldest_visitor(demo_site, monkeypatch):
    from src import demo
    monkeypatch.setattr(demo, "MAX_VISITORS", 2)
    people = [TestClient(app) for _ in range(3)]
    for p in people:
        p.get("/api/me")
    assert people[0].post("/api/offers", json={"customer_ids": ["x"]}).status_code == 409
    assert people[2].post("/api/offers", json={"customer_ids": ["x"]}).status_code == 200


def test_demo_is_off_by_default(visitor):
    assert visitor.get("/api/me").json()["state"] == "setup"


# ---------- Data ----------
def test_backup_is_a_complete_copy_without_sessions(loaded, tmp_path):
    import sqlite3
    approve_top(loaded, 2)
    r = loaded.get("/api/admin/backup")
    assert r.status_code == 200 and "telcopulse-backup-" in r.headers["content-disposition"]
    (tmp_path / "b.db").write_bytes(r.content)
    con = sqlite3.connect(tmp_path / "b.db")
    count = lambda t: con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]  # noqa: E731
    assert (count("customers"), count("offers"), count("users"), count("sessions")) == (1409, 2, 1, 0)
    assert con.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    con.close()
    assert loaded.get("/api/overview").status_code == 200  # Still signed in.


def test_erasing_a_customer_removes_every_trace(admin):
    from src import config
    send(admin, "customerID,name,tenure,MonthlyCharges,Contract,InternetService\nA9,Zebediah Unique,1,99,monthly,fiber\nB1,Other,70,20,2 years,no\n")
    approve_top(admin, 1)
    call(admin, queue(admin)["ready"][0], "stayed", note="Secretnote")
    admin.get("/api/dashboard")
    assert admin.delete("/api/customer", params={"id": "A9"}).status_code == 200
    assert admin.get("/api/dashboard").json()["customers"] == 1 and admin.get("/api/results").json()["total"] == 0
    raw = open(config.DB_PATH, "rb").read()
    assert b"Zebediah" not in raw and b"Secretnote" not in raw
    assert admin.delete("/api/customer", params={"id": "A9"}).status_code == 404
    assert admin.delete("/api/customer", params={"id": "B1"}).status_code == 200
    assert admin.get("/api/dashboard").json() == {"has_data": False}


def test_only_admins_reach_the_data(visitor, demo_site):
    demo_site.get("/api/me")
    assert demo_site.get("/api/admin/backup").status_code == 403 and demo_site.delete("/api/customer?id=1").status_code == 403


def test_data_page_needs_sign_in(visitor):
    assert visitor.get("/api/admin/backup").status_code == 401 and visitor.get("/api/admin/data").status_code == 401
    assert visitor.delete("/api/customer?id=1").status_code == 401


# ---------- Company trends ----------
def test_trends_add_up(loaded):
    d = loaded.get("/api/trends").json()
    assert d["customers"] == 1409 == sum(r[3] for r in d["flow"]) == sum(d["joined"]["customers"])
    assert abs(sum(r[4] for r in d["flow"]) - d["income"] * 12) < 1 and d["lists"] == []
    fibre = d["services"][0]
    assert fibre["customers"] == sum(r[3] for r in d["flow"] if r[1] == "Fiber optic") and fibre["risk"] > fibre["others_risk"]
    for group in zip(*d["joined"]["contract"].values()):
        assert abs(sum(group) - 100) < 0.3


def test_trends_follow_each_list(loaded):
    row = "{},70,20,Two year,No,No\n"
    head = "customerID,tenure,MonthlyCharges,Contract,InternetService,TechSupport\n"
    send(loaded, head + "A,1,99,Month-to-month,Fiber optic,No\n" + row.format("B"), "January.csv")
    send(loaded, head + "A,2,99,One year,Fiber optic,Yes\n" + row.format("B") + row.format("C"), "February.csv")
    d = loaded.get("/api/trends").json()
    assert [(x["filename"], x["customers"], x["uses"]["1 or 2 year contract"]) for x in d["lists"]] == [("January.csv", 2, 0.5), ("February.csv", 3, 1.0)]
    assert d["services"][0]["risk"] is None  # One customer is too few for an average.
    assert d["joined"]["extras"]["Tech support"] == [None] * 7


def test_trends_after_an_upgrade_and_when_empty(admin, visitor):
    from src import store
    assert admin.get("/api/trends").json() == {"has_data": False}
    send(admin, "customerID,tenure,MonthlyCharges,Contract,InternetService\nA,1,99,monthly,fiber\n", "Old.csv")
    with store.db() as con:
        con.execute("DELETE FROM service_stats")
    assert [x["filename"] for x in admin.get("/api/trends").json()["lists"]] == ["Old.csv"]
