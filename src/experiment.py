"""Do the offers really work? A control group answers it.

When a campaign is approved, one in five of the chosen customers can be left out at random. Both groups were worth
calling, so the main difference between them is the campaign. When the next customer list arrives, we count who is still
a customer in each group. A bigger share in the called group, beyond what luck explains, is the effect of the offers.
"""
import math
import random

from src import config
from src.store import now

SHARE = 0.2  # The same in every campaign, so results from several campaigns can be added together.
SMALLEST = 10
Z = 1.96  # 95% confidence

# True for a customer `c` who must not be called while a test is running.
HELD = ("EXISTS (SELECT 1 FROM experiment_members m JOIN experiments e ON e.id=m.experiment_id "
        "WHERE m.held=1 AND e.settled_at IS NULL AND m.customer_id=c.customer_id)")


def held_now(con):
    return {r[0] for r in con.execute("SELECT m.customer_id FROM experiment_members m JOIN experiments e ON e.id=m.experiment_id "
                                      "WHERE m.held=1 AND e.settled_at IS NULL")}


def start(con, batch_id, ids, user):
    """Leave out a random share of the plan. Returns (customers to call, customers left out)."""
    held = set(random.SystemRandom().sample(ids, max(1, round(len(ids) * SHARE))))
    test = con.execute("INSERT INTO experiments(batch_id,created_at,created_by) VALUES(?,?,?)", (batch_id, now(), user)).lastrowid
    con.executemany("INSERT INTO experiment_members(experiment_id,customer_id,held) VALUES(?,?,?)", [(test, i, int(i in held)) for i in ids])
    return [i for i in ids if i not in held], held


def settle(con, batch_id, filename):
    """Record who is still a customer, once, from the first list that arrives after a campaign.

    Everyone stays in the group they were given, even if nobody reached them. Moving people between groups
    afterwards would make the comparison unfair.
    """
    if filename == config.SAMPLE_NAME:
        return
    here = "SELECT 1 FROM customers c WHERE c.batch_id=:b AND c.customer_id=experiment_members.customer_id"
    for (test,) in con.execute("SELECT id FROM experiments WHERE settled_at IS NULL AND batch_id<>?", (batch_id,)).fetchall():
        q = {"b": batch_id, "t": test}
        total, found = con.execute(f"SELECT COUNT(*), COALESCE(SUM(EXISTS({here})),0) FROM experiment_members WHERE experiment_id=:t", q).fetchone()
        if found * 2 < total:
            continue  # Most of them are missing, so this is a list of other customers and says nothing about the campaign.
        con.execute(f"UPDATE experiment_members SET stayed=EXISTS({here}) WHERE experiment_id=:t", q)
        con.execute("UPDATE experiments SET settled_at=?, settled_file=? WHERE id=?", (now(), filename, test))


def _wilson(k, n):
    p, d = k / n, 1 + Z * Z / n
    mid, half = p + Z * Z / (2 * n), Z * math.sqrt(p * (1 - p) / n + Z * Z / (4 * n * n))
    return (mid - half) / d, (mid + half) / d


def difference(stayed_called, called, stayed_held, held):
    """Difference in the share who stayed, with a 95% range (Newcombe's method, which also works for small groups)."""
    a, b = stayed_called / called, stayed_held / held
    (la, ua), (lb, ub) = _wilson(stayed_called, called), _wilson(stayed_held, held)
    return a - b, a - b - math.hypot(a - la, ub - b), a - b + math.hypot(ua - a, b - lb)


def results(con):
    running = [dict(r) for r in con.execute("SELECT e.id, e.created_at, SUM(m.held=0) AS called, SUM(m.held) AS held FROM experiments e "
                                            "JOIN experiment_members m ON m.experiment_id=e.id WHERE e.settled_at IS NULL GROUP BY e.id ORDER BY e.id DESC")]
    r = con.execute("SELECT COUNT(DISTINCT e.id) AS tests, SUM(m.held=0) AS called, SUM(m.held=0 AND m.stayed) AS called_stayed, SUM(m.held) AS held, "
                    "SUM(m.held AND m.stayed) AS held_stayed FROM experiments e JOIN experiment_members m ON m.experiment_id=e.id "
                    "WHERE e.settled_at IS NOT NULL").fetchone()
    out = {"running": running, "finished": None}
    if r["called"] and r["held"]:
        diff, low, high = difference(r["called_stayed"], r["called"], r["held_stayed"], r["held"])
        out["finished"] = {**dict(r), "called_rate": r["called_stayed"] / r["called"], "held_rate": r["held_stayed"] / r["held"],
                           "difference": round(diff, 4), "low": round(low, 4), "high": round(high, 4), "extra_kept": round(diff * r["called"]),
                           "verdict": "works" if low > 0 else "harms" if high < 0 else "unsure"}
    return out
