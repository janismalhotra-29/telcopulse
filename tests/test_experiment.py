"""The control group: fair groups, one honest count, and no claim that luck could explain."""
import pytest

from src import experiment
from tests.test_app import send

HEAD = "customerID,tenure,MonthlyCharges,Contract,InternetService\n"
PLAN = {"calls": 100, "budget": 1e6, "acceptance_rate": 0.3, "call_cost": 0}


def people(ids):
    return HEAD + "".join(f"{i},2,95,Month-to-month,Fiber optic\n" for i in ids)


@pytest.fixture
def campaign(admin):
    send(admin, people(f"C{i}" for i in range(100)), "January.csv")
    r = admin.post("/api/plan/approve", json={**PLAN, "control_group": True}).json()
    assert r == {"approved": 80, "skipped": 0, "held_back": 20}
    held = {c["customer_id"] for p in (1, 2, 3) for c in admin.get(f"/api/customers?show=held&page={p}").json()["customers"]}
    assert len(held) == 20
    return admin, held


def test_left_out_customers_cannot_be_called(campaign):
    c, held = campaign
    one = next(iter(held))
    assert c.post("/api/offers", json={"customer_ids": [one]}).status_code == 409
    assert c.post("/api/offers", json={"customer_ids": list(held)}).json()["approved"] == 0
    assert c.post("/api/plan", json=PLAN).json()["candidates"] == 0
    assert c.get("/api/customers?show=new").json()["total"] == 0
    assert not held & {x["customer_id"] for x in c.get("/api/dashboard").json()["top"]}


def test_the_next_list_gives_the_answer_once(campaign):
    c, held = campaign
    called = [f"C{i}" for i in range(100) if f"C{i}" not in held]
    c.post("/api/upload/sample")  # The sample says nothing about this campaign.
    send(c, people(f"X{i}" for i in range(50)), "Other city.csv")  # Neither does a list of other people.
    assert c.get("/api/results").json()["experiment"]["finished"] is None
    send(c, people(called[:76] + sorted(held)[:10]), "February.csv")
    f = c.get("/api/results").json()["experiment"]["finished"]
    assert (f["called"], f["called_stayed"], f["held"], f["held_stayed"]) == (80, 76, 20, 10)
    assert f["difference"] == 0.45 and f["low"] > 0 and f["verdict"] == "works" and f["extra_kept"] == 36
    send(c, people(called), "March.csv")  # Later lists do not rewrite the result.
    assert c.get("/api/results").json()["experiment"]["finished"] == f


def test_a_test_can_be_ended(campaign):
    c, held = campaign
    test = c.get("/api/results").json()["experiment"]["running"][0]
    assert c.delete(f"/api/experiments/{test['id']}").status_code == 200
    assert c.post("/api/offers", json={"customer_ids": list(held)}).json()["approved"] == 20
    assert c.delete(f"/api/experiments/{test['id']}").status_code == 409


def test_small_plans_and_lists_without_ids_are_refused(admin):
    send(admin, people(f"C{i}" for i in range(5)))
    assert admin.post("/api/plan/approve", json={**PLAN, "control_group": True}).status_code == 422
    send(admin, HEAD.replace("customerID,", "") + "2,95,Month-to-month,Fiber optic\n" * 20)
    assert admin.post("/api/plan/approve", json={**PLAN, "control_group": True}).status_code == 422
    assert admin.get("/api/results").json()["total"] == 0


def test_range_matches_the_published_example():
    # Newcombe (1998), method 10: 56/70 against 48/80 gives 0.2 with a range of 0.0524 to 0.3339.
    assert experiment.difference(56, 70, 48, 80) == pytest.approx((0.2, 0.0524, 0.3339), abs=1e-4)


def test_offers_that_do_nothing_are_rarely_called_a_success():
    """2,000 made-up campaigns where the offer has no effect: a false "works" should happen in about 1 of 40."""
    import random
    r = random.Random(1)
    draw = lambda n: sum(r.random() < 0.7 for _ in range(n))  # noqa: E731
    wrong = sum(experiment.difference(draw(160), 160, draw(40), 40)[1] > 0 for _ in range(2000))
    assert wrong / 2000 < 0.04
