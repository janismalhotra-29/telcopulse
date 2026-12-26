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


def test_six_months_make_a_trend(admin):
    months = ["1_january_customers.csv", "2_february_customers.csv", *(f"more_months/{n}_{m}_customers.csv" for n, m in ((3, "march"), (4, "april"), (5, "may"), (6, "june")))]
    for name in months:
        last = upload(admin, name).json()
    assert last["customers"] == 741 and sum(last["levels"][k]["customers"] for k in ("HIGH", "MEDIUM")) == 226
    lists = admin.get("/api/trends").json()["lists"]
    assert [x["customers"] for x in lists] == [600, 620, 652, 685, 709, 741]


def test_test_files_hold_no_repeated_customers():
    import pandas as pd
    for folder, _, names in os.walk(FOLDER):
        for n in names:
            if n.endswith("customers.csv"):
                assert pd.read_csv(os.path.join(folder, n))["customerID"].is_unique, n
