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
                rows = con.execute("SELECT customer_id,tenure,monthly,prob,level,yearly,expected_loss,details,reasons,offers FROM customers WHERE batch_id=?",
                                   (batch_id,)).fetchall()
            df = pd.DataFrame([dict(r) for r in rows])
            details = df.pop("details").map(json.loads)
            for col in ("TechSupport", "OnlineSecurity", "PaymentMethod"):
                df[col] = details.map(lambda d, c=col: d[c])
            df["contract"], df["internet"] = details.map(lambda d: d["Contract"]), details.map(lambda d: d["InternetService"])
            df["reasons"] = df["reasons"].map(lambda r: [x["feature"] for x in json.loads(r)["up"]])
            best = df.pop("offers").map(lambda o: json.loads(o)[0])
            df["offer"], df["offer_key"] = best.map(lambda o: o["title"]), best.map(lambda o: o["key"])
            df["gain"], df["cost"] = best.map(lambda o: o["expected_gain"] or 0.0), best.map(lambda o: o["yearly_cost"])
            df["tenure_group"] = pd.cut(df["tenure"], TENURE_EDGES, labels=TENURE_NAMES).astype(str)
            _cache.update(id=batch_id, df=df)
        return _cache["df"]


def forget():
    """Read the list again, after an upload or after a customer was erased."""
    with _lock:
        _cache.clear()


def dashboard(batch_id, chosen, left_out=()):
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

    def network():
        """Customer groups for the 3D scene. One block stands for `per_block` customers with a similar risk."""
        part = df[masks["level"] & masks["tenure_group"]]
        per = max(1, int(np.ceil(len(part) / 150)))
        out = []
        for (contract, internet), g in part.groupby(["contract", "internet"], sort=False):
            p = np.sort(g["prob"].to_numpy())[::-1]
            out.append({"contract": contract, "internet": internet, "customers": len(g), "at_risk": int((g["level"] != "LOW").sum()),
                        "loss": round(float(g["expected_loss"].sum()), 2), "risk": round(float(p.mean()), 4),
                        "blocks": [round(float(p[i:i + per].mean()), 3) for i in range(0, len(p), per)]})
        return {"per_block": per, "groups": sorted(out, key=lambda x: -x["loss"])}

    sel = pick()
    risky = sel[sel["level"] != "LOW"]
    reasons = risky["reasons"].explode().dropna().value_counts()
    # The map shows at most 700 dots so it stays readable. The same customers are picked every time.
    dots = sel if len(sel) <= 700 else sel.sample(700, random_state=1)
    counts = np.histogram(sel["prob"], bins=np.linspace(0, 1, 11))[0]
    return {
        "customers": len(sel), "all_customers": len(df), "at_risk": len(risky), "yearly": round(float(sel["yearly"].sum()), 2),
        "at_risk_yearly": round(float(risky["yearly"].sum()), 2), "expected_loss": round(float(risky["expected_loss"].sum()), 2),
        "average_risk": round(float(sel["prob"].mean()), 4) if len(sel) else None,
        "groups": {d: groups(d) for d in DIMENSIONS},
        "reasons": [{"name": k, "customers": int(v)} for k, v in reasons.items()],
        "spread": [int(c) for c in counts],
        "network": network(),
        "map": [[r.customer_id, r.monthly, round(r.prob * 100, 1), r.level, int(r.tenure)] for r in dots.itertuples()],
        "top_ids": risky[~risky["customer_id"].isin(left_out)].sort_values("expected_loss", ascending=False)["customer_id"].head(6).tolist(),
    }


def previous_list(con, batch):
    """The list before this one, if the two can be compared. Otherwise the reason why not."""
    if batch["filename"] == config.SAMPLE_NAME:
        return None, "sample"
    prev = con.execute("SELECT MAX(batch_id) FROM scores WHERE batch_id<?", (batch["id"],)).fetchone()[0]
    if prev is None:
        return None, "first_list"
    # Lists without customer IDs are numbered by row, and row numbers do not follow a person from month to month.
    named = con.execute("SELECT COUNT(*) FROM scores a JOIN scores b ON b.customer_id=a.customer_id AND b.batch_id=? "
                        "WHERE a.batch_id=? AND a.customer_id NOT GLOB 'Row [0-9]*'", (prev, batch["id"])).fetchone()[0]
    return (prev, None) if named else (None, "no_shared_ids")


def changes(con, batch):
    """What is different from the previous list. People who are gone may have left, or were just not in the file."""
    prev, why = previous_list(con, batch)
    if prev is None:
        return {"available": False, "why": why}
    before = con.execute("SELECT filename, created_at FROM batches WHERE id=?", (prev,)).fetchone()
    both = "FROM scores n JOIN scores p ON p.customer_id=n.customer_id AND p.batch_id=:prev WHERE n.batch_id=:now"
    gone = "FROM scores p WHERE p.batch_id=:prev AND NOT EXISTS (SELECT 1 FROM scores n WHERE n.batch_id=:now AND n.customer_id=p.customer_id)"
    q = {"prev": prev, "now": batch["id"]}
    one = lambda sql: con.execute(sql, q).fetchone()  # noqa: E731
    g = one(f"SELECT COUNT(*), COALESCE(SUM(p.level<>'LOW'),0), COALESCE(SUM(p.yearly),0) {gone}")
    return {"available": True, "previous_file": before["filename"], "previous_at": before["created_at"],
            "moved_up": one(f"SELECT COUNT(*) {both} AND p.level='LOW' AND n.level<>'LOW'")[0],
            "moved_down": one(f"SELECT COUNT(*) {both} AND p.level<>'LOW' AND n.level='LOW'")[0],
            "joined": one("SELECT COUNT(*) FROM scores n WHERE n.batch_id=:now AND NOT EXISTS "
                          "(SELECT 1 FROM scores p WHERE p.batch_id=:prev AND p.customer_id=n.customer_id)")[0],
            "gone": g[0], "gone_flagged": g[1], "gone_yearly": round(g[2], 2)}


def plan(batch_id, busy, calls, budget, acceptance, call_cost):
    """Who to call for the most value. `busy` holds customers who already have an offer."""
    from src import planner
    df = _table(batch_id)
    df = df[(df["level"] != "LOW") & (df["offer_key"] != "call") & ~df["customer_id"].isin(busy)].reset_index(drop=True)
    value, cost = planner.expected_values(df["gain"], df["cost"], acceptance, call_cost)
    picked = planner.choose(value, cost, calls, budget) if len(df) else np.array([], dtype=int)
    chosen = df.iloc[picked]
    offers = chosen["offer"].value_counts()
    called = chosen.groupby(["contract", "internet"], sort=False).size()
    return {"candidates": len(df), "calls": len(picked), "expected_value": round(float(value[picked].sum()), 2),
            "offer_spend": round(float(cost[picked].sum()), 2), "call_spend": round(len(picked) * call_cost, 2),
            "expected_yes": round(len(picked) * acceptance), "offers": [{"name": k, "customers": int(v)} for k, v in offers.items()],
            "groups": [[c, i, int(n)] for (c, i), n in called.items()],
            "curves": planner.curves(value, df["yearly"]), "ids": chosen["customer_id"].tolist()}


JOINED = {"60+": "5+ years ago", "48-59": "4-5 years ago", "36-47": "3-4 years ago", "24-35": "2-3 years ago", "12-23": "1-2 years ago",
          "6-11": "6-11 months ago", "0-5": "Last 6 months"}  # Oldest customers first, so the graph reads from past to present.
SMALL_GROUP = 10


def _uses(df):
    """Which customers use each service."""
    return {"Fibre internet": df["internet"].eq("Fiber optic"), "DSL internet": df["internet"].eq("DSL"), "Tech support": df["TechSupport"].eq("Yes"),
            "Online security": df["OnlineSecurity"].eq("Yes"), "1 or 2 year contract": df["contract"].ne("Month-to-month"),
            "Automatic payment": df["PaymentMethod"].str.contains("automatic", regex=False)}


def snapshot(batch_id):
    """A few totals about one list. They are kept, so later lists can show a trend after the customers themselves are removed."""
    df = _table(batch_id)
    return {"customers": len(df), "income": round(float(df["monthly"].sum()), 2), "at_risk": round(float(df["level"].ne("LOW").mean()), 4),
            "uses": {k: round(float(v.mean()), 4) for k, v in _uses(df).items()}}


def trends(con, batch):
    """What customers use, who uses it, and how that differs between older and newer customers and from list to list."""
    df = _table(batch["id"])
    income, loss = float(df["monthly"].sum()), float(df["expected_loss"].sum())
    services = []
    for name, use in _uses(df).items():
        a, b = df[use], df[~use]
        services.append({"name": name, "customers": len(a), "share": round(len(a) / len(df), 4), "income": round(float(a["monthly"].sum()), 2),
                         "income_share": round(float(a["monthly"].sum()) / income, 4), "loss_share": round(float(a["expected_loss"].sum()) / loss, 4) if loss else None,
                         "risk": round(float(a["prob"].mean()), 4) if len(a) >= SMALL_GROUP else None,
                         "others_risk": round(float(b["prob"].mean()), 4) if len(b) >= SMALL_GROUP else None})
    groups = {g: df[df["tenure_group"] == g] for g in JOINED}

    def shares(test):
        return [round(float(test(g).mean()) * 100, 1) if len(g) >= SMALL_GROUP else None for g in groups.values()]
    joined = {"labels": list(JOINED.values()), "customers": [len(g) for g in groups.values()],
              "extras": {n: shares(lambda g, n=n: _uses(g)[n]) for n in ("Tech support", "Online security", "Automatic payment")},
              "contract": {n: shares(lambda g, n=n: g["contract"].eq(n)) for n in config.CONTRACTS},
              "internet": {n: shares(lambda g, n=n: g["internet"].eq(n)) for n in config.INTERNET}}
    flow = df.groupby(["contract", "internet", "level"]).agg(n=("prob", "size"), y=("yearly", "sum")).reset_index()
    now = snapshot(batch["id"])
    rows = con.execute("SELECT b.id, b.filename, b.created_at, s.data FROM service_stats s JOIN batches b ON b.id=s.batch_id WHERE b.filename<>? "
                       "ORDER BY b.id DESC LIMIT 24", (config.SAMPLE_NAME,)).fetchall()[::-1]
    lists = [{"filename": r["filename"], "created_at": r["created_at"], **json.loads(r["data"])} for r in rows]
    if batch["filename"] != config.SAMPLE_NAME and not any(r["id"] == batch["id"] for r in rows):
        lists.append({"filename": batch["filename"], "created_at": batch["created_at"], **now})  # Uploaded before this page existed.
    return {"has_data": True, "is_sample": batch["filename"] == config.SAMPLE_NAME, "filename": batch["filename"], **now,
            "average_bill": round(income / len(df), 2), "services": services, "joined": joined, "lists": lists,
            "flow": [[r.contract, r.internet, r.level, int(r.n), round(float(r.y), 2)] for r in flow.itertuples()]}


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


@lru_cache(maxsize=2)
def model_checks(_trained_at):
    """How the model behaves on the 1,409 test customers: at every cut-off, and for different groups of people."""
    from src.pipeline import load_training_data
    from src.service import model
    from src.train import split
    a, raw = model(), pd.read_csv(config.DATA_PATH)
    X, y = load_training_data(raw)
    _, X_te, _, y_te = split(X, y)
    p, y_te, who = a["pipeline"].predict_proba(X_te)[:, 1], y_te.to_numpy(), raw.loc[X_te.index]
    rows = []
    for cut in range(5, 91):
        flag = p >= cut / 100
        hit, wrong = int((flag & (y_te == 1)).sum()), int((flag & (y_te == 0)).sum())
        rows.append({"cut": cut, "flagged": hit + wrong, "caught": hit, "missed": int(y_te.sum()) - hit, "false_alarms": wrong,
                     "recall": round(hit / y_te.sum(), 4), "precision": round(hit / (hit + wrong), 4) if hit + wrong else None})
    flag = p >= a["decision_threshold"]
    groups = []
    for name, mask in (("Women", who["gender"] == "Female"), ("Men", who["gender"] == "Male"),
                       ("Under 65", who["SeniorCitizen"] == 0), ("65 and over", who["SeniorCitizen"] == 1),
                       ("With a partner", who["Partner"] == "Yes"), ("No partner", who["Partner"] == "No")):
        m = mask.to_numpy()
        groups.append({"name": name, "customers": int(m.sum()), "left": round(float(y_te[m].mean()), 4), "flagged": round(float(flag[m].mean()), 4),
                       "caught": round(float(flag[m & (y_te == 1)].mean()), 4), "false_alarms": round(float(flag[m & (y_te == 0)].mean()), 4)})
    return {"customers": len(y_te), "left": int(y_te.sum()), "in_use": round(a["decision_threshold"] * 100), "cutoffs": rows, "groups": groups}
