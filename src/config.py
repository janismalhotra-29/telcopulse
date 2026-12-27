"""Paths and shared constants."""
import os

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
DATA_PATH = os.path.join(DATA_DIR, "telco_customers.csv")
SAMPLE_PATH = os.path.join(DATA_DIR, "sample_customers.csv")
MODEL_PATH = os.path.join(BASE_DIR, "churn_model.pkl")
BENCHMARK_PATH = os.path.join(DATA_DIR, "model_benchmark.json")
REAL_PATH = os.path.join(DATA_DIR, "iranian_churn.csv")
PROOF_PATH = os.path.join(DATA_DIR, "proof.json")
GLOBAL_SHAP_PATH = os.path.join(DATA_DIR, "global_shap_importance.json")
TRAINING_HISTORY_PATH = os.path.join(DATA_DIR, "training_history.json")
DRIFT_REPORT_PATH = os.path.join(DATA_DIR, "drift_report.json")
MLFLOW_URI = "sqlite:///" + os.path.join(BASE_DIR, "mlflow.db").replace("\\", "/")
DB_PATH = os.environ.get("TELCOPULSE_DB", os.path.join(DATA_DIR, "telcopulse.db"))

MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MAX_UPLOAD_ROWS = 100_000

NUM_FEATURES = ["tenure", "MonthlyCharges"]
CAT_FEATURES = ["Contract", "InternetService", "TechSupport", "OnlineSecurity", "PaymentMethod"]
FEATURES = NUM_FEATURES + CAT_FEATURES

CONTRACTS = ["Month-to-month", "One year", "Two year"]
INTERNET = ["Fiber optic", "DSL", "No"]
ADDON = ["Yes", "No", "No internet service"]
PAYMENTS = ["Electronic check", "Mailed check", "Bank transfer (automatic)", "Credit card (automatic)"]
SAMPLE_NAME = "Sample customers.csv"
