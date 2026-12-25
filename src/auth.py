"""Sign-in, roles and API keys."""
import hashlib
import hmac
import ipaddress
import os
import re
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, Request

from src import demo
from src.store import db, now

COOKIE = "telcopulse_session"
SESSION_DAYS = 7
MAX_TRIES, LOCK_SECONDS = 5, 300
SETUP_CODE = secrets.token_hex(4)
_failed, _lock = {}, threading.Lock()


def hash_password(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    return salt.hex() + ":" + hashlib.scrypt(password.encode(), salt=salt, n=2 ** 14, r=8, p=1).hex()


def check_password(password, stored):
    return hmac.compare_digest(hash_password(password, bytes.fromhex(stored.split(":")[0])), stored)


_DUMMY = hash_password("not-a-real-password")
_digest = lambda t: hashlib.sha256(t.encode()).hexdigest()  # noqa: E731


def has_users():
    with db() as con:
        return con.execute("SELECT 1 FROM users LIMIT 1").fetchone() is not None


def create_user(username, password, role):
    with db() as con:
        if con.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone():
            raise HTTPException(409, "That username is taken. Choose another.")
        con.execute("INSERT INTO users(username,password,role,created_at) VALUES(?,?,?,?)",
                    (username, hash_password(password), role, now()))


def bootstrap():
    """On a hosted server, set TELCOPULSE_ADMIN_USER and TELCOPULSE_ADMIN_PASSWORD to create the first admin."""
    user, password = os.environ.get("TELCOPULSE_ADMIN_USER"), os.environ.get("TELCOPULSE_ADMIN_PASSWORD")
    if not login_required():
        print("[TelcoPulse] Testing mode: no login on this computer. Set TELCOPULSE_LOGIN=on to require one.", flush=True)
    if not has_users():
        if user and password:
            create_user(user, password, "admin")
        else:
            print(f"[TelcoPulse] No accounts yet. Setup code, needed only from another computer: {SETUP_CODE}", flush=True)


def is_this_computer(request):
    try:
        return ipaddress.ip_address(request.client.host).is_loopback and "x-forwarded-for" not in request.headers
    except (ValueError, AttributeError):
        return False


def sign_in(username, password, address):
    key = (username.lower(), address)
    with _lock:
        tries, since = _failed.get(key, (0, 0))
        if tries >= MAX_TRIES and time.time() - since < LOCK_SECONDS:
            raise HTTPException(429, "Too many wrong passwords. Wait 5 minutes and try again.")
    with db() as con:
        row = con.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
    ok = check_password(password, row["password"] if row else _DUMMY) and row is not None
    with _lock:
        if not ok:
            if len(_failed) > 5000:
                _failed.clear()
            fresh = time.time() - since < LOCK_SECONDS
            _failed[key] = ((tries if fresh else 0) + 1, time.time())
        else:
            _failed.pop(key, None)
    if not ok:
        raise HTTPException(401, "That username and password don't match.")
    token = secrets.token_urlsafe(32)
    expires = (datetime.now(timezone.utc) + timedelta(days=SESSION_DAYS)).isoformat(timespec="seconds")
    with db() as con:
        con.execute("DELETE FROM sessions WHERE expires_at<?", (now(),))
        con.execute("INSERT INTO sessions VALUES(?,?,?)", (_digest(token), row["id"], expires))
    return token


def sign_out(token):
    if token:
        with db() as con:
            con.execute("DELETE FROM sessions WHERE token=?", (_digest(token),))


def login_required():
    """Testing is the default: no login on this computer. Set TELCOPULSE_LOGIN=on before real use."""
    return os.environ.get("TELCOPULSE_LOGIN", "off").strip().lower() in ("on", "1", "true", "yes")


def is_tester(request):
    """Someone testing on the computer that runs the app. Requests sent by other websites do not count."""
    if login_required() or not is_this_computer(request):
        return False
    host = request.headers.get("host", "")
    if re.sub(r":\d+$", "", host) not in ("localhost", "127.0.0.1", "[::1]"):
        return False
    origin = request.headers.get("origin")
    return (origin is None or origin == f"{request.url.scheme}://{host}") and \
        request.headers.get("sec-fetch-site", "none") in ("none", "same-origin")


def session_user(request: Request):
    if demo.on():
        return {"id": 0, "username": "Visitor", "role": "admin"}  # What visitors may change is limited in demo.py.
    if is_tester(request):
        return {"id": 0, "username": "Tester", "role": "admin"}
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    with db() as con:
        row = con.execute("SELECT u.id,u.username,u.role FROM sessions s JOIN users u ON u.id=s.user_id "
                          "WHERE s.token=? AND s.expires_at>?", (_digest(token), now())).fetchone()
    return dict(row) if row else None


def staff(request: Request):
    user = session_user(request)
    if not user:
        raise HTTPException(401, "Sign in to continue.")
    return user


def admin(user=Depends(staff)):
    if user["role"] != "admin":
        raise HTTPException(403, "Only an admin can do this.")
    return user


def staff_or_key(request: Request):
    """People signed in, or another system using an X-API-Key header."""
    key = request.headers.get("x-api-key")
    if key:
        with db() as con:
            row = con.execute("SELECT name FROM api_keys WHERE key_hash=?", (_digest(key),)).fetchone()
        if row:
            return {"username": f"API: {row['name']}", "role": "api"}
        raise HTTPException(401, "This API key is not valid.")
    return staff(request)


def new_api_key(name):
    key = "tp_" + secrets.token_urlsafe(32)
    with db() as con:
        con.execute("INSERT INTO api_keys(name,key_hash,hint,created_at) VALUES(?,?,?,?)", (name, _digest(key), key[-4:], now()))
    return key
