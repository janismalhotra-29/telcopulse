"""Test the method on a second telecom company, and count what the ranking is worth in calls.

Run from the project folder:  python -m src.proof

The main model learned from IBM's sample, which describes a fictional company. This file repeats the
recipe on 3,150 customers of a real Iranian operator (Iranian Churn, UCI Machine Learning Repository,
https://doi.org/10.24432/C5JW3Z, CC BY 4.0). Nothing is tuned on them: the algorithm and its settings
are the ones already chosen on the IBM data.

That file repeats itself. 300 rows are exact copies and many others differ by a few seconds of use, so
an ordinary random split lets a model recognise customers it has already seen. The strict test puts
similar customers in the same fold. Of the four group sizes tried, the one with the lowest score is used.
"""
import json

import numpy as np
import pandas as pd
from lightgbm import LGBMClassifier
from sklearn.cluster import AgglomerativeClustering
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedGroupKFold, StratifiedKFold, cross_val_predict
from sklearn.preprocessing import StandardScaler

from src.config import DATA_PATH, PROOF_PATH, REAL_PATH
from src.pipeline import SEED, load_training_data

SHARES = [.05, .10, .15, .20, .25, .30, .35, .40]  # How much of the customer list the team can call.
GROUP_DISTANCE = 3  # 1, 2, 3 and 4 were tried. 3 gave the lowest score.


def load_real(path=REAL_PATH):
    """Return (X, y, rows in the file) without the exact copies."""
    df = pd.read_csv(path)
    df.columns = [" ".join(c.split()) for c in df.columns]
    rows = len(df)
    df = df.drop_duplicates().reset_index(drop=True)
    return df.drop(columns="Churn"), df["Churn"].astype(int), rows


def same_model():
    """The algorithm and settings chosen on the IBM data. The rules about bills and tenure don't apply to these columns."""
    return LGBMClassifier(n_estimators=200, max_depth=3, learning_rate=0.05, random_state=SEED, verbose=-1, n_jobs=2)


def similar_groups(X, distance=GROUP_DISTANCE):
    return AgglomerativeClustering(n_clusters=None, distance_threshold=distance, linkage="complete").fit_predict(
        StandardScaler().fit_transform(X))


def reached(y, score, share):
    """Share of all leavers who get a call when the highest scores are called first."""
    y, score = np.asarray(y), np.asarray(score, dtype=float)
    calls = int(round(len(y) * share))
    return float(y[np.argsort(-score, kind="stable")[:calls]].sum() / y.sum())


def spread(y, score, measure, rounds=1000):
    """95% range from drawing the customers again and again."""
    y, score, rng = np.asarray(y), np.asarray(score, dtype=float), np.random.default_rng(SEED)
    picks = (rng.integers(0, len(y), len(y)) for _ in range(rounds))
    return [float(v) for v in np.percentile([measure(y[i], score[i]) for i in picks], [2.5, 97.5])]


def result(y, p, rule):
    def step(share):
        low, high = spread(y, p, lambda a, b: reached(a, b, share), rounds=400)
        return {"share": share, "calls": int(round(len(y) * share)), "rule": round(reached(y, rule, share), 3),
                "model": round(reached(y, p, share), 3), "model_range": [round(low, 3), round(high, 3)]}
    return {"customers": len(y), "left": int(np.sum(y)), "roc_auc": round(float(roc_auc_score(y, p)), 3),
            "roc_auc_range": [round(v, 3) for v in spread(y, p, roc_auc_score)], "steps": [step(s) for s in SHARES]}


def real_company():
    X, y, rows = load_real()
    strict = StratifiedGroupKFold(5, shuffle=True, random_state=SEED)
    p = cross_val_predict(same_model(), X, y, cv=strict, groups=similar_groups(X), method="predict_proba")[:, 1]
    easy = cross_val_predict(same_model(), X, y, cv=StratifiedKFold(5, shuffle=True, random_state=SEED), method="predict_proba")[:, 1]
    # What a careful manager could do without a model: complaints first, then silent phones, then the least used.
    rule = 4 * X["Complains"] + 2 * (X["Status"] == 2) - X["Seconds of Use"] / X["Seconds of Use"].max()
    return {**result(y, p, rule), "rows": rows, "copies": rows - len(X), "easy_roc_auc": round(float(roc_auc_score(y, easy)), 3)}


def ibm_sample():
    from src import service
    from src.train import split

    X, y = load_training_data(DATA_PATH)
    _, X_te, _, y_te = split(X, y)
    # The rule here: monthly contracts first, newest customers first.
    rule = 100 * (X_te["Contract"] == "Month-to-month") - X_te["tenure"]
    return result(y_te, service.model()["pipeline"].predict_proba(X_te)[:, 1], rule)


def main():
    proof = {"real": real_company(), "ibm": ibm_sample()}
    with open(PROOF_PATH, "w", encoding="utf-8") as f:
        json.dump(proof, f, indent=2)
    print(json.dumps(proof, indent=2))


if __name__ == "__main__":
    main()
