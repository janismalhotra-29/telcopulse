"""Numbers behind the dashboard graphs. Everything is counted from real rows, nothing is typed in."""
import json
import threading
from functools import lru_cache

import numpy as np
import pandas as pd

from src import config
from src.store import db

TENURE_EDGES = [-1, 5, 11, 23, 35, 47, 59, 10_000]
TENURE_NAMES = ["0-5", "6-11", "12-23", "24-35", "36-47", "48-59", "60+"]
DIMENSIONS = {"level": ["HIGH", "MEDIUM", "LOW"], "contract": config.CONTRACTS, "internet": config.INTERNET, "tenure_group": TENURE_NAMES}
_cache, _lock = {}, threading.Lock()


def _table(batch_id):
    """The current list as a table, kept in memory until a new list is uploaded."""
    with _lock:
        if _cache.get("id") != batch_id:
            with db() as con:
                rows = con.execute("SELECT customer_id,tenure,prob,level,yearly,expected_loss,details,reasons FROM customers WHERE batch_id=?",
                                   (batch_id,)).fetchall()
            df = pd.DataFrame([dict(r) for r in rows])
            details = df.pop("details").map(json.loads)
            df["contract"], df["internet"] = details.map(lambda d: d["Contract"]), details.map(lambda d: d["InternetService"])
            df["reasons"] = df["reasons"].map(lambda r: [x["feature"] for x in json.loads(r)["up"]])
            df["tenure_group"] = pd.cut(df["tenure"], TENURE_EDGES, labels=TENURE_NAMES).astype(str)
            _cache.update(id=batch_id, df=df)
        return _cache["df"]


def dashboard(batch_id, chosen):
    """Totals for the chosen customers. Each graph ignores its own filter, so its other bars stay clickable."""
    df = _table(batch_id)
    masks = {k: (df[k] == v if v else pd.Series(True, index=df.index)) for k, v in chosen.items()}

    def pick(skip=None):
        keep = pd.Series(True, index=df.index)
        for k, m in masks.items():
            if k != skip:
                keep &= m
        return df[keep]

    def groups(dim):
        part = pick(dim)
        out = []
        for name in DIMENSIONS[dim]:
            g = part[part[dim] == name]
            out.append({"name": name, "customers": len(g), "at_risk": int((g["level"] != "LOW").sum()),
                        "average_risk": round(float(g["prob"].mean()), 4) if len(g) else None,
                        "expected_loss": round(float(g["expected_loss"].sum()), 2)})
        return out

    sel = pick()
    risky = sel[sel["level"] != "LOW"]
    reasons = risky["reasons"].explode().dropna().value_counts()
    counts = np.histogram(sel["prob"], bins=np.linspace(0, 1, 11))[0]
    return {
        "customers": len(sel), "all_customers": len(df), "at_risk": len(risky), "yearly": round(float(sel["yearly"].sum()), 2),
        "at_risk_yearly": round(float(risky["yearly"].sum()), 2), "expected_loss": round(float(risky["expected_loss"].sum()), 2),
        "average_risk": round(float(sel["prob"].mean()), 4) if len(sel) else None,
        "groups": {d: groups(d) for d in DIMENSIONS},
        "reasons": [{"name": k, "customers": int(v)} for k, v in reasons.items()],
        "spread": [int(c) for c in counts],
        "top_ids": risky.sort_values("expected_loss", ascending=False)["customer_id"].head(6).tolist(),
    }


@lru_cache(maxsize=1)
def past_customers():
    """What happened to the 7,043 past customers in the public dataset."""
    df = pd.read_csv(config.DATA_PATH)
    left = df["Churn"].eq("Yes")

    def still_here(part, gone):
        """Kaplan-Meier: share still a customer after each month, allowing for people who are still here."""
        share, out = 1.0, [100.0]
        for month in range(1, 73):
            at_risk = int((part["tenure"] >= month).sum())
            if at_risk:
                share *= 1 - int((gone & (part["tenure"] == month)).sum()) / at_risk
            out.append(round(share * 100, 1))
        return out

    net = df["InternetService"] != "No"
    services = []
    for col, name in (("OnlineSecurity", "Online security"), ("TechSupport", "Tech support"), ("OnlineBackup", "Online backup"),
                      ("DeviceProtection", "Device protection"), ("StreamingTV", "Streaming TV")):
        w, wo = net & df[col].eq("Yes"), net & df[col].eq("No")
        services.append({"name": name, "with_rate": round(float(left[w].mean()), 4), "without_rate": round(float(left[wo].mean()), 4),
                         "with_customers": int(w.sum()), "without_customers": int(wo.sum())})
    return {"customers": len(df), "left": int(left.sum()), "services": services,
            "still_here": {c: still_here(df[df["Contract"] == c], left[df["Contract"] == c]) for c in config.CONTRACTS}}
