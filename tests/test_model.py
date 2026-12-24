"""The model, its explanations, offers, monitoring and retraining."""
import shutil

import numpy as np
import pandas as pd
import pytest

from src import config, service
from src.drift import detect_drift
from src.explain import contributions
from src.ingest import FileProblem
from src.pipeline import load_training_data, score_metrics, threshold_for_recall
from src.prescriptive import estimate_savings, price_offers
from src.retrain import retrain
from src.train import split

BASE = {"tenure": 6, "MonthlyCharges": 85.0, "Contract": "Month-to-month", "InternetService": "Fiber optic",
        "TechSupport": "No", "OnlineSecurity": "No", "PaymentMethod": "Electronic check"}
S = {"currency": "$", "units_per_usd": 1.0}


@pytest.fixture(scope="module")
def data():
    return load_training_data(config.DATA_PATH)


def test_trained_on_the_full_dataset(data):
    assert len(data[0]) == 7043 and data[1].sum() == 1869


def test_saved_metrics_match_the_real_holdout(data):
    a = service.model()
    _, X_te, _, y_te = split(*data)
    assert score_metrics(y_te, a["pipeline"].predict_proba(X_te)[:, 1], a["decision_threshold"]) == a["metrics"]
    assert a["metrics"]["roc_auc"] > 0.82


def test_sample_file_holds_only_unseen_customers(data):
    X_tr, X_te, _, _ = split(*data)
    ids = pd.read_csv(config.DATA_PATH)["customerID"]
    sample = set(pd.read_csv(config.SAMPLE_PATH)["customerID"])
    assert sample == set(ids[X_te.index]) and not sample & set(ids[X_tr.index])


@pytest.mark.parametrize("field,safer", [("Contract", "Two year"), ("TechSupport", "Yes"), ("InternetService", "DSL")])
def test_plan_details_change_the_prediction(field, safer):
    assert service.probability({**BASE, field: safer}, S) < service.probability(BASE, S)


def test_discount_never_raises_risk_and_loyalty_never_raises_risk():
    by_bill = [service.probability({**BASE, "MonthlyCharges": b}, S) for b in range(20, 121, 5)]
    by_tenure = [service.probability({**BASE, "tenure": t}, S) for t in range(0, 73, 3)]
    assert np.all(np.diff(by_bill) >= -1e-9) and np.all(np.diff(by_tenure) <= 1e-9)


def test_explanations_add_up_to_the_prediction():
    a = service.model()
    X = pd.DataFrame([BASE, {**BASE, "Contract": "Two year", "tenure": 60}])
    p = a["pipeline"].predict_proba(X)[:, 1]
    gap = np.log(p / (1 - p)) - contributions(a, X).sum(axis=1)
    assert abs(gap[0] - gap[1]) < 1e-3


def test_threshold_reaches_target_recall():
    y, p = np.array([1, 0, 1, 1, 0, 1, 0, 1]), np.array([.85, .2, .7, .6, .15, .9, .4, .65])
    assert ((p >= threshold_for_recall(y, p)) & (y == 1)).sum() / y.sum() >= 0.75


def test_offers_fit_the_customer():
    X = pd.DataFrame([BASE, {**BASE, "Contract": "Two year", "InternetService": "No", "TechSupport": "No internet service",
                             "OnlineSecurity": "No internet service"}])
    p = service.model()["pipeline"].predict_proba(X)[:, 1]
    first, second = price_offers(service.model()["pipeline"], X, X["MonthlyCharges"] * 12, p, {})
    assert first[0]["key"].startswith("contract_1yr") and first[0]["risk_after"] < p[0]
    assert [o["key"] for o in second] == ["call"]


def test_savings_can_be_negative():
    m = service.model()["metrics"]
    assert estimate_savings(m, offer_cost=10)["net_gain"] > 0 > estimate_savings(m, offer_cost=5000)["net_gain"]


def test_drift_is_quiet_on_similar_customers_and_loud_on_different_ones():
    base = service.model()["baseline"]
    same = pd.read_csv(config.SAMPLE_PATH)
    assert detect_drift(same, base)["drift_detected"] is False
    report = detect_drift(same.assign(tenure=2, MonthlyCharges=same["MonthlyCharges"] * 3), base)
    assert report["drift_detected"] and "Monthly bill" in report["drifted_features"]
    assert detect_drift(same.head(20), base)["enough_customers"] is False


@pytest.fixture
def paths(tmp_path):
    shutil.copy(config.MODEL_PATH, tmp_path / "m.pkl")
    return {"model_path": str(tmp_path / "m.pkl"), "history_path": str(tmp_path / "h.json"), "benchmark_path": str(tmp_path / "b.json"),
            "shap_path": str(tmp_path / "s.json"), "track": False, "algorithms": ["Logistic Regression"]}


def test_retraining_keeps_a_better_model(paths):
    r = retrain(pd.read_csv(config.DATA_PATH, dtype=str), "same", **paths)
    assert r["promoted"] is False and r["candidate_metrics"] and r["production_metrics"]


def test_retraining_promotes_when_customers_behave_differently(paths, tmp_path):
    df = pd.read_csv(config.DATA_PATH, dtype=str)
    df["Churn"] = np.where(df["Contract"] == "Two year", "Yes", "No")
    assert retrain(df, "changed", **paths)["promoted"] is True
    assert (tmp_path / "m.previous.pkl").exists()


def test_retraining_refuses_a_tiny_file(paths):
    with pytest.raises(FileProblem, match="at least 500"):
        retrain(pd.read_csv(config.DATA_PATH, dtype=str).head(25), "tiny", **paths)
