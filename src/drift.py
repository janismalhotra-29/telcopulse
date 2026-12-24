"""Check whether new customers look different from the ones the model learned from.

Run from the project folder:  python -m src.drift --data new_customers.csv
"""
import argparse
import json
from datetime import datetime, timezone

import joblib
import numpy as np
import pandas as pd
from scipy import stats

from src.config import DRIFT_REPORT_PATH, MODEL_PATH
from src.explain import LABELS


def psi(base_share, cur_share):
    base, cur = np.maximum(base_share, 1e-4), np.maximum(cur_share, 1e-4)
    return float(np.sum((cur - base) * np.log(cur / base)))


def psi_numeric(base, cur, buckets=10):
    edges = np.unique(np.percentile(base, np.linspace(0, 100, buckets + 1)))
    if len(edges) < 2:
        return 0.0
    edges[0], edges[-1] = -np.inf, np.inf
    return psi(np.histogram(base, edges)[0] / len(base), np.histogram(cur, edges)[0] / len(cur))


def detect_drift(current: pd.DataFrame, baseline: dict, min_rows=100) -> dict:
    """Large-shift rule: PSI above 0.25, and for numbers a significant KS test as well."""
    rows = []
    for col, base in baseline["numeric"].items():
        base, cur = np.asarray(base, float), current[col].to_numpy(float)
        ks, p = stats.ks_2samp(base, cur)
        value = psi_numeric(base, cur)
        rows.append({"feature": LABELS.get(col, col), "test": "KS + PSI", "psi": round(value, 3),
                     "ks": round(float(ks), 3), "p_value": round(float(p), 4), "drifted": bool(value > 0.25 and p < 0.05),
                     "before": f"average {base.mean():.0f}", "now": f"average {cur.mean():.0f}"})
    for col, shares in baseline["categorical"].items():
        now = current[col].value_counts(normalize=True)
        keys = sorted(set(shares) | set(now.index))
        b, c = np.array([shares.get(k, 0) for k in keys]), np.array([now.get(k, 0) for k in keys])
        value, big = psi(b, c), keys[int(np.argmax(np.abs(b - c)))]
        rows.append({"feature": LABELS.get(col, col), "test": "PSI", "psi": round(value, 3), "ks": None, "p_value": None,
                     "drifted": bool(value > 0.25), "before": f"{shares.get(big, 0):.0%} {big}", "now": f"{now.get(big, 0):.0%} {big}"})
    enough, drifted = len(current) >= min_rows, [r["feature"] for r in rows if r["drifted"]]
    return {"checked_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "customers": len(current),
            "enough_customers": enough, "drift_detected": bool(enough and drifted),
            "drifted_features": drifted if enough else [], "features": rows}


def main():
    ap = argparse.ArgumentParser(description="Compare a customer file with the training data")
    ap.add_argument("--data", required=True)
    args = ap.parse_args()
    from src.ingest import prepare, read_table
    base = joblib.load(MODEL_PATH)["baseline"]
    with open(args.data, "rb") as f:
        clean, _ = prepare(read_table(f.read(), args.data), None, base["most_common"], base["bill_range"])
    report = detect_drift(clean, base)
    with open(DRIFT_REPORT_PATH, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
