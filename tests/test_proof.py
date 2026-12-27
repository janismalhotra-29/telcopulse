"""The test on a second telecom company."""
import json

import numpy as np
import pytest

from src import config, proof


@pytest.fixture(scope="module")
def saved():
    with open(config.PROOF_PATH, encoding="utf-8") as f:
        return json.load(f)


def test_repeated_customers_are_removed():
    X, y, rows = proof.load_real()
    assert rows == 3150 and len(X) == 2850 and y.sum() == 446
    assert "Churn" not in X and not X.assign(y=y).duplicated().any()


def test_saved_proof_can_be_repeated(saved):
    fresh = proof.real_company()
    assert fresh["roc_auc"] == pytest.approx(saved["real"]["roc_auc"], abs=0.02)
    for a, b in zip(fresh["steps"], saved["real"]["steps"]):
        assert a["model"] == pytest.approx(b["model"], abs=0.05) and a["rule"] == b["rule"]


def test_the_harder_score_is_the_one_shown(saved):
    assert saved["real"]["roc_auc"] < saved["real"]["easy_roc_auc"]


def test_reached_counts_leavers_not_calls():
    y, score = np.array([1, 0, 1, 0]), np.array([0.9, 0.8, 0.7, 0.1])
    assert proof.reached(y, score, 0.5) == 0.5 and proof.reached(y, score, 0.75) == 1.0
