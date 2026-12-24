"""Read a customer file, match its columns, clean it, and say clearly what was left out."""
import io
import re

import numpy as np
import pandas as pd

from src.config import ADDON, CONTRACTS, INTERNET, MAX_UPLOAD_BYTES, MAX_UPLOAD_ROWS, PAYMENTS


class FileProblem(Exception):
    """A problem the person uploading can fix. The message is shown to them as is."""


class NeedsMapping(Exception):
    def __init__(self, columns, guess, missing, samples):
        self.payload = {"columns": columns, "guess": guess, "missing": missing, "samples": samples}


# field: (label, required, other names we recognise)
FIELDS = {
    "customerID": ("Customer ID", False, "customerid id custid customernumber accountid account accountnumber subscriberid msisdn"),
    "tenure": ("Months as a customer", True, "tenure tenuremonths tenureinmonths months monthsascustomer monthsactive customermonths"),
    "MonthlyCharges": ("Monthly bill", True, "monthlycharges monthlycharge monthlybill monthlyfee monthlyamount billamount arpu"),
    "Contract": ("Contract type", True, "contract contracttype contractterm plantype"),
    "InternetService": ("Internet service", True, "internetservice internet internettype connectiontype"),
    "TechSupport": ("Tech support", False, "techsupport technicalsupport premiumtechsupport support"),
    "OnlineSecurity": ("Online security", False, "onlinesecurity security"),
    "PaymentMethod": ("Payment method", False, "paymentmethod payment paymenttype"),
    "name": ("Customer name", False, "name customername fullname"),
    "phone": ("Phone number", False, "phone phonenumber mobile mobilenumber contactnumber"),
    "Churn": ("Already left", False, "churn churned churnlabel left"),
}

_norm = lambda s: re.sub(r"[^a-z0-9]", "", str(s).lower())  # noqa: E731


def read_table(contents: bytes, filename: str) -> pd.DataFrame:
    if len(contents) > MAX_UPLOAD_BYTES:
        raise FileProblem("This file is larger than 20 MB. Split it into smaller files and upload them one at a time.")
    if not contents.strip():
        raise FileProblem("This file is empty. Choose a file with one customer per row.")
    if contents[:4] == b"\xd0\xcf\x11\xe0":
        raise FileProblem("This is an old Excel file (.xls). Open it in Excel, save it as .xlsx or CSV, and upload that.")
    df = None
    try:
        if contents[:4] == b"PK\x03\x04":
            df = pd.read_excel(io.BytesIO(contents), dtype=str)
        else:
            if b"\x00" in contents[:4096]:
                raise ValueError("binary")
            for enc in ("utf-8-sig", "cp1252", "latin1"):
                try:
                    text = contents.decode(enc)
                    break
                except UnicodeDecodeError:
                    continue
            first = text.lstrip().split("\n", 1)[0]
            sep = max(",;\t|", key=first.count)
            df = pd.read_csv(io.StringIO(text), sep=sep, dtype=str, skipinitialspace=True)
    except Exception:
        raise FileProblem("This file could not be read. Upload a CSV or Excel (.xlsx) file.") from None
    df = df.dropna(how="all")
    df.columns = [str(c).strip() for c in df.columns]
    df = df.loc[:, ~df.columns.duplicated()]
    if df.empty:
        raise FileProblem("This file has headings but no customers under them.")
    if len(df) > MAX_UPLOAD_ROWS:
        raise FileProblem(f"This file has {len(df):,} rows. The limit is {MAX_UPLOAD_ROWS:,} per file, so split it and try again.")
    return df


def guess_columns(columns) -> dict:
    by_norm = {}
    for c in columns:
        by_norm.setdefault(_norm(c), c)
    out = {}
    for field, (_, _, names) in FIELDS.items():
        for n in names.split():
            if n in by_norm and by_norm[n] not in out.values():
                out[field] = by_norm[n]
                break
    return out


def _contract(v):
    s = _norm(v)
    if s in ("monthtomonth", "monthly", "month", "m2m", "mtm", "nocontract", "none", "prepaid", "1month", "rolling"):
        return CONTRACTS[0]
    if s in ("oneyear", "1year", "1yr", "12months", "12month", "annual", "yearly", "12"):
        return CONTRACTS[1]
    if s in ("twoyear", "2year", "2years", "twoyears", "2yr", "24months", "24month", "24"):
        return CONTRACTS[2]
    return None


def _internet(v):
    s = _norm(v)
    if any(k in s for k in ("fiber", "fibre", "ftth", "fttp")):
        return INTERNET[0]
    if "dsl" in s or s in ("copper", "broadband"):
        return INTERNET[1]
    if s in ("no", "none", "nointernet", "nointernetservice", "phoneonly", "0", "false"):
        return INTERNET[2]
    return None


def _addon(v):
    s = _norm(v)
    if s in ("yes", "y", "true", "1"):
        return ADDON[0]
    if s in ("no", "n", "false", "0"):
        return ADDON[1]
    return ADDON[2] if "nointernet" in s else None


def _payment(v):
    s = _norm(v)
    if "electroniccheck" in s or "echeck" in s:
        return PAYMENTS[0]
    if "credit" in s or "debit" in s or "card" in s:
        return PAYMENTS[3]
    if "bank" in s or "auto" in s or "directdebit" in s:
        return PAYMENTS[2]
    if "check" in s or "cheque" in s or "mail" in s:
        return PAYMENTS[1]
    return None


def _number(series):
    return pd.to_numeric(series.astype(str).str.replace(r"[^0-9.\-]", "", regex=True), errors="coerce")


def _examples(values):
    return ", ".join(f'"{str(v)[:30]}"' for v in pd.unique(values)[:3])


def prepare(df: pd.DataFrame, mapping: dict | None, most_common: dict, bill_range, rate: float = 1.0,
            keep_churned: bool = False):
    """Return (clean customers, notes for the person). Raises NeedsMapping if we cannot match a needed column."""
    guess = guess_columns(df.columns)
    if mapping:
        guess = {**guess, **{f: c for f, c in mapping.items() if f in FIELDS}}
        guess = {f: c for f, c in guess.items() if c in df.columns}
    missing = [f for f, (_, required, _) in FIELDS.items() if required and f not in guess]
    if missing:
        samples = {c: [str(v)[:40] for v in df[c].dropna().head(3)] for c in df.columns}
        raise NeedsMapping(list(df.columns), guess, missing, samples)

    raw = {f: df[c] for f, c in guess.items()}
    out = pd.DataFrame(index=df.index)
    if "customerID" in raw:
        out["customerID"] = raw["customerID"].astype("string").str.strip()
    else:
        out["customerID"] = pd.Series([f"Row {i + 2}" for i in range(len(df))], index=df.index, dtype="string")
    out["tenure"] = _number(raw["tenure"])
    out["MonthlyCharges"] = _number(raw["MonthlyCharges"])
    out["Contract"] = raw["Contract"].map(_contract)
    # An empty cell is a missing value, not "no internet".
    out["InternetService"] = raw["InternetService"].map(lambda v: None if pd.isna(v) else _internet(v))
    out["Contract"] = out["Contract"].where(raw["Contract"].notna(), None)

    notes, keep = [], pd.Series(True, index=df.index)

    def drop(mask, message):
        nonlocal keep
        n = int((mask & keep).sum())
        if n:
            notes.append({"type": "skipped", "count": n, "text": message})
            keep &= ~mask

    if "Churn" in raw and not keep_churned:
        gone = raw["Churn"].astype(str).str.strip().str.lower().isin(["yes", "1", "true", "y"])
        drop(gone, "are marked as already gone, so there is nobody to call")
    drop(out["customerID"].isna(), "have no customer ID")
    drop(out["customerID"].duplicated(), "repeat a customer ID that appears earlier in the file")
    drop(out["tenure"].isna() | (out["tenure"] < 0) | (out["tenure"] > 600), "have a missing or impossible number of months")
    drop(out["MonthlyCharges"].isna() | (out["MonthlyCharges"] <= 0), "have a missing or impossible monthly bill")
    bad = out["Contract"].isna()
    drop(bad, "have a contract type we don't recognise" + (
        f" ({_examples(raw['Contract'][bad & keep].dropna())})" if raw["Contract"][bad & keep].notna().any() else "")
        + ". Use Month-to-month, One year or Two year")
    bad = out["InternetService"].isna()
    drop(bad, "have an internet service we don't recognise" + (
        f" ({_examples(raw['InternetService'][bad & keep].dropna())})" if raw["InternetService"][bad & keep].notna().any() else "")
        + ". Use Fiber optic, DSL or No")

    no_net = out["InternetService"] == "No"
    for field, parse in (("TechSupport", _addon), ("OnlineSecurity", _addon), ("PaymentMethod", _payment)):
        usual = most_common.get(field, "No")
        usual = "No" if usual == ADDON[2] else usual
        label = FIELDS[field][0].lower()
        if field in raw:
            vals = raw[field].map(lambda v: None if pd.isna(v) else parse(v))
            unknown = int((vals.isna() & keep & ~(no_net & (field != "PaymentMethod"))).sum())
            if unknown:
                notes.append({"type": "assumed", "count": unknown,
                              "text": f'have no usable {label} value, so we assumed "{usual}"'})
        else:
            vals = pd.Series(None, index=df.index, dtype=object)
            notes.append({"type": "assumed", "count": 0,
                          "text": f'Your file has no {label} column, so we assumed "{usual}" for everyone. Adding it makes the results more accurate.'})
        vals = vals.where(vals.notna(), usual)
        if field != "PaymentMethod":
            vals = vals.where(~no_net, ADDON[2])
            vals = vals.where(no_net | (vals != ADDON[2]), "No")
        out[field] = vals

    for extra in ("name", "phone"):
        out[extra] = raw[extra].astype("string").str.strip().fillna("") if extra in raw else ""
    if keep_churned and "Churn" in raw:
        out["Churn"] = raw["Churn"]
    out = out[keep].copy()
    if out.empty:
        raise FileProblem("No customers could be used from this file. " + " ".join(
            f"{n['count']:,} rows {n['text']}." for n in notes if n["type"] == "skipped"))
    out["tenure"] = out["tenure"].astype(int)
    lo, hi = bill_range
    model_bill = out["MonthlyCharges"] / rate
    outside = float(((model_bill < lo * 0.8) | (model_bill > hi * 1.2)).mean())
    if outside > 0.2:
        notes.append({"type": "warning", "count": int(outside * len(out)),
                      "text": "have a monthly bill outside the range this system learned from, so treat their risk as a rough guess. "
                              "An admin can check the currency setting or train the system on your own customers"})
    return out.reset_index(drop=True), notes


def scale_free(df, rate):
    """Copy with the bill converted to the scale the model was trained on."""
    X = df.copy()
    X["MonthlyCharges"] = np.asarray(X["MonthlyCharges"], dtype=float) / rate
    return X
