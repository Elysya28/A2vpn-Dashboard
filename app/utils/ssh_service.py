"""Client for the Go SSH / SSH-WS sidecar service (ssh-server/).

Two responsibilities:

1. Best-effort calls to the sidecar's internal API (POST /kick,
   GET /stats) authenticated with the shared X-SSH-Service-Secret.
   A failure here must NEVER fail the panel operation: log a warning
   and continue. A live SSH session whose user was disabled/deleted
   dies on its next authentication anyway; the kick only makes it
   immediate.

2. SSH password handling: passwords are stored in PLAINTEXT (no bcrypt)
   so the panel can show and copy them in Host Settings / copy config
   (operator's choice). A value that is already a bcrypt hash (starts
   with "$2b$" or "$2a$", from an account created before plaintext
   storage) is passed through untouched, so an update that does not
   change the password keeps the stored value; the Go sidecar verifies
   both plaintext and bcrypt hashes.
"""

import requests

from app import logger
from app.models.proxy import ProxyTypes, SSHSettings
from config import SSH_SERVICE_API_URL, SSH_SERVICE_SECRET

_TIMEOUT = 2.0

_secret_warning_logged = False


def _check_secret() -> bool:
    """Return True when the SSH service is configured; warn once when it is not."""
    global _secret_warning_logged
    if SSH_SERVICE_SECRET:
        return True
    if not _secret_warning_logged:
        _secret_warning_logged = True
        logger.warning(
            "SSH service secret is not configured (SSH_SERVICE_SECRET is empty); "
            "SSH kick/stats calls are disabled"
        )
    return False


def prepare_ssh_settings(settings: SSHSettings, existing_password: str = "") -> bool:
    """Normalize SSH settings before they are stored in the proxies table.

    Passwords are stored in PLAINTEXT (no bcrypt) so the panel can show
    and copy them in Host Settings / copy config (operator's choice).

    - New password (non-empty) -> stored as-is (plaintext).
    - Empty password -> keep `existing_password` (edit without password change).
    - Value that already is a bcrypt hash ($2b$/$2a$, legacy account
      created before plaintext storage) -> kept as-is; the Go sidecar
      still verifies it with bcrypt.
    - Whitespace-only password -> ValueError (caller turns it into a 400).

    Returns True when the stored password value changed, False when the
    stored value was kept.
    """
    password = settings.password or ""
    if password and not password.strip():
        raise ValueError("SSH password cannot be empty or whitespace only")
    if password:
        return password != existing_password
    if existing_password:
        settings.password = existing_password
    return False


def kick_ssh_user(username: str) -> None:
    """Best-effort: ask the Go SSH service to close all sessions of a user.

    Never raises: on any failure only a warning is logged.
    """
    if not _check_secret():
        return
    try:
        response = requests.post(
            f"{SSH_SERVICE_API_URL}/kick",
            params={"username": username},
            headers={"X-SSH-Service-Secret": SSH_SERVICE_SECRET},
            timeout=_TIMEOUT,
        )
        if response.status_code >= 400:
            logger.warning("Failed to kick SSH user %s: HTTP %s", username, response.status_code)
    except Exception:
        logger.warning("Failed to kick SSH user %s", username)


def _request_ssh_service(method: str, path: str, **kwargs):
    """Call the SSH sidecar and return parsed JSON, or None on any failure."""
    if not _check_secret():
        return None
    try:
        response = requests.request(
            method,
            f"{SSH_SERVICE_API_URL}{path}",
            headers={"X-SSH-Service-Secret": SSH_SERVICE_SECRET},
            timeout=_TIMEOUT,
            **kwargs,
        )
        if response.status_code >= 400:
            logger.warning(
                "SSH service %s %s failed: HTTP %s", method, path, response.status_code
            )
            return None
        data = response.json()
    except Exception:
        logger.warning("SSH service %s %s failed", method, path)
        return None
    return data if isinstance(data, dict) else None


def fetch_ssh_server_status() -> dict | None:
    """GET /status from the Go sidecar, without resetting byte counters."""
    return _request_ssh_service("GET", "/status")


def update_ssh_banner(banner: str) -> dict | None:
    """PUT /banner on the Go sidecar; the new banner applies immediately."""
    return _request_ssh_service("PUT", "/banner", json={"banner": banner})


def kick_ssh_user_result(username: str) -> dict | None:
    """Kick a user and return the sidecar result for the admin API."""
    return _request_ssh_service("POST", "/kick", params={"username": username})


def unblock_ssh_ip(ip: str | None = None, username: str | None = None) -> dict | None:
    """Clear an SSH user's IP-limit cooldown or remove an IP from auth blocklist."""
    params = {}
    if username:
        params["username"] = username
    elif ip:
        params["ip"] = ip
    return _request_ssh_service("POST", "/unblock", params=params)


def fetch_ssh_usage_stats() -> dict:
    """GET /stats -> {"username": delta_bytes}. Used by record_ssh_usages."""
    if not _check_secret():
        return {}
    try:
        response = requests.get(
            f"{SSH_SERVICE_API_URL}/stats",
            headers={"X-SSH-Service-Secret": SSH_SERVICE_SECRET},
            timeout=_TIMEOUT,
        )
        if response.status_code >= 400:
            logger.warning("Failed to fetch SSH usage stats: HTTP %s", response.status_code)
            return {}
        stats = response.json()
    except Exception:
        logger.warning("Failed to fetch SSH usage stats")
        return {}
    if not isinstance(stats, dict):
        logger.warning("SSH usage stats are not a JSON object, ignored")
        return {}
    result = {}
    for username, value in stats.items():
        try:
            result[str(username)] = int(value)
        except (TypeError, ValueError):
            logger.warning("Invalid SSH usage stat for user %s, ignored", username)
    return result


def has_ssh_proxy(proxies) -> bool:
    """True when the given proxies collection contains an SSH proxy.

    Accepts a dict keyed by ProxyTypes (pydantic models) or an
    iterable of DB Proxy rows (with a `.type` attribute).
    """
    if isinstance(proxies, dict):
        return ProxyTypes.SSH in proxies
    return any(getattr(p, "type", None) == ProxyTypes.SSH for p in proxies)


def fetch_ssh_logs() -> dict | None:
    """GET /logs from the Go sidecar."""
    return _request_ssh_service("GET", "/logs")
