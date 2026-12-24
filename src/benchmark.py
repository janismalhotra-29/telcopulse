"""Compare four algorithms with 5-fold cross-validation on the training portion only."""
import time

from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict

from src.pipeline import ALGORITHMS, SEED, build_pipeline, score_metrics, threshold_for_recall


def run_benchmark(X, y, algorithms=None):
    """Return (leaderboard, out-of-fold probabilities per algorithm), best first by ROC-AUC."""
    folds = StratifiedKFold(n_splits=5, shuffle=True, random_state=SEED)
    board, oof = [], {}
    for name in algorithms or ALGORITHMS:
        start = time.time()
        p = cross_val_predict(build_pipeline(name), X, y, cv=folds, method="predict_proba")[:, 1]
        cut = threshold_for_recall(y, p)
        oof[name] = p
        board.append({"algorithm": name, "model_family": ALGORITHMS[name][0], **score_metrics(y, p, cut),
                      "decision_threshold": cut, "cv_seconds": round(time.time() - start, 1),
                      "_auc": roc_auc_score(y, p)})
    board.sort(key=lambda r: r.pop("_auc"), reverse=True)
    return board, oof


if __name__ == "__main__":
    from src.config import DATA_PATH
    from src.pipeline import load_training_data
    from src.train import split

    X, y = load_training_data(DATA_PATH)
    X_train, _, y_train, _ = split(X, y)
    for row in run_benchmark(X_train, y_train)[0]:
        print(row)
