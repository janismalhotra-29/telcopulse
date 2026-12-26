"""Public demo: no login, and every visitor works on a private copy of the sample data.

Turned on with TELCOPULSE_DEMO=on. Uploads, training and settings are off, so nobody can store personal
data or change what the next visitor sees.
"""
import os
import re
import secrets
import shutil
import tempfile
import threading

from fastapi.responses import JSONResponse

from src import config, store

COOKIE = "telcopulse_demo"
MAX_VISITORS = 60  # Each copy is about 2.5 MB. The visitor who has been away longest is removed first.
ALLOWED = re.compile(r"/predict|/api/(what-if|roi-simulation|plan|plan/approve|offers|offers/\d+|offers/\d+/calls|offers/\d+/calls/\d+|experiments/\d+)")
_folder = tempfile.mkdtemp(prefix="telcopulse-demo-")
_visitors, _lock = {}, threading.Lock()


def on():
    return os.environ.get("TELCOPULSE_DEMO", "off").strip().lower() in ("on", "1", "true", "yes")


def _path(token):
    return os.path.join(_folder, token + ".db")


def new_visitor():
    token = secrets.token_hex(16)
    with _lock:
        while len(_visitors) >= MAX_VISITORS:
            oldest = next(iter(_visitors))
            del _visitors[oldest]
            try:
                os.remove(_path(oldest))
            except OSError:
                pass  # Still open in another request. The folder is cleared when the server restarts.
        shutil.copyfile(config.DB_PATH, _path(token))
        _visitors[token] = True
    return token


def _known(token):
    with _lock:
        if token not in _visitors:
            return False
        _visitors[token] = _visitors.pop(token)  # Most recent goes last.
        return True


async def middleware(request, call_next):
    if not on():
        return await call_next(request)
    path, reading = request.url.path, request.method in ("GET", "HEAD")
    if not reading and not ALLOWED.fullmatch(path):
        return JSONResponse({"detail": "This is turned off in the public demo. Run TelcoPulse on your own computer to use it."}, status_code=403)
    token, fresh = request.cookies.get(COOKIE, ""), False
    if not _known(token):
        token = ""
        if path == "/api/me":
            token, fresh = new_visitor(), True
        elif not reading and path.startswith("/api/offers") or path == "/api/plan/approve":
            return JSONResponse({"detail": "Your demo session has ended. Reload the page to start again."}, status_code=409)
    chosen = store.current.set(_path(token) if token else None)
    try:
        response = await call_next(request)
    finally:
        store.current.reset(chosen)
    if fresh:
        secure = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"
        response.set_cookie(COOKIE, token, httponly=True, samesite="lax", secure=secure)
    return response
