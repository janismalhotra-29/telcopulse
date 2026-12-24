"""Choose a retention offer for each customer by asking the model what each change would do.

The estimate compares customers who differ only in the changed detail. It shows a pattern in past
customers, not proof that the offer causes them to stay, so the UI always calls it an estimate.
"""
import numpy as np
import pandas as pd

from src.config import FEATURES

DEFAULT_COSTS = {"discount_1yr": 10.0, "discount_2yr": 15.0, "support_cost": 5.0, "security_cost": 4.0}
CALL = {"key": "call", "title": "Friendly check-in call",
        "detail": "Ask how things are going and fix any problem. No discount needed."}


def offer_catalogue(costs):
    c = {**DEFAULT_COSTS, **costs}
    m2m = lambda d: d["Contract"] == "Month-to-month"  # noqa: E731
    net = lambda d: d["InternetService"] != "No"  # noqa: E731
    d1, d2 = c["discount_1yr"], c["discount_2yr"]
    return [
        {"key": "contract_1yr", "title": f"1-year contract with {d1:g}% off", "cost": d1, "discount": d1,
         "detail": f"Move to a 1-year contract and take {d1:g}% off the monthly bill for that year.",
         "applies": m2m, "change": {"Contract": "One year"}},
        {"key": "contract_1yr_support", "title": f"1-year contract with {d1:g}% off, plus free tech support",
         "cost": d1 + c["support_cost"], "discount": d1,
         "detail": f"Move to a 1-year contract, take {d1:g}% off the monthly bill, and add tech support at no charge.",
         "applies": lambda d: m2m(d) & net(d) & (d["TechSupport"] == "No"),
         "change": {"Contract": "One year", "TechSupport": "Yes"}},
        {"key": "contract_2yr", "title": f"2-year contract with {d2:g}% off", "cost": d2, "discount": d2,
         "detail": f"Extend to a 2-year contract and take {d2:g}% off the monthly bill.",
         "applies": lambda d: d["Contract"] == "One year", "change": {"Contract": "Two year"}},
        {"key": "support", "title": "Free tech support for a year", "cost": c["support_cost"], "discount": 0,
         "detail": "Add tech support to their plan at no charge for 12 months.",
         "applies": lambda d: net(d) & (d["TechSupport"] == "No"), "change": {"TechSupport": "Yes"}},
        {"key": "security", "title": "Free online security for a year", "cost": c["security_cost"], "discount": 0,
         "detail": "Add online security to their plan at no charge for 12 months.",
         "applies": lambda d: net(d) & (d["OnlineSecurity"] == "No"), "change": {"OnlineSecurity": "Yes"}},
    ]


def price_offers(pipeline, X_model, yearly, prob, costs):
    """Score every offer for every customer. Returns one list of offers per customer, best first."""
    yearly, prob = np.asarray(yearly, float), np.asarray(prob, float)
    per_customer = [[] for _ in range(len(X_model))]
    for offer in offer_catalogue(costs):
        mask = offer["applies"](X_model).to_numpy()
        if not mask.any():
            continue
        changed = X_model.loc[mask, FEATURES].copy()
        for col, val in offer["change"].items():
            changed[col] = val
        changed["MonthlyCharges"] *= 1 - offer["discount"] / 100
        after = pipeline.predict_proba(changed)[:, 1]
        for i, p_new in zip(np.flatnonzero(mask), after):
            cost = yearly[i] * offer["cost"] / 100
            # Income kept because fewer such customers leave, minus the offer's cost for those who stay.
            gain = (prob[i] - p_new) * yearly[i] - cost * (1 - p_new)
            if p_new < prob[i] - 0.01:
                per_customer[i].append({
                    "key": offer["key"], "title": offer["title"], "detail": offer["detail"],
                    "risk_after": round(float(p_new), 4), "yearly_cost": round(float(cost), 2),
                    "expected_gain": round(float(gain), 2)})
    for i, options in enumerate(per_customer):
        options.sort(key=lambda o: -o["expected_gain"])
        call = {**CALL, "risk_after": None, "yearly_cost": 0.0, "expected_gain": None}
        if options and options[0]["expected_gain"] > 0:
            options.append(call)
        else:
            options.insert(0, call)
    return per_customer


def estimate_savings(metrics, cohort_size=1000, churn_rate=0.265, yearly_bill=780.0, offer_cost=60.0, acceptance_rate=0.3):
    """Savings estimate built on the model's measured hold-out results, not assumed ones."""
    leavers = cohort_size * churn_rate
    reached = leavers * metrics["recall"]
    false_alarms = (cohort_size - leavers) * metrics["false_alarm_rate"]
    kept = reached * acceptance_rate
    # Customers who would have stayed anyway also take the offer, so they are part of its cost.
    cost = (reached + false_alarms) * acceptance_rate * offer_cost
    income = kept * yearly_bill
    return {"cohort_size": cohort_size, "expected_leavers": round(leavers), "leavers_reached": round(reached),
            "customers_contacted": round(reached + false_alarms), "customers_kept": round(kept),
            "income_kept": round(income, 2), "offer_cost": round(cost, 2), "net_gain": round(income - cost, 2)}
