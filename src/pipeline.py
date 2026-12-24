"""Shared model-building code used by training, benchmarking and retraining."""
import os

import numpy as np
import pandas as pd
from lightgbm import LGBMClassifier
from sklearn.base import BaseEstimator, TransformerMixin
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (accuracy_score, f1_score, precision_recall_curve,
                             precision_score, recall_score, roc_auc_score)
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from xgboost import XGBClassifier

from src.config import (ADDON, CAT_FEATURES, CONTRACTS, FEATURES, INTERNET,
                        NUM_FEATURES, PAYMENTS)

SEED = 42
CATEGORIES = [CONTRACTS, INTERNET, ADDON, ADDON, PAYMENTS]
# Longer tenure may never raise the predicted risk and a bigger bill may never lower it.
# Without this, "give a discount" could make a customer look riskier.
MONOTONE = [-1, 1] + [0] * sum(len(c) for c in CATEGORIES)

ALGORITHMS = {
    "LightGBM": ("Gradient boosting", lambda: LGBMClassifier(
        n_estimators=200, max_depth=3, learning_rate=0.05, random_state=SEED,
        monotone_constraints=MONOTONE, verbose=-1, n_jobs=2)),
    "XGBoost": ("Gradient boosting", lambda: XGBClassifier(
        n_estimators=250, max_depth=3, learning_rate=0.05, subsample=0.8, colsample_bytree=0.8,
        random_state=SEED, monotone_constraints=tuple(MONOTONE), n_jobs=2)),
    "Random Forest": ("Bagged trees", lambda: RandomForestClassifier(
        n_estimators=300, max_depth=8, min_samples_leaf=10, random_state=SEED, n_jobs=2)),
    "Logistic Regression": ("Linear", lambda: LogisticRegression(max_iter=2000)),
}


def load_training_data(path_or_df):
    """Return (X, y) from a labelled file. Fails loudly rather than inventing data."""
    if isinstance(path_or_df, pd.DataFrame):
        df = path_or_df
    else:
        if not os.path.exists(path_or_df):
            raise FileNotFoundError(f"Training data not found: {path_or_df}")
        df = pd.read_csv(path_or_df)
    missing = [c for c in FEATURES + ["Churn"] if c not in df.columns]
    if missing:
        raise ValueError(f"Training data is missing: {', '.join(missing)}")
    y = df["Churn"].astype(str).str.strip().str.lower().map(
        {"yes": 1, "no": 0, "1": 1, "0": 0, "true": 1, "false": 0})
    keep = y.notna() & df[FEATURES].notna().all(axis=1)
    return df.loc[keep, FEATURES].copy(), y[keep].astype(int)


def build_pipeline(algorithm):
    pre = ColumnTransformer([
        ("num", StandardScaler(), NUM_FEATURES),
        ("cat", OneHotEncoder(categories=CATEGORIES, handle_unknown="ignore", sparse_output=False), CAT_FEATURES),
    ], verbose_feature_names_out=False)
    pre.set_output(transform="pandas")
    # Plain column names: LightGBM rejects some punctuation in feature names.
    return Pipeline([("preprocessor", pre), ("rename", _Rename()), ("classifier", ALGORITHMS[algorithm][1]())])


class _Rename(BaseEstimator, TransformerMixin):
    """Strip characters LightGBM and XGBoost do not accept in column names."""

    def fit(self, X, y=None):
        self.n_features_in_ = X.shape[1]
        return self

    def transform(self, X):
        return X.rename(columns=lambda c: "".join(ch if ch.isalnum() else "_" for ch in c))


def threshold_for_recall(y, p, target=0.75):
    """Highest cut-off that still catches at least `target` of the customers who left."""
    _, recall, thresholds = precision_recall_curve(y, p)
    ok = np.where(recall[:-1] >= target)[0]
    return round(float(thresholds[ok[-1]]), 4) if len(ok) else 0.5


def threshold_for_precision(y, p, target=0.65, floor=0.0):
    """Lowest cut-off above `floor` at which at least `target` of flagged customers really left."""
    precision, recall, thresholds = precision_recall_curve(y, p)
    ok = np.where((precision[:-1] >= target) & (thresholds > floor) & (recall[:-1] >= 0.05))[0]
    return round(float(thresholds[ok[0]]), 4) if len(ok) else round(float(max(0.6, floor + 0.1)), 4)


def score_metrics(y, p, threshold):
    pred = (np.asarray(p) >= threshold).astype(int)
    y = np.asarray(y)
    return {
        "accuracy": round(float(accuracy_score(y, pred)), 4),
        "precision": round(float(precision_score(y, pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y, pred, zero_division=0)), 4),
        "f1_score": round(float(f1_score(y, pred, zero_division=0)), 4),
        "roc_auc": round(float(roc_auc_score(y, p)), 4),
        "false_alarm_rate": round(float(pred[y == 0].mean()), 4),
    }
