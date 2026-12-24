"""Train a new model on fresh labelled data and use it only if it beats the current one.

Run from the project folder:  python -m src.retrain --data customers_with_outcomes.csv
"""
import argparse
import os
import shutil
from datetime import datetime, timezone

import joblib
import pandas as pd

from src.config import BENCHMARK_PATH, DATA_PATH, GLOBAL_SHAP_PATH, MODEL_PATH, TRAINING_HISTORY_PATH
from src.ingest import FileProblem, prepare
from src.pipeline import load_training_data, score_metrics
from src.train import fit_model, log_mlflow, record_history, save_model

MIN_ROWS, MIN_LEFT = 500, 100


def retrain(df: pd.DataFrame, source: str, rate=1.0, model_path=MODEL_PATH, history_path=TRAINING_HISTORY_PATH,
            benchmark_path=BENCHMARK_PATH, shap_path=GLOBAL_SHAP_PATH, algorithms=None, track=True) -> dict:
    current = joblib.load(model_path)
    base = current["baseline"]
    clean, _ = prepare(df, None, base["most_common"], base["bill_range"], rate, keep_churned=True)
    if "Churn" not in clean:
        raise FileProblem('Training needs a column called "Churn" with Yes for customers who left and No for those who stayed.')
    clean["MonthlyCharges"] = clean["MonthlyCharges"] / rate
    X, y = load_training_data(clean)
    if len(X) < MIN_ROWS or y.sum() < MIN_LEFT or (1 - y).sum() < MIN_LEFT:
        raise FileProblem(f"Training needs at least {MIN_ROWS} customers, with at least {MIN_LEFT} who left and {MIN_LEFT} who stayed. "
                          f"This file has {len(X):,} usable customers, {int(y.sum()):,} of whom left.")
    candidate, X_te, y_te = fit_model(X, y, source, algorithms)
    now = score_metrics(y_te, current["pipeline"].predict_proba(X_te)[:, 1], current["decision_threshold"])
    new = candidate["metrics"]
    promoted = new["roc_auc"] > now["roc_auc"] + 0.002 and new["recall"] >= now["recall"] - 0.03
    if promoted:
        shutil.copyfile(model_path, os.path.splitext(model_path)[0] + ".previous.pkl")
        save_model(candidate, model_path, benchmark_path, shap_path)
        reason = "The new model did better on customers neither model was trained on, so it is now in use."
    else:
        reason = "The new model was not clearly better, so the current one stays in use."
    record = {"timestamp": datetime.now(timezone.utc).isoformat(timespec="seconds"), "source": source,
              "customers": len(X), "algorithm": candidate["algorithm"], "promoted": promoted, "reason": reason,
              "candidate_metrics": new, "production_metrics": now}
    record_history(record, history_path)
    if track:
        log_mlflow(candidate, "TelcoPulse_Retraining", {"promoted": promoted})
    return record


def main():
    ap = argparse.ArgumentParser(description="Retrain and promote only if better")
    ap.add_argument("--data", default=DATA_PATH)
    args = ap.parse_args()
    print(retrain(pd.read_csv(args.data, dtype=str), os.path.basename(args.data)))


if __name__ == "__main__":
    main()
