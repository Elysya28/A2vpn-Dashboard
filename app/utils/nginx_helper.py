"""Client for the restricted A2vpn Nginx/Certbot host helper."""

from __future__ import annotations

from typing import Iterable, Optional
from urllib.parse import urlparse

import requests

from config import DOMAIN_NGINX_HELPER_SECRET, DOMAIN_NGINX_HELPER_URL


class NginxHelperError(RuntimeError):
    pass


def _base_url() -> Optional[str]:
    parsed = urlparse(DOMAIN_NGINX_HELPER_URL)
    if parsed.scheme != "http":
        return None
    if parsed.hostname not in {"127.0.0.1", "localhost", "::1"}:
        return None
    return DOMAIN_NGINX_HELPER_URL.rstrip("/")


def _request(method: str, path: str, payload: Optional[dict] = None, timeout: int = 30) -> dict:
    base = _base_url()
    if not base:
        raise NginxHelperError("DOMAIN_NGINX_HELPER_URL harus HTTP loopback")
    if not DOMAIN_NGINX_HELPER_SECRET:
        raise NginxHelperError("DOMAIN_NGINX_HELPER_SECRET belum dikonfigurasi")
    try:
        response = requests.request(
            method,
            f"{base}{path}",
            json=payload,
            headers={"X-A2vpn-Nginx-Secret": DOMAIN_NGINX_HELPER_SECRET},
            timeout=timeout,
        )
    except requests.RequestException as err:
        raise NginxHelperError(f"Helper Nginx tidak tersedia: {err}") from err
    try:
        data = response.json()
    except ValueError:
        data = {}
    if response.status_code >= 400:
        detail = data.get("detail") if isinstance(data, dict) else None
        raise NginxHelperError(
            str(detail or f"Helper Nginx merespons HTTP {response.status_code}")
        )
    if not isinstance(data, dict):
        raise NginxHelperError("Respons helper Nginx tidak valid")
    return data


def nginx_status() -> dict:
    try:
        data = _request("GET", "/status", timeout=5)
    except NginxHelperError as err:
        return {
            "available": False,
            "provider": "Nginx + Certbot",
            "error": str(err),
            "managed_domains": [],
            "unmanaged_domains": [],
        }
    return {
        "available": bool(data.get("available")),
        "provider": data.get("provider") or "Nginx + Certbot",
        "error": data.get("error"),
        "managed_domains": data.get("managed_domains") or [],
        "unmanaged_domains": data.get("unmanaged_domains") or [],
    }


def apply_nginx(payload: dict) -> dict:
    # Certificate issuance for a new domain can take a while.
    return _request("POST", "/apply", payload, timeout=240)


def renew_nginx_certificates(domains: Iterable[str]) -> dict:
    return _request(
        "POST", "/renew", {"domains": list(domains)}, timeout=240
    )


def ensure_nginx_routes() -> dict:
    return _request("POST", "/ensure", {}, timeout=240)


def nginx_logs() -> dict:
    return _request("GET", "/logs", timeout=5)
