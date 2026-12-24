"""The campaign planner compared with trying every possible choice."""
from itertools import combinations

import numpy as np
import pytest

from src.planner import choose, curves


def best_possible(value, cost, calls, budget):
    n = len(value)
    return max(value[list(c)].sum() for k in range(calls + 1) for c in combinations(range(n), k) if cost[list(c)].sum() <= budget)


@pytest.mark.parametrize("seed", range(25))
def test_close_to_the_best_possible_plan(seed):
    rng = np.random.default_rng(seed)
    value, cost = rng.uniform(-20, 300, 12), rng.uniform(10, 120, 12)
    calls, budget = int(rng.integers(2, 8)), float(rng.uniform(100, 400))
    got = choose(value, cost, calls, budget)
    assert len(got) <= calls and cost[got].sum() <= budget and (value[got] > 0).all() and len(set(got)) == len(got)
    assert value[got].sum() >= 0.75 * best_possible(value, cost, calls, budget)


def test_exact_when_only_calls_are_limited():
    value = np.array([5.0, 9, 1, 7, -3])
    assert choose(value, np.ones(5), 2, 1e9).tolist() == [1, 3]


def test_planner_curve_is_never_below_the_others():
    rng = np.random.default_rng(0)
    c = curves(rng.uniform(1, 100, 200), rng.uniform(100, 1000, 200))
    for ours, bills, rand in zip(c["planner"], c["biggest_bills"], c["random"]):
        assert ours >= bills - 0.01 and ours >= rand - 0.01
