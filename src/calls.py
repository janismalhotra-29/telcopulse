"""The call queue: who to ring now, what happened on each call, and what works."""
import json
import sqlite3

from src.store import now

LEFT_REASONS = ("Price", "Better offer elsewhere", "Network quality", "Customer service", "Moving", "Other")
CALL_RESULTS = ("stayed", "left", "thinking", "no_answer")
STATUS_AFTER = {"stayed": "stayed", "left": "left", "thinking": "called"}
KEEP = ("status", "attempts", "call_back_on", "left_reason")

OPEN = "status IN ('to_call','called')"
# A call-back date decides when to ring again. Without one, only customers who were never reached are ready.
READY = f"({OPEN} AND ((call_back_on IS NOT NULL AND call_back_on<=:today) OR (call_back_on IS NULL AND status='to_call')))"


class Conflict(Exception):
    """Someone else changed this offer, or it is already finished."""


def add_event(con, offer, kind, user, note="", call_back_on=None, before=None):
    return con.execute("INSERT INTO offer_events(offer_id,customer_id,kind,note,call_back_on,created_by,created_at,before) VALUES(?,?,?,?,?,?,?,?)",
                       (offer["id"], offer["customer_id"], kind, note, call_back_on, user, now(), before and json.dumps(before))).lastrowid


def counts(con, today, since):
    q = {"today": today}
    ready = con.execute(f"SELECT COUNT(*) FROM offers WHERE {READY}", q).fetchone()[0]
    return {"ready": ready,
            "call_backs_due": con.execute(f"SELECT COUNT(*) FROM offers WHERE {OPEN} AND call_back_on<=:today", q).fetchone()[0],
            "later": con.execute(f"SELECT COUNT(*) FROM offers WHERE {OPEN}").fetchone()[0] - ready,
            "done_today": con.execute(f"SELECT COUNT(*) FROM offer_events WHERE kind IN ({','.join('?' * len(CALL_RESULTS))}) AND created_at>=?",
                                      (*CALL_RESULTS, since)).fetchone()[0]}


def queue(con, today, limit):
    """Promised call-backs first, then the customers with the most money at stake."""
    ready = con.execute(f"SELECT * FROM offers WHERE {READY} ORDER BY call_back_on IS NULL, call_back_on, yearly*risk_before DESC, id LIMIT :n",
                        {"today": today, "n": limit}).fetchall()
    later = con.execute(f"SELECT * FROM offers WHERE {OPEN} AND NOT {READY} ORDER BY call_back_on IS NULL, call_back_on, id LIMIT :n",
                        {"today": today, "n": limit}).fetchall()
    return [dict(r) for r in ready], [dict(r) for r in later]


def record(con, offer_id, result, user, note, call_back_on, left_reason, seen):
    offer = con.execute("SELECT * FROM offers WHERE id=?", (offer_id,)).fetchone()
    if not offer:
        return None
    if offer["status"] not in ("to_call", "called"):
        raise Conflict("This customer already has a final result. You can change it on the Results page.")
    if seen is not None and seen != offer["attempts"]:
        raise Conflict("Someone else has just called this customer. The queue has been refreshed.")
    con.execute("UPDATE offers SET status=?, attempts=attempts+1, call_back_on=?, left_reason=?, updated_at=? WHERE id=?",
                (STATUS_AFTER.get(result, offer["status"]), call_back_on if result in ("thinking", "no_answer") else None,
                 left_reason if result == "left" else None, now(), offer_id))
    text = "; ".join(x for x in (left_reason if result == "left" else None, note) if x)
    return add_event(con, offer, result, user, text, call_back_on if result in ("thinking", "no_answer") else None, {k: offer[k] for k in KEEP})


def undo(con, offer_id, event_id):
    """Take back the newest call result of an offer."""
    last = con.execute("SELECT * FROM offer_events WHERE offer_id=? ORDER BY id DESC LIMIT 1", (offer_id,)).fetchone()
    if not last or last["id"] != event_id or last["kind"] not in CALL_RESULTS:
        raise Conflict("Something changed after this call, so it can't be undone.")
    before = json.loads(last["before"])
    try:
        con.execute(f"UPDATE offers SET {','.join(k + '=?' for k in KEEP)}, updated_at=? WHERE id=?", (*[before[k] for k in KEEP], now(), offer_id))
    except sqlite3.IntegrityError:
        raise Conflict("This customer has another open offer now, so the call can't be undone.") from None
    con.execute("DELETE FROM offer_events WHERE id=?", (event_id,))


def history(con, customer_ids):
    found = {}
    ids = list(customer_ids)
    for i in range(0, len(ids), 500):
        part = ids[i:i + 500]
        for e in con.execute("SELECT e.id, e.customer_id, e.kind, e.note, e.call_back_on, e.created_by, e.created_at, o.title FROM offer_events e "
                             f"JOIN offers o ON o.id=e.offer_id WHERE e.customer_id IN ({','.join('?' * len(part))}) ORDER BY e.id DESC", part):
            found.setdefault(e["customer_id"], []).append(dict(e))
    return found


def what_works(con):
    """Finished offers grouped by offer, and the reasons people gave for leaving."""
    offers = [dict(r) for r in con.execute("SELECT title AS name, SUM(status='stayed') AS stayed, SUM(status='left') AS left_, COUNT(*) AS known "
                                           "FROM offers WHERE status IN ('stayed','left') GROUP BY title ORDER BY known DESC, title")]
    for o in offers:
        o["left"] = o.pop("left_")
        o["stay_rate"] = round(o["stayed"] / o["known"], 4)
    reasons = [dict(r) for r in con.execute("SELECT left_reason AS name, COUNT(*) AS customers FROM offers WHERE status='left' AND left_reason IS NOT NULL "
                                            "GROUP BY left_reason ORDER BY customers DESC, name")]
    return {"by_offer": offers, "left_reasons": reasons}
