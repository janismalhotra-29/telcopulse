"""TelcoPulse web app and API.

Run from the project folder:  uvicorn src.app:app --port 8000
"""
import csv
import io
import json
import logging
import os
import re
import sqlite3
import tempfile
import threading
import time
from contextlib import asynccontextmanager
from datetime import date, datetime, timezone
from typing import Literal, Optional

import pandas as pd
from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask
from starlette.middleware.gzip import GZipMiddleware

from src import auth, calls, config, demo, experiment, insights, service, store
from src.drift import detect_drift
from src.explain import global_importance
from src.ingest import FIELDS, FileProblem, NeedsMapping, prepare, read_table, scale_free
from src.prescriptive import estimate_savings
from src.store import STATUSES, db, get_settings

log = logging.getLogger("telcopulse")
STARTED = time.time()
METRICS = {"predictions": 0, "seconds": 0.0, "failed": 0}
STATIC = os.path.join(config.BASE_DIR, "src", "static")
_retrain_lock = threading.Lock()
SAMPLE_NAME = config.SAMPLE_NAME


@asynccontextmanager
async def lifespan(_app):
    store.init()
    auth.bootstrap()
    service.model()
    if demo.on() or not auth.login_required():
        load_sample_for_testing()
    yield


app = FastAPI(title="TelcoPulse API", version="3.0.0", lifespan=lifespan,
              description="Find telecom customers who may leave, see why, and choose an offer. "
                          "Other systems can call the endpoints under **For your systems** with an `X-API-Key` header.")
app.add_middleware(GZipMiddleware, minimum_size=2000)  # The 3D engine and long lists travel about four times smaller.
app.mount("/static", StaticFiles(directory=STATIC), name="static")


app.middleware("http")(demo.middleware)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    if not request.url.path.startswith(("/docs", "/redoc")):
        response.headers["Content-Security-Policy"] = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    elif request.url.path.startswith("/static/"):
        response.headers["Cache-Control"] = "no-cache"  # Updates show up without clearing the browser.
    return response


@app.exception_handler(FileProblem)
async def file_problem(_request, exc):
    return JSONResponse({"detail": str(exc)}, status_code=422)


@app.exception_handler(calls.Conflict)
async def call_conflict(_request, exc):
    return JSONResponse({"detail": str(exc)}, status_code=409)


@app.exception_handler(NeedsMapping)
async def needs_mapping(_request, exc):
    fields = {k: {"label": v[0], "required": v[1]} for k, v in FIELDS.items()}
    return JSONResponse({"detail": "Some columns could not be matched.", "needs_mapping": True,
                         "fields": fields, **exc.payload}, status_code=409)


# ---------- Pages ----------
def page():
    return FileResponse(os.path.join(config.BASE_DIR, "src", "templates", "index.html"), headers={"Cache-Control": "no-cache"})


for _path in ("/", "/customers", "/calls", "/planner", "/check", "/analytics", "/trends", "/proof", "/results", "/report", "/model", "/monitoring", "/admin"):
    app.add_api_route(_path, page, include_in_schema=False)


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return FileResponse(os.path.join(STATIC, "icon.svg"), media_type="image/svg+xml")


@app.get("/health", tags=["Status"])
def health():
    try:
        service.model()
    except Exception:
        log.exception("Model could not be loaded")
        return JSONResponse({"status": "model_unavailable"}, status_code=503)
    return {"status": "ok", "uptime_seconds": round(time.time() - STARTED)}


# ---------- Sign-in ----------
class Credentials(BaseModel):
    username: str = Field(min_length=1, max_length=60)
    password: str = Field(min_length=1, max_length=200)


class NewUser(BaseModel):
    username: str = Field(min_length=2, max_length=60, pattern=r"^[\w.@-]+$")
    password: str = Field(min_length=8, max_length=200)


class Setup(NewUser):
    setup_code: str = ""


class TeamMember(NewUser):
    role: Literal["staff", "admin"] = "staff"


def start_session(request, response, username, password):
    token = auth.sign_in(username, password, request.client.host if request.client else "")
    secure = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"
    response.set_cookie(auth.COOKIE, token, max_age=auth.SESSION_DAYS * 86400, httponly=True, samesite="lax", secure=secure)


@app.get("/api/me", include_in_schema=False)
def me(request: Request):
    if not demo.on() and not auth.is_tester(request) and not auth.has_users():
        return {"state": "setup", "needs_code": not auth.is_this_computer(request)}
    user = auth.session_user(request)
    if not user:
        return {"state": "signed_out"}
    s = get_settings()
    return {"state": "signed_in", "username": user["username"], "role": user["role"], "currency": s["currency"], "units_per_usd": s["units_per_usd"],
            "testing": auth.is_tester(request) and not demo.on(), "demo": demo.on()}


@app.post("/api/setup", include_in_schema=False)
def setup(body: Setup, request: Request, response: Response):
    if auth.has_users():
        raise HTTPException(409, "TelcoPulse is already set up. Sign in instead.")
    if not auth.is_this_computer(request) and body.setup_code.strip() != auth.SETUP_CODE:
        raise HTTPException(403, "That setup code is not right. It is printed in the window where the server was started.")
    auth.create_user(body.username, body.password, "admin")
    start_session(request, response, body.username, body.password)
    return {"ok": True}


@app.post("/api/login", include_in_schema=False)
def login(body: Credentials, request: Request, response: Response):
    start_session(request, response, body.username.strip(), body.password)
    return {"ok": True}


@app.post("/api/logout", include_in_schema=False)
def logout(request: Request, response: Response):
    auth.sign_out(request.cookies.get(auth.COOKIE))
    response.delete_cookie(auth.COOKIE)
    return {"ok": True}


# ---------- Uploading customers ----------
def read_upload(file: UploadFile):
    return read_table(file.file.read(config.MAX_UPLOAD_BYTES + 1), file.filename or "")


def clean_table(df, mapping=None):
    a, s = service.model(), get_settings()
    base = a["baseline"]
    return prepare(df, mapping, base["most_common"], base["bill_range"], s["units_per_usd"])


def score_timed(clean):
    start = time.perf_counter()
    try:
        records = service.score(clean, get_settings())
    except Exception:
        METRICS["failed"] += 1
        raise
    METRICS["predictions"] += len(records)
    METRICS["seconds"] += time.perf_counter() - start
    return records


@app.post("/api/upload", include_in_schema=False)
def upload(file: UploadFile = File(...), mapping: str = Form(""), user=Depends(auth.staff)):
    try:
        chosen = json.loads(mapping) if mapping else None
        if chosen is not None and not isinstance(chosen, dict):
            raise ValueError
    except ValueError:
        raise HTTPException(422, "The column choices could not be read. Try again.") from None
    df = read_upload(file)
    clean, notes = clean_table(df, chosen)
    records = score_timed(clean)
    drift = detect_drift(scale_free(clean, get_settings()["units_per_usd"]), service.model()["baseline"])
    store.save_batch(os.path.basename(file.filename or "customers"), user["username"], len(df), notes, drift, records)
    insights.forget()
    with db() as con:
        bid = store.latest_batch(con)["id"]
        con.execute("INSERT OR REPLACE INTO service_stats(batch_id,data) VALUES(?,?)", (bid, json.dumps(insights.snapshot(bid))))
    return overview(user)


@app.post("/api/upload/sample", include_in_schema=False)
def upload_sample(user=Depends(auth.staff)):
    with open(config.SAMPLE_PATH, "rb") as f:
        return upload(UploadFile(io.BytesIO(f.read()), filename=SAMPLE_NAME), "", user)


def load_sample_for_testing():
    """In testing mode the dashboard opens with the sample customers instead of an empty page."""
    with db() as con:
        empty = store.latest_batch(con) is None
    if empty:
        upload_sample({"username": "TelcoPulse"})


@app.get("/api/sample-file", include_in_schema=False)
def sample_file(_user=Depends(auth.staff)):
    return FileResponse(config.SAMPLE_PATH, media_type="text/csv", filename="telcopulse_sample.csv")


# ---------- Customers ----------
def customer_view(r, offers):
    d = {k: r[k] for k in ("customer_id", "name", "phone", "tenure", "monthly", "prob", "level", "yearly", "expected_loss")}
    return {**d, "details": json.loads(r["details"]), "reasons": json.loads(r["reasons"]),
            "offers": json.loads(r["offers"]), "approved": offers.get(r["customer_id"])}


def offers_for(con, ids):
    ids, found = list(ids), {}
    for i in range(0, len(ids), 500):
        part = ids[i:i + 500]
        for o in con.execute(f"SELECT * FROM offers WHERE customer_id IN ({','.join('?' * len(part))}) ORDER BY id", part):
            found[o["customer_id"]] = dict(o)
    return found


@app.get("/api/overview", include_in_schema=False)
def overview(_user=Depends(auth.staff)):
    with db() as con:
        b = store.latest_batch(con)
        if not b:
            return {"has_data": False}
        levels = {k: {"customers": 0, "yearly": 0.0, "expected_loss": 0.0} for k in ("HIGH", "MEDIUM", "LOW")}
        for r in con.execute("SELECT level, COUNT(*) n, SUM(yearly) y, SUM(expected_loss) e FROM customers WHERE batch_id=? GROUP BY level", (b["id"],)):
            levels[r["level"]] = {"customers": r["n"], "yearly": round(r["y"], 2), "expected_loss": round(r["e"], 2)}
        top = con.execute("SELECT * FROM customers c WHERE batch_id=? AND level<>'LOW' AND NOT EXISTS "
                          f"(SELECT 1 FROM offers o WHERE o.customer_id=c.customer_id) AND NOT {experiment.HELD} ORDER BY expected_loss DESC LIMIT 5", (b["id"],)).fetchall()
        waiting = con.execute("SELECT COUNT(*) FROM offers WHERE status='to_call'").fetchone()[0]
    drift = json.loads(b["drift"])
    return {"has_data": True, "filename": b["filename"], "uploaded_at": b["created_at"], "uploaded_by": b["created_by"],
            "rows_in_file": b["rows_in_file"], "customers": sum(v["customers"] for v in levels.values()), "levels": levels,
            "notes": json.loads(b["notes"]), "drift_detected": drift["drift_detected"], "drifted_features": drift["drifted_features"],
            "level_rates": service.model()["levels"], "top": [customer_view(r, {}) for r in top], "waiting_calls": waiting}


@app.get("/api/dashboard", include_in_schema=False)
def dashboard(level: Literal["", "HIGH", "MEDIUM", "LOW"] = "", contract: str = Query("", max_length=40),
              internet: str = Query("", max_length=40), tenure_group: str = Query("", max_length=10), _user=Depends(auth.staff)):
    chosen = {"level": level, "contract": contract, "internet": internet, "tenure_group": tenure_group}
    for k, v in chosen.items():
        if v and v not in insights.DIMENSIONS[k]:
            raise HTTPException(422, "That filter is not one of the choices.")
    with db() as con:
        b = store.latest_batch(con)
        if not b:
            return {"has_data": False}
        d = insights.dashboard(b["id"], chosen, experiment.held_now(con))
        ids = d.pop("top_ids")
        rows = {r["customer_id"]: r for r in con.execute(
            f"SELECT * FROM customers WHERE batch_id=? AND customer_id IN ({','.join('?' * len(ids))})", [b["id"], *ids])}
        found = offers_for(con, ids)
        history = [dict(r) for r in con.execute(
            "SELECT b.filename, b.created_at, s.* FROM batch_stats s JOIN batches b ON b.id=s.batch_id ORDER BY b.id DESC LIMIT 24")][::-1]
        # The sample list says nothing about the company's own trend.
        history = [x for x in history if x["filename"] != SAMPLE_NAME] or history[-1:]
        recent = [dict(r) for r in con.execute("SELECT * FROM offers ORDER BY updated_at DESC, id DESC LIMIT 5")]
    return {"has_data": True, "filename": b["filename"], "is_sample": b["filename"] == SAMPLE_NAME, "chosen": chosen, **d,
            "cuts": [service.model()["decision_threshold"], service.model()["high_threshold"]],
            "top": [customer_view(rows[i], found) for i in ids], "recent_offers": recent, "history": history, "results": results(_user)}


@app.get("/api/customer", include_in_schema=False)
def one_customer(id: str = Query(max_length=200), _user=Depends(auth.staff)):
    with db() as con:
        b = store.latest_batch(con)
        row = b and con.execute("SELECT * FROM customers WHERE batch_id=? AND customer_id=?", (b["id"], id)).fetchone()
        if not row:
            raise HTTPException(404, "This customer is not in the current list.")
        return customer_view(row, offers_for(con, [id]))


@app.get("/api/admin/model-checks", include_in_schema=False)
def model_checks(_user=Depends(auth.admin)):
    return insights.model_checks(service.model()["trained_at"])


@app.get("/api/past-customers", include_in_schema=False)
def past_customers(_user=Depends(auth.staff)):
    return insights.past_customers()


@app.get("/api/proof", include_in_schema=False)
def proof(_user=Depends(auth.staff)):
    """Written by python -m src.proof."""
    return read_json(config.PROOF_PATH, None) or {}


SORTS = {"loss": "expected_loss DESC", "risk": "prob DESC", "bill": "monthly DESC", "newest": "tenure ASC, prob DESC"}


def customer_filter(level, search, show, previous=None):
    where, args = ["batch_id=?"], []
    if level == "at_risk":
        where.append("level<>'LOW'")
    elif level != "all":
        where.append("level=?")
        args.append(level.upper())
    if search:
        like = "%" + search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        where.append("(customer_id LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\')")
        args += [like] * 3
    has = "EXISTS (SELECT 1 FROM offers o WHERE o.customer_id=c.customer_id{})"
    if show == "new":
        where.append("NOT " + has.format("") + " AND NOT " + experiment.HELD)
    elif show == "held":
        where.append(experiment.HELD)
    elif show == "to_call":
        where.append(has.format(" AND o.status='to_call'"))
    elif show == "approved":
        where.append(has.format(""))
    elif show == "moved_up":
        where.append("level<>'LOW' AND EXISTS (SELECT 1 FROM scores s WHERE s.batch_id=? AND s.customer_id=c.customer_id AND s.level='LOW')")
        args.append(previous)
    return " AND ".join(where), args


Level = Literal["at_risk", "high", "medium", "low", "all"]
Show = Literal["any", "new", "to_call", "approved", "moved_up", "held"]


@app.get("/api/customers", include_in_schema=False)
def customers(level: Level = "at_risk", show: Show = "any", search: str = Query("", max_length=100),
              sort: Literal["loss", "risk", "bill", "newest"] = "loss", page: int = Query(1, ge=1), _user=Depends(auth.staff)):
    size = 25
    with db() as con:
        b = store.latest_batch(con)
        if not b:
            return {"has_data": False, "total": 0, "customers": [], "page": 1, "pages": 1}
        where, args = customer_filter(level, search.strip(), show, show == "moved_up" and insights.previous_list(con, b)[0])
        args = [b["id"], *args]
        total = con.execute(f"SELECT COUNT(*) FROM customers c WHERE {where}", args).fetchone()[0]
        rows = con.execute(f"SELECT * FROM customers c WHERE {where} ORDER BY {SORTS[sort]}, customer_id LIMIT ? OFFSET ?",
                           [*args, size, (page - 1) * size]).fetchall()
        found = offers_for(con, [r["customer_id"] for r in rows])
    return {"has_data": True, "total": total, "page": page, "pages": max(1, -(-total // size)),
            "customers": [customer_view(r, found) for r in rows]}


def safe_cell(v):
    """Stop spreadsheet programs from running a customer value as a formula."""
    return "'" + v if isinstance(v, str) and v[:1] in "=+-@\t\r" and v else v


def csv_response(headers, rows, filename):
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(headers)
    w.writerows([[safe_cell(v) for v in r] for r in rows])
    return Response("\ufeff" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@app.get("/api/changes", include_in_schema=False)
def list_changes(_user=Depends(auth.staff)):
    with db() as con:
        b = store.latest_batch(con)
        return insights.changes(con, b) if b else {"available": False, "why": "no_list"}


@app.get("/api/trends", include_in_schema=False)
def company_trends(_user=Depends(auth.staff)):
    with db() as con:
        b = store.latest_batch(con)
        return insights.trends(con, b) if b else {"has_data": False}


@app.get("/api/customer/history", include_in_schema=False)
def customer_history(id: str = Query(max_length=200), _user=Depends(auth.staff)):
    with db() as con:
        return {"events": calls.history(con, [id]).get(id, [])}


@app.get("/api/customers/export", include_in_schema=False)
def export_customers(level: Level = "at_risk", show: Show = "any", search: str = Query("", max_length=100), _user=Depends(auth.staff)):
    with db() as con:
        b = store.latest_batch(con)
        if not b:
            raise HTTPException(404, "Upload a customer file first.")
        where, args = customer_filter(level, search.strip(), show, show == "moved_up" and insights.previous_list(con, b)[0])
        rows = con.execute(f"SELECT * FROM customers c WHERE {where} ORDER BY expected_loss DESC", [b["id"], *args]).fetchall()
    out = []
    for r in rows:
        offer, why = json.loads(r["offers"])[0], json.loads(r["reasons"])["up"]
        out.append([r["customer_id"], r["name"], r["phone"], r["level"].title(), f"{r['prob']:.0%}", r["monthly"], r["tenure"],
                    "; ".join(w["text"] for w in why), offer["title"]])
    return csv_response(["Customer ID", "Name", "Phone", "Risk level", "Chance of leaving", "Monthly bill", "Months as customer",
                         "Why they may leave", "Suggested offer"], out, "customers_to_call.csv")


# ---------- Offers ----------
class Approval(BaseModel):
    customer_ids: list[str] = Field(min_length=1, max_length=500)
    offer_key: Optional[str] = Field(None, description="Leave out to use the suggested offer")


class StatusChange(BaseModel):
    status: Literal["to_call", "called", "stayed", "left"]


@app.post("/api/offers", include_in_schema=False)
def approve(body: Approval, user=Depends(auth.staff)):
    with db() as con:
        approved, skipped = approve_offers(con, body.customer_ids, body.offer_key, user["username"])
        found = offers_for(con, body.customer_ids)
    return {"approved": approved, "skipped": skipped, "offers": found}


def approve_offers(con, ids, offer_key, username):
    """Put customers on the call list. Anyone unknown, or with an open offer already, is skipped."""
    approved, skipped, t = 0, 0, store.now()
    held = experiment.held_now(con)
    if len(ids) == 1 and ids[0] in held:
        raise HTTPException(409, "This customer is in a control group, so don't call them until your next list. To change this, end the test on the Results page.")
    skipped += sum(i in held for i in ids)
    ids = [i for i in ids if i not in held]
    b = store.latest_batch(con)
    for cid in dict.fromkeys(ids):
        r = b and con.execute("SELECT * FROM customers WHERE batch_id=? AND customer_id=?", (b["id"], cid)).fetchone()
        if not r:
            skipped += 1
            continue
        options = json.loads(r["offers"])
        offer = next((o for o in options if o["key"] == offer_key), None) if offer_key else options[0]
        if offer is None:
            raise HTTPException(422, "That offer does not apply to this customer.")
        try:
            con.execute("INSERT INTO offers(customer_id,name,phone,title,detail,risk_before,risk_after,yearly,yearly_cost,status,created_by,created_at,updated_at) "
                        "VALUES(?,?,?,?,?,?,?,?,?,'to_call',?,?,?)",
                        (cid, r["name"], r["phone"], offer["title"], offer["detail"], r["prob"], offer["risk_after"], r["yearly"],
                         offer["yearly_cost"], username, t, t))
            calls.add_event(con, con.execute("SELECT * FROM offers WHERE id=last_insert_rowid()").fetchone(), "approved", username)
            approved += 1
        except sqlite3.IntegrityError:
            skipped += 1
    return approved, skipped


class Plan(BaseModel):
    calls: int = Field(50, ge=1, le=100_000, description="Calls the team can make")
    budget: float = Field(5000, ge=0, description="Yearly budget for offers")
    acceptance_rate: float = Field(0.3, ge=0.01, le=1)
    call_cost: float = Field(0, ge=0)


def make_plan(con, body):
    b = store.latest_batch(con)
    if not b:
        raise HTTPException(404, "Upload a customer list first.")
    busy = {r[0] for r in con.execute("SELECT customer_id FROM offers")} | experiment.held_now(con)
    return b, insights.plan(b["id"], busy, body.calls, body.budget, body.acceptance_rate, body.call_cost)


@app.post("/api/plan", include_in_schema=False)
def plan(body: Plan, _user=Depends(auth.staff)):
    with db() as con:
        b, p = make_plan(con, body)
        ids = p.pop("ids")[:10]
        rows = {r["customer_id"]: r for r in con.execute(
            f"SELECT * FROM customers WHERE batch_id=? AND customer_id IN ({','.join('?' * len(ids))})", [b["id"], *ids])}
    return {**p, "first": [customer_view(rows[i], {}) for i in ids]}


class ApprovedPlan(Plan):
    control_group: bool = Field(False, description="Leave out one in five at random, to measure what the offers change")


@app.post("/api/plan/approve", include_in_schema=False)
def approve_plan(body: ApprovedPlan, user=Depends(auth.staff)):
    with db() as con:
        b, p = make_plan(con, body)
        ids, held = p["ids"], ()
        if body.control_group:
            if len(ids) < experiment.SMALLEST:
                raise HTTPException(422, f"A control group needs at least {experiment.SMALLEST} customers in the plan.")
            if any(re.fullmatch(r"Row \d+", i) for i in ids):
                raise HTTPException(422, "A control group needs customer IDs, so your next list can show who stayed. Add an ID column and upload again.")
            ids, held = experiment.start(con, b["id"], ids, user["username"])
        approved, skipped = approve_offers(con, ids, None, user["username"])
    return {"approved": approved, "skipped": skipped, "held_back": len(held)}


@app.delete("/api/experiments/{test_id}", include_in_schema=False)
def end_test(test_id: int, _user=Depends(auth.staff)):
    """Stop a running test, so the customers who were left out can be called."""
    with db() as con:
        if not con.execute("DELETE FROM experiments WHERE id=? AND settled_at IS NULL", (test_id,)).rowcount:
            raise HTTPException(409, "This test has already finished.")
    return {"ok": True}


@app.patch("/api/offers/{offer_id}", include_in_schema=False)
def set_status(offer_id: int, body: StatusChange, user=Depends(auth.staff)):
    with db() as con:
        try:
            done = con.execute("UPDATE offers SET status=?, call_back_on=NULL, left_reason=CASE WHEN ?='left' THEN left_reason END, updated_at=? WHERE id=?",
                               (body.status, body.status, store.now(), offer_id)).rowcount
        except sqlite3.IntegrityError:
            raise HTTPException(409, "This customer already has another open offer.") from None
        if not done:
            raise HTTPException(404, "This offer no longer exists.")
        offer = dict(con.execute("SELECT * FROM offers WHERE id=?", (offer_id,)).fetchone())
        calls.add_event(con, offer, "set_" + body.status, user["username"])
        return offer


@app.delete("/api/offers/{offer_id}", include_in_schema=False)
def cancel(offer_id: int, _user=Depends(auth.staff)):
    with db() as con:
        if not con.execute("DELETE FROM offers WHERE id=? AND status='to_call'", (offer_id,)).rowcount:
            raise HTTPException(409, "This customer has already been called, so the offer can't be undone.")
    return {"ok": True}


# ---------- Call queue ----------
class CallResult(BaseModel):
    result: Literal["stayed", "left", "thinking", "no_answer"]
    note: str = Field("", max_length=500)
    call_back_on: Optional[date] = None
    left_reason: Optional[Literal[calls.LEFT_REASONS]] = None
    attempts_seen: Optional[int] = Field(None, description="Stops two people from recording the same call")


@app.get("/api/calls", include_in_schema=False)
def call_queue(today: Optional[date] = None, since: Optional[datetime] = None, size: int = Query(50, ge=0, le=200), _user=Depends(auth.staff)):
    """Offers to call now and later. The browser sends its own date, because the server may be in another time zone."""
    today = (today or date.today()).isoformat()
    since = (since or datetime.now().replace(hour=0, minute=0, second=0)).astimezone(timezone.utc).isoformat(timespec="seconds")
    with db() as con:
        out = {"counts": calls.counts(con, today, since), "left_reasons": calls.LEFT_REASONS}
        if not size:
            return out
        ready, later = calls.queue(con, today, size)
        ids = [o["customer_id"] for o in ready + later]
        b, people, past = store.latest_batch(con), {}, calls.history(con, ids)
        for i in range(0, len(ids) if b else 0, 500):
            part = ids[i:i + 500]
            for r in con.execute(f"SELECT * FROM customers WHERE batch_id=? AND customer_id IN ({','.join('?' * len(part))})", [b["id"], *part]):
                people[r["customer_id"]] = customer_view(r, {})
    for o in ready + later:
        o["customer"], o["history"] = people.get(o["customer_id"]), past.get(o["customer_id"], [])
    return {**out, "ready": ready, "later": later}


@app.post("/api/offers/{offer_id}/calls", include_in_schema=False)
def record_call(offer_id: int, body: CallResult, user=Depends(auth.staff)):
    if body.result == "thinking" and not body.call_back_on:
        raise HTTPException(422, "Choose a day to call back.")
    with db() as con:
        event = calls.record(con, offer_id, body.result, user["username"], body.note.strip(), body.call_back_on and body.call_back_on.isoformat(),
                             body.left_reason, body.attempts_seen)
        if event is None:
            raise HTTPException(404, "This offer no longer exists.")
    return {"event_id": event}


@app.delete("/api/offers/{offer_id}/calls/{event_id}", include_in_schema=False)
def undo_call(offer_id: int, event_id: int, _user=Depends(auth.staff)):
    with db() as con:
        calls.undo(con, offer_id, event_id)
    return {"ok": True}


@app.get("/api/offers", tags=["For your systems"])
def list_offers(status: Optional[Literal["to_call", "called", "stayed", "left"]] = None, page: int = Query(1, ge=1),
                size: int = Query(50, ge=1, le=500), _user=Depends(auth.staff_or_key)):
    """Approved offers, newest first. A CRM can read this to create call tasks."""
    where, args = ("WHERE status=?", [status]) if status else ("", [])
    with db() as con:
        total = con.execute(f"SELECT COUNT(*) FROM offers {where}", args).fetchone()[0]
        rows = con.execute(f"SELECT * FROM offers {where} ORDER BY id DESC LIMIT ? OFFSET ?", [*args, size, (page - 1) * size]).fetchall()
    return {"total": total, "page": page, "pages": max(1, -(-total // size)), "offers": [dict(r) for r in rows]}


@app.get("/api/offers/export", include_in_schema=False)
def export_offers(_user=Depends(auth.staff)):
    names = {"to_call": "To call", "called": "Called", "stayed": "Stayed", "left": "Left"}
    with db() as con:
        rows = con.execute("SELECT * FROM offers ORDER BY id DESC").fetchall()
    return csv_response(["Customer ID", "Name", "Phone", "Offer", "Status", "Yearly bill", "Approved by", "Approved on", "Last change",
                         "Calls made", "Call back on", "Reason for leaving"],
                        [[r["customer_id"], r["name"], r["phone"], r["title"], names[r["status"]], r["yearly"], r["created_by"],
                          r["created_at"], r["updated_at"], r["attempts"], r["call_back_on"], r["left_reason"]] for r in rows], "offers.csv")


@app.get("/api/results", include_in_schema=False)
def results(_user=Depends(auth.staff)):
    counts = {s: {"offers": 0, "yearly": 0.0, "cost": 0.0} for s in STATUSES}
    with db() as con:
        for r in con.execute("SELECT status, COUNT(*) n, SUM(yearly) y, SUM(yearly_cost) c FROM offers GROUP BY status"):
            counts[r["status"]] = {"offers": r["n"], "yearly": round(r["y"], 2), "cost": round(r["c"], 2)}
        works = {**calls.what_works(con), "experiment": experiment.results(con)}
    total = sum(v["offers"] for v in counts.values())
    known = counts["stayed"]["offers"] + counts["left"]["offers"]
    return {"total": total, "counts": counts, "known": known, **works,
            "stay_rate": round(counts["stayed"]["offers"] / known, 4) if known else None}


# ---------- For your systems ----------
class CustomerData(BaseModel):
    tenure: int = Field(ge=0, le=600, description="Months as a customer", examples=[12])
    MonthlyCharges: float = Field(gt=0, description="Monthly bill", examples=[70.0])
    Contract: Literal["Month-to-month", "One year", "Two year"] = "Month-to-month"
    InternetService: Literal["Fiber optic", "DSL", "No"] = "Fiber optic"
    TechSupport: Literal["Yes", "No", "No internet service"] = "No"
    OnlineSecurity: Literal["Yes", "No", "No internet service"] = "No"
    PaymentMethod: Literal["Electronic check", "Mailed check", "Bank transfer (automatic)", "Credit card (automatic)"] = "Electronic check"

    def row(self):
        d = self.model_dump(include=set(config.FEATURES))
        for f in ("TechSupport", "OnlineSecurity"):
            if d["InternetService"] == "No":
                d[f] = "No internet service"
            elif d[f] == "No internet service":
                d[f] = "No"
        return d


@app.post("/predict", tags=["For your systems"])
def predict(customer: CustomerData, _user=Depends(auth.staff_or_key)):
    """Score one customer. `level` is HIGH, MEDIUM or LOW; `will_likely_leave` is true for HIGH and MEDIUM."""
    r = score_timed(pd.DataFrame([customer.row()]))[0]
    a = service.model()
    return {"probability": r["prob"], "level": r["level"], "will_likely_leave": r["level"] != "LOW",
            "decision_threshold": a["decision_threshold"], "yearly_bill": r["yearly"], "reasons": r["reasons"], "offers": r["offers"]}


@app.post("/predict/bulk", tags=["For your systems"])
def predict_bulk(file: UploadFile = File(...), _user=Depends(auth.staff_or_key)):
    """Score a CSV or Excel file and get every result back. Nothing is saved and no offers are created."""
    df = read_upload(file)
    clean, notes = clean_table(df)
    records = score_timed(clean)
    counts = {k: sum(r["level"] == k for r in records) for k in ("HIGH", "MEDIUM", "LOW")}
    return {"rows_in_file": len(df), "customers_scored": len(records), "levels": counts, "notes": notes, "customers": records}


class WhatIf(CustomerData):
    proposed_contract: Literal["Month-to-month", "One year", "Two year"] = "One year"
    discount_monthly: float = Field(0, ge=0)
    add_tech_support: bool = False


@app.post("/api/what-if", tags=["For your systems"])
def what_if(req: WhatIf, _user=Depends(auth.staff_or_key)):
    """Estimate the risk after a change of contract, price or support. Both numbers come straight from the model."""
    if req.discount_monthly >= req.MonthlyCharges:
        raise HTTPException(422, "The discount must be smaller than the monthly bill.")
    before = req.row()
    after = {**before, "Contract": req.proposed_contract, "MonthlyCharges": req.MonthlyCharges - req.discount_monthly}
    if req.add_tech_support and req.InternetService != "No":
        after["TechSupport"] = "Yes"
    s = get_settings()
    p0, p1 = service.probability(before, s), service.probability(after, s)
    a = service.model()
    return {"risk_before": round(p0, 4), "level_before": service.level(p0, a), "risk_after": round(p1, 4),
            "level_after": service.level(p1, a), "yearly_discount": round(req.discount_monthly * 12, 2)}


# ---------- Admin ----------
def read_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


@app.get("/api/admin/model", include_in_schema=False)
def model_info(_user=Depends(auth.admin)):
    from src.train import public_summary
    a = service.model()
    with db() as con:
        b = store.latest_batch(con)
    importance = read_json(config.GLOBAL_SHAP_PATH, None) or global_importance(a)
    n = METRICS["predictions"]
    return {**public_summary(a), "importance": importance["global_importance"],
            "history": read_json(config.TRAINING_HISTORY_PATH, [])[::-1][:10],
            "drift": {**json.loads(b["drift"]), "filename": b["filename"]} if b else None,
            "service": {"predictions": n, "ms_per_customer": round(METRICS["seconds"] / n * 1000, 2) if n else None,
                        "failed": METRICS["failed"], "uptime_seconds": round(time.time() - STARTED)}}


@app.get("/api/admin/mlflow", include_in_schema=False)
def mlflow_runs(_user=Depends(auth.admin)):
    """Runs recorded in mlflow.db. A value that was never logged is returned as null."""
    path = os.path.join(config.BASE_DIR, "mlflow.db")
    if not os.path.exists(path):
        return {"runs": []}
    con = sqlite3.connect(path)
    try:
        rows = con.execute("""
            SELECT r.run_uuid, e.name, r.start_time,
              (SELECT value FROM tags t WHERE t.run_uuid=r.run_uuid AND t.key='mlflow.runName'),
              (SELECT value FROM metrics m WHERE m.run_uuid=r.run_uuid AND m.key='roc_auc' LIMIT 1),
              (SELECT value FROM metrics m WHERE m.run_uuid=r.run_uuid AND m.key='recall' LIMIT 1)
            FROM runs r JOIN experiments e ON e.experiment_id=r.experiment_id
            WHERE r.status='FINISHED' AND e.name LIKE 'TelcoPulse%' ORDER BY r.start_time DESC LIMIT 50""").fetchall()
    except sqlite3.Error:
        log.exception("mlflow.db could not be read")
        return {"runs": []}
    finally:
        con.close()
    return {"runs": [{"id": r[0][:8], "experiment": r[1], "started": r[2], "name": r[3], "roc_auc": r[4], "recall": r[5]} for r in rows]}


@app.post("/api/admin/retrain", include_in_schema=False)
def retrain_model(file: UploadFile = File(...), _user=Depends(auth.admin)):
    from src.retrain import retrain
    df = read_upload(file)
    if not _retrain_lock.acquire(blocking=False):
        raise HTTPException(409, "Training is already running. Wait for it to finish.")
    try:
        return retrain(df, os.path.basename(file.filename or "upload"), get_settings()["units_per_usd"])
    finally:
        _retrain_lock.release()


class Savings(BaseModel):
    cohort_size: int = Field(1000, ge=10, le=10_000_000)
    churn_rate: float = Field(0.265, ge=0.01, le=0.9)
    yearly_bill: float = Field(780, gt=0)
    offer_cost: float = Field(60, ge=0)
    acceptance_rate: float = Field(0.3, ge=0, le=1)


@app.post("/api/roi-simulation", include_in_schema=False)
def savings(req: Savings, _user=Depends(auth.staff)):
    return estimate_savings(service.model()["metrics"], **req.model_dump())


class Settings(BaseModel):
    currency: str = Field(min_length=1, max_length=4)
    units_per_usd: float = Field(gt=0, le=1_000_000)
    discount_1yr: float = Field(ge=0, le=60)
    discount_2yr: float = Field(ge=0, le=60)
    support_cost: float = Field(ge=0, le=60)
    security_cost: float = Field(ge=0, le=60)


@app.get("/api/admin/settings", include_in_schema=False)
def read_settings(_user=Depends(auth.admin)):
    return get_settings()


@app.put("/api/admin/settings", include_in_schema=False)
def write_settings(body: Settings, _user=Depends(auth.admin)):
    store.save_settings(body.model_dump())
    return get_settings()


# ---------- Data ----------
@app.get("/api/admin/data", include_in_schema=False)
def data_summary(_user=Depends(auth.admin)):
    return store.summary()


@app.get("/api/admin/backup", include_in_schema=False)
def download_backup(_user=Depends(auth.admin)):
    if demo.on():
        raise HTTPException(403, "Backups are turned off in the public demo.")
    handle, path = tempfile.mkstemp(suffix=".db")
    os.close(handle)
    try:
        store.backup(path)
    except Exception:
        os.remove(path)
        raise
    return FileResponse(path, media_type="application/octet-stream", filename=f"telcopulse-backup-{date.today()}.db",
                        background=BackgroundTask(os.remove, path))


@app.delete("/api/customer", include_in_schema=False)
def erase_customer(id: str = Query(max_length=200), user=Depends(auth.admin)):
    if not store.delete_customer(id):
        raise HTTPException(404, "There is no data about this customer.")
    insights.forget()
    log.info("%s erased one customer's data", user["username"])
    return {"ok": True}


@app.get("/api/admin/team", include_in_schema=False)
def team(_user=Depends(auth.admin)):
    with db() as con:
        return {"users": [dict(r) for r in con.execute("SELECT id,username,role,created_at FROM users ORDER BY id")],
                "keys": [dict(r) for r in con.execute("SELECT id,name,hint,created_at FROM api_keys ORDER BY id")]}


@app.post("/api/admin/team", include_in_schema=False)
def add_member(body: TeamMember, _user=Depends(auth.admin)):
    auth.create_user(body.username, body.password, body.role)
    return {"ok": True}


@app.delete("/api/admin/team/{user_id}", include_in_schema=False)
def remove_member(user_id: int, user=Depends(auth.admin)):
    if user_id == user["id"]:
        raise HTTPException(409, "You can't remove your own account.")
    with db() as con:
        con.execute("DELETE FROM users WHERE id=?", (user_id,))
    return {"ok": True}


class KeyName(BaseModel):
    name: str = Field(min_length=1, max_length=60)


@app.post("/api/admin/keys", include_in_schema=False)
def add_key(body: KeyName, _user=Depends(auth.admin)):
    return {"key": auth.new_api_key(body.name.strip())}


@app.delete("/api/admin/keys/{key_id}", include_in_schema=False)
def remove_key(key_id: int, _user=Depends(auth.admin)):
    with db() as con:
        con.execute("DELETE FROM api_keys WHERE id=?", (key_id,))
    return {"ok": True}
