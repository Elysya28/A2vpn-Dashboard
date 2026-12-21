"""Enforce per-user Xray Max Devices (distinct client IPs).

Tracks distinct non-loopback client IPs per Xray user from Xray's access log
stream (using trustedXForwardedFor behind Nginx) plus Xray's online-IP
stats API when available. When a user with `xray_max_ip > 0` exceeds their
limit within the sliding active window, they are temporarily removed from Xray
inbounds for `XRAY_MAX_IP_COOLDOWN` seconds and automatically restored once
the cooldown elapses.
"""

import json
import subprocess
import time
from typing import Dict

from app import logger, scheduler, xray
from app.db import GetDB
from app.db.models import User
from app.models.user import UserStatus
from app.utils.xray_online import ACTIVE_IP_WINDOW
from app.utils.xray_online import active_ips as _active_ips
from app.utils.xray_online import blocked_until as _blocked_until
from app.utils.xray_online import ip_to_subnet as _ip_to_subnet
from app.utils.xray_online import is_ignored_ip as _is_ignored_ip
from app.utils.xray_online import lock as _lock
from app.utils.xray_online import observe_xray_log as _observe_xray_log
from config import (
    JOB_LIMIT_XRAY_IP_INTERVAL,
    XRAY_EXECUTABLE_PATH,
    XRAY_MAX_IP_COOLDOWN,
    XRAY_MAX_IP_ENFORCE,
)


def _fetch_api_online_ips() -> Dict[str, Dict[str, float]]:
    """Best-effort query of Xray's statsonlineiplist API."""
    if not xray.core.started:
        return {}
    try:
        proc = subprocess.run(
            [
                XRAY_EXECUTABLE_PATH,
                "api",
                "statsonlineiplist",
                "-s",
                f"{xray.config.api_host}:{xray.config.api_port}",
                "-all",
            ],
            capture_output=True,
            text=True,
            timeout=3,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return {}
        data = json.loads(proc.stdout)
    except Exception:
        return {}

    now = time.monotonic()
    out: Dict[str, Dict[str, float]] = {}
    users_map = data.get("users") if isinstance(data, dict) else None
    if isinstance(users_map, dict):
        for email, info in users_map.items():
            ips = info.get("ips") if isinstance(info, dict) else None
            if isinstance(ips, dict):
                valid = {ip: now for ip in ips if not _is_ignored_ip(ip)}
                if valid:
                    out[email] = valid
    return out


def clear_user_cooldown(user_id: int, email: str = "") -> None:
    """Clear any active cooldown/IP record (e.g. when admin edits a user)."""
    with _lock:
        _blocked_until.pop(user_id, None)
        if email:
            _active_ips.pop(email, None)


def enforce_xray_max_ip() -> None:
    if not XRAY_MAX_IP_ENFORCE or not xray.core.started:
        return

    now = time.monotonic()
    cutoff = now - ACTIVE_IP_WINDOW
    api_ips = _fetch_api_online_ips()

    with _lock:
        for email, ips in api_ips.items():
            bucket = _active_ips.setdefault(email, {})
            bucket.update(ips)

        # Prune expired IP entries
        for email in list(_active_ips.keys()):
            bucket = _active_ips[email]
            for ip in list(bucket.keys()):
                if bucket[ip] < cutoff:
                    del bucket[ip]
            if not bucket:
                del _active_ips[email]

        snapshot = {email: list(ips.keys()) for email, ips in _active_ips.items()}
        due_unblock = [uid for uid, until in _blocked_until.items() if until <= now]
        currently_blocked = set(_blocked_until.keys())

    if not snapshot and not due_unblock:
        return

    try:
        with GetDB() as db:
            # 1. Restore users whose cooldown has finished
            for uid in due_unblock:
                with _lock:
                    _blocked_until.pop(uid, None)
                dbuser = db.query(User).filter(User.id == uid).first()
                if dbuser and dbuser.status == UserStatus.active:
                    with _lock:
                        _active_ips.pop(f"{dbuser.id}.{dbuser.username}", None)
                    xray.operations.add_user(dbuser)
                    logger.info(
                        "Xray max_ip cooldown ended for user %s; restored to Xray",
                        dbuser.username,
                    )

            # 2. Check active users with xray_max_ip configured
            limited_users = (
                db.query(User)
                .filter(
                    User.status == UserStatus.active,
                    User.xray_max_ip.isnot(None),
                    User.xray_max_ip > 0,
                )
                .all()
            )
            for dbuser in limited_users:
                if dbuser.id in currently_blocked:
                    continue
                email = f"{dbuser.id}.{dbuser.username}"
                ips = snapshot.get(email)
                subnets = sorted({_ip_to_subnet(ip) for ip in ips}) if ips else []
                if len(subnets) > dbuser.xray_max_ip:
                    logger.warning(
                        "Xray max_ip exceeded for user %s (%d/%d subnets: %s; IPs: %s); "
                        "suspending Xray access for %ds",
                        dbuser.username,
                        len(subnets),
                        dbuser.xray_max_ip,
                        ", ".join(subnets),
                        ", ".join(sorted(ips)),
                        XRAY_MAX_IP_COOLDOWN,
                    )
                    xray.operations.remove_user(dbuser)
                    with _lock:
                        _blocked_until[dbuser.id] = now + XRAY_MAX_IP_COOLDOWN
                        _active_ips.pop(email, None)
    except Exception:
        logger.exception("Failed during enforce_xray_max_ip")


xray.core.on_log_line(_observe_xray_log)

if XRAY_MAX_IP_ENFORCE:
    scheduler.add_job(
        enforce_xray_max_ip,
        "interval",
        seconds=JOB_LIMIT_XRAY_IP_INTERVAL,
        coalesce=True,
        max_instances=1,
    )
