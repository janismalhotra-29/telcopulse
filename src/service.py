"""Score customers with the current model."""
import os
import threading

import joblib
import numpy as np
import pandas as pd

from src import config
from src.explain import reasons
from src.ingest import scale_free
from src.prescriptive import price_offers

_state = {"mtime": None, "artifact": None}
_lock = threading.Lock()


def model():
    """The current model, reloaded automatically after a retrain."""
    with _lock:
        mtime = os.path.getmtime(config.MODEL_PATH)
        if _state["mtime"] != mtime:
            _state["artifact"], _state["mtime"] = joblib.load(config.MODEL_PATH), mtime
        return _state["artifact"]


def level(p, artifact):
    if p >= artifact["high_threshold"]:
        return "HIGH"
    return "MEDIUM" if p >= artifact["decision_threshold"] else "LOW"


def money(value, symbol):
    return f"{symbol}{value:,.2f}".replace(".00", "")


def score(clean: pd.DataFrame, settings: dict) -> list[dict]:
    a = model()
    X = scale_free(clean, settings["units_per_usd"])
    prob = a["pipeline"].predict_proba(X[config.FEATURES])[:, 1]
    yearly = clean["MonthlyCharges"].to_numpy(float) * 12
    bills = [money(v, settings["currency"]) for v in clean["MonthlyCharges"]]
    why = reasons(a, X, bills)
    offers = price_offers(a["pipeline"], X, yearly, prob, settings)
    out = []
    for i, row in enumerate(clean.to_dict(orient="records")):
        p = float(prob[i])
        if level(p, a) == "LOW":  # Do not spend a discount on someone who is likely to stay.
            offers[i].sort(key=lambda o: o["key"] != "call")
        out.append({
            "customer_id": str(row.get("customerID", "")), "name": str(row.get("name") or ""), "phone": str(row.get("phone") or ""),
            "tenure": int(row["tenure"]), "monthly": float(row["MonthlyCharges"]),
            "details": {k: row[k] for k in config.CAT_FEATURES},
            "prob": round(p, 4), "level": level(p, a), "yearly": round(yearly[i], 2),
            "expected_loss": round(p * yearly[i], 2), "reasons": why[i], "offers": offers[i]})
    return out


def probability(row: dict, settings: dict) -> float:
    a = model()
    X = scale_free(pd.DataFrame([row]), settings["units_per_usd"])
    return float(np.clip(a["pipeline"].predict_proba(X[config.FEATURES])[0, 1], 0, 1))
