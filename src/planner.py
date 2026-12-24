"""Campaign planner: with this many calls and this much budget, who should the team call?

Each candidate has an expected value and an expected cost. Choosing the best set under two limits is a
knapsack problem. We put a price on each unit of budget and search for the price at which the best
customers just fit, then use any budget left over. This is fast and very close to the true optimum.
"""
import numpy as np


def expected_values(gain, cost, acceptance, call_cost):
    """What one call is worth on average, and what it is likely to use from the budget."""
    return np.asarray(gain, float) * acceptance - call_cost, np.asarray(cost, float) * acceptance


def choose(value, cost, calls, budget):
    """Positions of the chosen customers, most valuable first."""
    value, cost = np.asarray(value, float), np.asarray(cost, float)

    def best(price):
        score = value - price * cost
        order = np.argsort(-score, kind="stable")[:calls]
        return order[(score[order] > 0) & (value[order] > 0)]

    picked = best(0.0)
    if cost[picked].sum() > budget:
        low, high = 0.0, float((value / np.maximum(cost, 1e-9)).max()) + 1
        for _ in range(60):
            mid = (low + high) / 2
            low, high = (mid, high) if cost[best(mid)].sum() > budget else (low, mid)
        picked = best(high)
        left, chosen = budget - cost[picked].sum(), set(picked.tolist())
        for i in np.argsort(-value, kind="stable"):
            if len(chosen) >= calls or value[i] <= 0:
                break
            if i not in chosen and cost[i] <= left:
                chosen.add(int(i))
                left -= cost[i]
        picked = np.array(sorted(chosen), dtype=int)
    return picked[np.argsort(-value[picked], kind="stable")]


def curves(value, yearly, points=40):
    """Total value after n calls for three ways of choosing who to call."""
    value, yearly = np.asarray(value, float), np.asarray(yearly, float)
    n = len(value)
    if not n:
        return {"calls": [], "planner": [], "biggest_bills": [], "random": []}
    at = np.unique(np.linspace(0, n, min(points, n) + 1).round().astype(int))
    total = lambda order: np.concatenate([[0], np.cumsum(value[order])])[at].round(2).tolist()  # noqa: E731
    return {"calls": at.tolist(), "planner": total(np.argsort(-value, kind="stable")),
            "biggest_bills": total(np.argsort(-yearly, kind="stable")), "random": (at * value.mean()).round(2).tolist()}
