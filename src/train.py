"""Train the churn model.

Run from the project folder:  python -m src.train

1. Hold back 20% of customers. They are not used for any choice below.
2. Compare four algorithms with 5-fold cross-validation on the other 80%.
3. Set the risk cut-offs from those cross-validated predictions.
4. Fit the winner on the 80% and report its results on the held-back 20%.
"""
import json
import os
from datetime import datetime, timezone

import joblib
import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split

from src.benchmark import run_benchmark
from src.config import (BENCHMARK_PATH, DATA_PATH, FEATURES, GLOBAL_SHAP_PATH, MLFLOW_URI,
                        MODEL_PATH, NUM_FEATURES, CAT_FEATURES, SAMPLE_PATH, TRAINING_HISTORY_PATH)
from src.pipeline import (SEED, build_pipeline, load_training_data, score_metrics,
                          threshold_for_precision, threshold_for_recall)


def split(X, y):
    return train_test_split(X, y, test_size=0.2, random_state=SEED, stratify=y)


def level_rates(y, p, medium, high):
    """How many customers in each risk level really left."""
    y, p = np.asarray(y), np.asarray(p)
    masks = {"HIGH": p >= high, "MEDIUM": (p >= medium) & (p < high), "LOW": p < medium}
    return {k: {"customers": int(m.sum()), "left_rate": round(float(y[m].mean()), 4) if m.any() else None}
            for k, m in masks.items()}


def fit_model(X, y, source, algorithms=None):
    """Full training recipe. Returns (artifact, X_holdout, y_holdout)."""
    X_tr, X_te, y_tr, y_te = split(X, y)
    board, oof = run_benchmark(X_tr, y_tr, algorithms)
    winner = board[0]["algorithm"]
    medium = threshold_for_recall(y_tr, oof[winner])
    high = threshold_for_precision(y_tr, oof[winner], floor=medium)
    pipe = build_pipeline(winner).fit(X_tr, y_tr)
    p = pipe.predict_proba(X_te)[:, 1]
    baseline = {
        "numeric": {c: X_tr[c].sample(min(1500, len(X_tr)), random_state=SEED).round(2).tolist() for c in NUM_FEATURES},
        "categorical": {c: X_tr[c].value_counts(normalize=True).round(4).to_dict() for c in CAT_FEATURES},
        "bill_range": [float(X_tr["MonthlyCharges"].min()), float(X_tr["MonthlyCharges"].max())],
        "most_common": {c: str(X_tr[c].mode()[0]) for c in CAT_FEATURES},
    }
    artifact = {
        "pipeline": pipe, "algorithm": winner, "features": FEATURES,
        "decision_threshold": medium, "high_threshold": high,
        "metrics": score_metrics(y_te, p, medium), "levels": level_rates(y_te, p, medium, high),
        "leaderboard": board, "baseline": baseline, "source": source,
        "train_rows": len(X_tr), "test_rows": len(X_te), "churn_rate": round(float(y.mean()), 4),
        "trained_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    return artifact, X_te, y_te


def public_summary(a):
    return {k: a[k] for k in ("algorithm", "decision_threshold", "high_threshold", "metrics", "levels",
                              "leaderboard", "source", "train_rows", "test_rows", "churn_rate", "trained_at")}


def save_model(artifact, path=MODEL_PATH, benchmark_path=BENCHMARK_PATH, shap_path=GLOBAL_SHAP_PATH):
    """Write to a temporary file first so a crash never leaves a broken model behind."""
    joblib.dump(artifact, path + ".tmp")
    os.replace(path + ".tmp", path)
    with open(benchmark_path, "w", encoding="utf-8") as f:
        json.dump(public_summary(artifact), f, indent=2)
    from src.explain import global_importance
    with open(shap_path, "w", encoding="utf-8") as f:
        json.dump(global_importance(artifact), f, indent=2)


def record_history(entry, path=TRAINING_HISTORY_PATH):
    history = []
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            history = json.load(f)
    history.append(entry)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(history[-50:], f, indent=2)


def log_mlflow(artifact, experiment, extra=None):
    """Log settings and results to mlflow.db. Tracking problems never stop training."""
    try:
        os.environ.setdefault("MLFLOW_DISABLE_TELEMETRY", "true")
        import mlflow
        mlflow.set_tracking_uri(MLFLOW_URI)
        if mlflow.get_experiment_by_name(experiment) is None:
            mlflow.create_experiment(experiment, artifact_location="mlruns")
        mlflow.set_experiment(experiment)
        for row in artifact["leaderboard"]:
            with mlflow.start_run(run_name=f"5-fold CV: {row['algorithm']}"):
                mlflow.log_params({"algorithm": row["algorithm"], "source": artifact["source"]})
                mlflow.log_metrics({k: row[k] for k in ("accuracy", "precision", "recall", "f1_score", "roc_auc")})
        with mlflow.start_run(run_name=f"Hold-out test: {artifact['algorithm']}"):
            mlflow.log_params({"algorithm": artifact["algorithm"], "source": artifact["source"],
                               "train_rows": artifact["train_rows"], "decision_threshold": artifact["decision_threshold"],
                               "high_threshold": artifact["high_threshold"], **(extra or {})})
            mlflow.log_metrics(artifact["metrics"])
        return True
    except Exception as exc:
        print(f"[MLflow] Not logged: {exc}")
        return False


def main():
    X, y = load_training_data(DATA_PATH)
    print(f"Loaded {len(X):,} customers, {y.mean():.1%} left")
    artifact, X_te, _ = fit_model(X, y, os.path.basename(DATA_PATH))
    save_model(artifact)
    # The sample upload file uses only held-back customers, so the model has never seen them.
    raw = pd.read_csv(DATA_PATH).loc[X_te.index, ["customerID"] + FEATURES]
    raw.to_csv(SAMPLE_PATH, index=False)
    record_history({"timestamp": artifact["trained_at"], "source": artifact["source"], "promoted": True,
                    "reason": "Trained on the full public telco dataset.", "algorithm": artifact["algorithm"],
                    "candidate_metrics": artifact["metrics"], "production_metrics": None})
    log_mlflow(artifact, "TelcoPulse_Real_Data")
    print(f"\n{'5-fold results':<22}{'ROC-AUC':>9}{'Recall':>9}{'Precision':>11}")
    for r in artifact["leaderboard"]:
        print(f"{r['algorithm']:<22}{r['roc_auc']:>9.3f}{r['recall']:>9.3f}{r['precision']:>11.3f}")
    print(f"\nChosen: {artifact['algorithm']}. On {artifact['test_rows']:,} unseen customers: {artifact['metrics']}")
    print("Share who really left, by risk level:", artifact["levels"])


if __name__ == "__main__":
    main()
