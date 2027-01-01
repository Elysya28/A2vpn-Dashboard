"""Shared in-memory Xray online-IP and cooldown state.

The enforcement job is loaded by app.jobs' dynamic module loader, while the
admin API imports normal packages. Keeping this state in a regular utility
module ensures both sides observe the same dictionaries instead of executing
the job module twice.
"""

import ipaddress
import re
import threading
from datetime import datetime, timezone
import time
from typing import Dict, List

ACTIVE_IP_WINDOW = 60.0

_LOG_RE = re.compile(
    r"from\s+(?:(?:tcp|udp):)?(?:\[([0-9a-fA-F:]+)\]|([0-9.]+))(?::\d+)?\s+accepted\s+.*email:\s*(\S+)"
)

lock = threading.Lock()
# email ("<id>.<username>") -> {ip: last_seen_monotonic}
active_ips: Dict[str, Dict[str, float]] = {}
# user_id -> unblock_monotonic_ts
blocked_until: Dict[int, float] = {}


def is_ignored_ip(ip: str) -> bool:
    return not ip or ip in ("127.0.0.1", "::1", "0.0.0.0", "::")


def ip_to_subnet(ip: str) -> str:
    """Group IPs by /16 (IPv4) or /48 (IPv6) so mobile CGNAT rotation counts as 1."""
    try:
        addr = ipaddress.ip_address(ip)
        prefix = 16 if addr.version == 4 else 48
        return str(ipaddress.ip_network(f"{addr}/{prefix}", strict=False))
    except ValueError:
        return ip


def observe_xray_log(line: str) -> None:
    if " accepted " not in line or "email:" not in line:
        return
    match = _LOG_RE.search(line)
    if not match:
        return
    ip = match.group(1) or match.group(2)
    email = match.group(3)
    if is_ignored_ip(ip):
        return
    now = time.monotonic()
    with lock:
        bucket = active_ips.setdefault(email, {})
        bucket[ip] = now


def online_snapshot() -> List[dict]:
    """Return active Xray users/IPs and cooldowns for the admin API."""
    now = time.monotonic()
    wall_now = time.time()
    cutoff = now - ACTIVE_IP_WINDOW
    with lock:
        active = {}
        for email, ips in active_ips.items():
            # Keep the most recently seen IP per /16 (IPv4) or /48 (IPv6) subnet
            # so CGNAT rotation on 1 device shows as 1 active IP, matching enforcement.
            by_subnet: Dict[str, tuple[float, str]] = {}
            for ip, seen_at in ips.items():
                if seen_at < cutoff:
                    continue
                subnet = ip_to_subnet(ip)
                prev = by_subnet.get(subnet)
                if prev is None or seen_at > prev[0]:
                    by_subnet[subnet] = (seen_at, ip)
            sessions = []
            for seen_at, ip in sorted(by_subnet.values(), key=lambda pair: pair[1]):
                ts = datetime.fromtimestamp(
                    wall_now - max(0.0, now - seen_at), tz=timezone.utc
                ).isoformat()
                sessions.append({"ip": ip, "last_seen": ts})
            active[email] = sessions
        blocked = {
            user_id: max(0, int(until - now))
            for user_id, until in blocked_until.items()
            if until > now
        }

    by_user_id: Dict[int, dict] = {}
    for email, ips in active.items():
        if not ips:
            continue
        user_id_text, separator, username = email.partition(".")
        if not separator:
            continue
        try:
            user_id = int(user_id_text)
        except ValueError:
            continue
        ip_list = [s["ip"] for s in ips]
        by_user_id[user_id] = {
            "user_id": user_id,
            "username": username,
            "ips": ip_list,
            "ip_sessions": ips,
            "ip_count": len(ip_list),
            "cooldown_remaining_seconds": blocked.pop(user_id, 0),
        }

    # A user in cooldown has been removed from Xray, so they may have no
    # active IPs left in the snapshot. Keep them visible until restored.
    for user_id, remaining in blocked.items():
        by_user_id[user_id] = {
            "user_id": user_id,
            "username": "",
            "ips": [],
            "ip_sessions": [],
            "ip_count": 0,
            "cooldown_remaining_seconds": remaining,
        }

    return sorted(
        by_user_id.values(),
        key=lambda item: (item["username"].lower(), item["user_id"]),
    )
