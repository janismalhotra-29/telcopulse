"""Explain predictions with SHAP, then turn them into sentences a call agent can use."""
import json

import joblib
import numpy as np
import pandas as pd

from src.config import CAT_FEATURES, FEATURES, MODEL_PATH, NUM_FEATURES
from src.pipeline import CATEGORIES

LABELS = {
    "tenure": "Time as a customer", "MonthlyCharges": "Monthly bill", "Contract": "Contract type",
    "InternetService": "Internet service", "TechSupport": "Tech support",
    "OnlineSecurity": "Online security", "PaymentMethod": "Payment method",
}
# Which transformed columns belong to which original input.
GROUPS = NUM_FEATURES + [f for f, cats in zip(CAT_FEATURES, CATEGORIES) for _ in cats]
_cache = {}


def _explainer(artifact):
    import shap
    key = artifact["trained_at"]
    if key not in _cache:
        clf = artifact["pipeline"].named_steps["classifier"]
        if hasattr(clf, "coef_"):
            _cache.clear()
            _cache[key] = shap.LinearExplainer(clf, np.zeros((1, len(GROUPS))))
        else:
            _cache.clear()
            _cache[key] = shap.TreeExplainer(clf)
    return _cache[key]


def contributions(artifact, X):
    """SHAP value per original input (one-hot columns summed). Shape: customers x 7."""
    Z = artifact["pipeline"][:-1].transform(X[FEATURES])
    values = np.asarray(_explainer(artifact)(Z).values)
    if values.ndim == 3:
        values = values[:, :, 1]
    return pd.DataFrame(values, columns=GROUPS).T.groupby(level=0).sum().T[FEATURES].to_numpy()


def _months(n):
    n = int(n)
    if n < 1:
        return "under a month"
    if n < 24:
        return f"{n} month{'' if n == 1 else 's'}"
    return f"{n // 12} years"


def describe(feature, value, raises_risk, bill_text):
    """One plain sentence about one input."""
    if feature == "tenure":
        if value < 12:
            return f"New customer: {_months(value)} so far" if raises_risk else f"With you for {_months(value)}"
        return f"With you for {_months(value)}"
    if feature == "MonthlyCharges":
        return f"High monthly bill: {bill_text}" if raises_risk else f"Monthly bill of {bill_text}"
    if feature == "Contract":
        return {"Month-to-month": "No fixed contract, so they can leave any month",
                "One year": "On a 1-year contract", "Two year": "On a 2-year contract"}.get(value, str(value))
    if feature == "InternetService":
        return {"Fiber optic": "On fibre, where customers leave more often" if raises_risk else "On fibre internet",
                "DSL": "On DSL internet", "No": "Phone only, no internet"}.get(value, str(value))
    if feature in ("TechSupport", "OnlineSecurity"):
        name = LABELS[feature]
        return {"Yes": f"Has {name.lower()}", "No": f"No {name.lower()} on their plan",
                "No internet service": "Phone only, no internet"}.get(value, str(value))
    return f"Pays by {str(value).lower().replace(' (automatic)', ', automatically')}"


def reasons(artifact, X, bill_texts, top=3):
    """For each customer: what raises the risk and what lowers it, strongest first."""
    out = []
    for row, shap_row, bill in zip(X[FEATURES].itertuples(index=False), contributions(artifact, X), bill_texts):
        items = []
        for i in np.argsort(-np.abs(shap_row)):
            text = describe(FEATURES[i], row[i], shap_row[i] > 0, bill)
            if abs(shap_row[i]) < 0.03 or any(t["text"] == text for t in items):
                continue
            items.append({"text": text, "feature": LABELS[FEATURES[i]], "effect": round(float(shap_row[i]), 3)})
        out.append({"up": [t for t in items if t["effect"] > 0][:top], "down": [t for t in items if t["effect"] < 0][:top]})
    return out


def global_importance(artifact):
    base = artifact["baseline"]
    n = len(base["numeric"]["tenure"])
    rng = np.random.default_rng(0)
    X = pd.DataFrame({**base["numeric"], **{
        c: rng.choice(list(d), size=n, p=np.array(list(d.values())) / sum(d.values()))
        for c, d in base["categorical"].items()}})
    vals = np.abs(contributions(artifact, X)).mean(axis=0)
    rows = [{"feature": LABELS[f], "mean_abs_shap": round(float(v), 4),
             "relative_influence": round(float(v / vals.sum() * 100), 1)} for f, v in zip(FEATURES, vals)]
    return {"method": "SHAP", "sample_size": n, "global_importance": sorted(rows, key=lambda r: -r["mean_abs_shap"])}


if __name__ == "__main__":
    print(json.dumps(global_importance(joblib.load(MODEL_PATH)), indent=2))
