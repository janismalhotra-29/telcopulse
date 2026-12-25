"""The files in test_files give the results promised in test_files/README.md."""
import os

import pytest

from src import config

FOLDER = os.path.join(config.BASE_DIR, "test_files")


def upload(c, name, **data):
    with open(os.path.join(FOLDER, name), "rb") as f:
        return c.post("/api/upload", files={"file": (name, f.read())}, data=data)


def test_january_then_february(admin):
    levels = upload(admin, "1_january_customers.csv").json()["levels"]
    assert [levels[k]["customers"] for k in ("HIGH", "MEDIUM", "LOW")] == [139, 80, 381]
    assert upload(admin, "2_february_customers.csv").json()["customers"] == 620
    x = admin.get("/api/changes").json()
    assert [x[k] for k in ("moved_up", "moved_down", "gone", "joined")] == [13, 31, 40, 60]


@pytest.mark.parametrize("name,customers,skipped", [("3_messy_rows.csv", 15, 5), ("5_excel_customers.xlsx", 50, 0)])
def test_messy_and_excel(admin, name, customers, skipped):
    r = upload(admin, name).json()
    assert r["customers"] == customers and sum(n["count"] for n in r["notes"] if n["type"] == "skipped") == skipped


def test_files_that_need_help(admin):
    assert upload(admin, "4_different_column_names.csv").status_code == 409
    chosen = '{"tenure":"Stay","MonthlyCharges":"Rental","Contract":"Scheme","InternetService":"Line"}'
    assert upload(admin, "4_different_column_names.csv", mapping=chosen).json()["customers"] == 20
    before = admin.get("/api/admin/data").json()["lists"]
    assert upload(admin, "6_wrong_file.csv").status_code == 409
    assert admin.get("/api/admin/data").json()["lists"] == before


def test_training_file_is_accepted_by_the_checks():
    import pandas as pd
    df = pd.read_csv(os.path.join(FOLDER, "7_training_file.csv"))
    assert len(df) == 1500 and (df["Churn"] == "Yes").sum() >= 100
