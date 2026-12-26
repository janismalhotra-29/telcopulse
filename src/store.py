"""SQLite storage for people, uploads, customers, offers and settings."""
import json
import os
import sqlite3
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import datetime, timezone

from src import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password TEXT NOT NULL, role TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS api_keys(id INTEGER PRIMARY KEY, name TEXT NOT NULL, key_hash TEXT UNIQUE NOT NULL, hint TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS batches(id INTEGER PRIMARY KEY, filename TEXT, created_at TEXT, created_by TEXT, rows_in_file INTEGER, notes TEXT, drift TEXT);
CREATE TABLE IF NOT EXISTS customers(batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE, customer_id TEXT NOT NULL,
  name TEXT, phone TEXT, tenure INTEGER, monthly REAL, details TEXT, prob REAL, level TEXT, yearly REAL, expected_loss REAL,
  reasons TEXT, offers TEXT, PRIMARY KEY(batch_id, customer_id));
CREATE TABLE IF NOT EXISTS batch_stats(batch_id INTEGER PRIMARY KEY REFERENCES batches(id) ON DELETE CASCADE, customers INTEGER,
  at_risk INTEGER, high INTEGER, yearly REAL, expected_loss REAL, average_risk REAL);
CREATE INDEX IF NOT EXISTS customers_rank ON customers(batch_id, level, expected_loss DESC);
CREATE TABLE IF NOT EXISTS offers(id INTEGER PRIMARY KEY, customer_id TEXT NOT NULL, name TEXT, phone TEXT, title TEXT, detail TEXT,
  risk_before REAL, risk_after REAL, yearly REAL, yearly_cost REAL, status TEXT NOT NULL, created_by TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS offers_customer ON offers(customer_id);
CREATE UNIQUE INDEX IF NOT EXISTS offers_open ON offers(customer_id) WHERE status IN ('to_call','called');
CREATE TABLE IF NOT EXISTS offer_events(id INTEGER PRIMARY KEY, offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE, customer_id TEXT NOT NULL,
  kind TEXT NOT NULL, note TEXT, call_back_on TEXT, created_by TEXT, created_at TEXT NOT NULL, before TEXT);
CREATE INDEX IF NOT EXISTS events_customer ON offer_events(customer_id);
CREATE INDEX IF NOT EXISTS events_offer ON offer_events(offer_id);
CREATE TABLE IF NOT EXISTS scores(batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE, customer_id TEXT NOT NULL,
  prob REAL, level TEXT, yearly REAL, PRIMARY KEY(batch_id, customer_id));
CREATE TABLE IF NOT EXISTS experiments(id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL, created_at TEXT NOT NULL, created_by TEXT, settled_at TEXT, settled_file TEXT);
CREATE TABLE IF NOT EXISTS experiment_members(experiment_id INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE, customer_id TEXT NOT NULL,
  held INTEGER NOT NULL, stayed INTEGER, PRIMARY KEY(experiment_id, customer_id));
CREATE TABLE IF NOT EXISTS service_stats(batch_id INTEGER PRIMARY KEY REFERENCES batches(id) ON DELETE CASCADE, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS members_customer ON experiment_members(customer_id);
"""
# Columns added after the first version. They are added to databases that already exist.
NEW_COLUMNS = {"attempts": "INTEGER NOT NULL DEFAULT 0", "call_back_on": "TEXT", "left_reason": "TEXT"}
# One row of totals per uploaded list. The totals stay after the customer details of older lists are removed.
STATS = """INSERT OR IGNORE INTO batch_stats SELECT batch_id, COUNT(*), SUM(level<>'LOW'), SUM(level='HIGH'), SUM(yearly),
  SUM(CASE WHEN level<>'LOW' THEN expected_loss ELSE 0 END), AVG(prob) FROM customers GROUP BY batch_id"""
# The risk of each customer in your own lists, so two lists can be compared. The sample list is not kept.
SCORES = """INSERT OR IGNORE INTO scores SELECT c.batch_id, c.customer_id, c.prob, c.level, c.yearly FROM customers c
  JOIN batches b ON b.id=c.batch_id WHERE b.filename<>?"""
STATUSES = ("to_call", "called", "stayed", "left")


current = ContextVar("database", default=None)  # Set per request in the public demo, otherwise the normal database.


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@contextmanager
def db():
    con = sqlite3.connect(current.get() or config.DB_PATH, timeout=15)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    try:
        with con:
            yield con
    finally:
        con.close()


def init():
    os.makedirs(os.path.dirname(os.path.abspath(config.DB_PATH)), exist_ok=True)
    with db() as con:
        con.executescript(SCHEMA)
        have = {r["name"] for r in con.execute("PRAGMA table_info(offers)")}
        for name, kind in NEW_COLUMNS.items():
            if name not in have:
                con.execute(f"ALTER TABLE offers ADD COLUMN {name} {kind}")
        con.execute(STATS)
        con.execute(SCORES, (config.SAMPLE_NAME,))


DEFAULT_SETTINGS = {"currency": "$", "units_per_usd": 1.0, "discount_1yr": 10.0, "discount_2yr": 15.0,
                    "support_cost": 5.0, "security_cost": 4.0}


def get_settings():
    with db() as con:
        saved = {r["key"]: json.loads(r["value"]) for r in con.execute("SELECT * FROM settings")}
    return {**DEFAULT_SETTINGS, **saved}


def save_settings(values):
    with db() as con:
        con.executemany("INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                        [(k, json.dumps(v)) for k, v in values.items()])


def summary():
    """What the database holds, for the Data page."""
    with db() as con:
        n = lambda t: con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]  # noqa: E731
        size = con.execute("SELECT page_count*page_size FROM pragma_page_count(), pragma_page_size()").fetchone()[0]
        lists = con.execute("SELECT b.id, b.filename, b.created_at, b.created_by, s.customers, s.at_risk FROM batches b "
                            "LEFT JOIN batch_stats s ON s.batch_id=b.id ORDER BY b.id DESC LIMIT 12").fetchall()
        return {"size": size, "customers": n("customers"), "offers": n("offers"), "events": n("offer_events"), "lists": n("batches"),
                "recent_lists": [dict(r) for r in lists]}


def backup(path):
    """A complete copy that is safe to make while people are working. Sign-in sessions are left out."""
    with db() as con:
        copy = sqlite3.connect(path)
        try:
            con.backup(copy)
            copy.execute("DELETE FROM sessions")
            copy.commit()
            copy.execute("VACUUM")
        finally:
            copy.close()


def delete_customer(customer_id):
    """Erase one person: details, risk scores, offers and call notes. Totals without names are kept."""
    with db() as con:
        con.execute("PRAGMA secure_delete=ON")  # Overwrite the old bytes instead of only marking them as free.
        found = sum(con.execute(f"DELETE FROM {t} WHERE customer_id=?", (customer_id,)).rowcount
                    for t in ("offer_events", "offers", "scores", "experiment_members", "customers"))
        con.execute("DELETE FROM batches WHERE id=(SELECT MAX(id) FROM batches) AND NOT EXISTS (SELECT 1 FROM customers WHERE batch_id=batches.id)")
    return found > 0


def latest_batch(con):
    return con.execute("SELECT * FROM batches ORDER BY id DESC LIMIT 1").fetchone()


def save_batch(filename, user, rows_in_file, notes, drift, records):
    from src import experiment
    with db() as con:
        bid = con.execute("INSERT INTO batches(filename,created_at,created_by,rows_in_file,notes,drift) VALUES(?,?,?,?,?,?)",
                          (filename, now(), user, rows_in_file, json.dumps(notes), json.dumps(drift))).lastrowid
        con.executemany("INSERT INTO customers VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        [(bid, r["customer_id"], r["name"], r["phone"], r["tenure"], r["monthly"], json.dumps(r["details"]),
                          r["prob"], r["level"], r["yearly"], r["expected_loss"], json.dumps(r["reasons"]), json.dumps(r["offers"]))
                         for r in records])
        con.execute(STATS)
        con.execute(SCORES, (config.SAMPLE_NAME,))
        con.execute("DELETE FROM scores WHERE batch_id NOT IN (SELECT DISTINCT batch_id FROM scores ORDER BY batch_id DESC LIMIT 2)")
        experiment.settle(con, bid, filename)
        # Only the newest file is shown. Older customer details are removed, approved offers are kept.
        con.execute("DELETE FROM customers WHERE batch_id<>?", (bid,))
    return bid
