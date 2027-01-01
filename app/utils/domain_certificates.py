"""Domain inventory and TLS certificate maintenance for the A2vpn panel.

The panel does not own the public TLS terminator. In the supported A2vpn
deployment Nginx runs on the host and Certbot manages certificates through
the restricted Nginx helper. This module therefore has a deliberately narrow job:

* discover configured public domains from Host Settings (plus the panel /
  subscription domain and optional operator-provided extras);
* read the certificate each domain currently serves on TCP 443;
* ask the loopback-only Nginx helper to renew certificates that are inside
  the renewal window with Certbot, then reload Nginx.

Healthy certificates are intentionally skipped, so a monthly check does not
force unnecessary ACME issuance.
"""

from __future__ import annotations

import json
import os
import socket
import ssl
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, Iterable, List, Optional
from cryptography import x509
from cryptography.x509.oid import NameOID

from app.db import models as db_models
from app.utils.domain_manager_state import load_manager_state
from app.utils.domain_names import dns_addresses as _dns_addresses
from app.utils.domain_names import normalize_domain, split_domains as _split_domains
from app.utils.nginx_helper import nginx_status, renew_nginx_certificates
from config import (
    DOMAIN_AUTO_RENEW,
    DOMAIN_CERT_STATE_FILE,
    DOMAIN_EXTRA_DOMAINS,
    DOMAIN_PANEL_DOMAIN,
    DOMAIN_RENEW_BEFORE_DAYS,
    XRAY_SUBSCRIPTION_URL_PREFIX,
)

_state_lock = threading.Lock()
_renew_lock = threading.Lock()


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _iso(value: Optional[datetime]) -> Optional[str]:
    return value.astimezone(timezone.utc).isoformat() if value else None


def collect_domains(db) -> List[dict]:
    """Return deduplicated configured domains with their panel roles."""
    found: Dict[str, dict] = {}

    def add(domain: Optional[str], role: str, detail: str = "") -> None:
        normalized = normalize_domain(domain)
        if not normalized:
            return
        item = found.setdefault(
            normalized,
            {"domain": normalized, "roles": [], "sources": []},
        )
        if role not in item["roles"]:
            item["roles"].append(role)
        source = detail or role
        if source not in item["sources"]:
            item["sources"].append(source)

    manager_state = load_manager_state()
    add(manager_state.get("panel_domain") or DOMAIN_PANEL_DOMAIN, "Panel", "Panel domain")
    add(manager_state.get("panel_alias_domain"), "Panel Alias", "Previous panel domain")
    add(manager_state.get("ssh_domain"), "SSH", "Domain Manager")
    for tag, domain in (manager_state.get("inbound_domains") or {}).items():
        add(domain, str(tag), "Domain Manager")
    add(XRAY_SUBSCRIPTION_URL_PREFIX, "Subscription", "Subscription URL")
    for domain in _split_domains(DOMAIN_EXTRA_DOMAINS):
        add(domain, "Custom", "DOMAIN_EXTRA_DOMAINS")

    host_rows = (
        db.query(db_models.ProxyHost)
        .join(db_models.ProxyInbound)
        .order_by(db_models.ProxyHost.id)
        .all()
    )
    for host in host_rows:
        tag = host.inbound.tag if host.inbound else "Host"
        role = "SSH" if tag == "SSH" else tag
        detail = f"{tag}: {host.remark}"
        add(host.address, role, detail)
        for domain in _split_domains(host.sni):
            add(domain, role, f"{detail} (SNI)")
        for domain in _split_domains(host.host):
            add(domain, role, f"{detail} (Host)")

    return [found[key] for key in sorted(found)]


def _state_path() -> Path:
    if DOMAIN_CERT_STATE_FILE:
        return Path(DOMAIN_CERT_STATE_FILE)
    a2vpn_dir = Path("/var/lib/a2vpn")
    if a2vpn_dir.is_dir():
        return a2vpn_dir / "domain-certificates.json"
    return Path("domain-certificates.json")


def load_state() -> dict:
    state = {
        "auto_renew": bool(DOMAIN_AUTO_RENEW),
        "last_check_at": None,
        "last_renew_at": None,
        "last_result": None,
    }
    try:
        raw = json.loads(_state_path().read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            state.update({key: raw[key] for key in state if key in raw})
    except (OSError, ValueError):
        pass
    return state


def save_state(state: dict) -> None:
    path = _state_path()
    with _state_lock:
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            temp_path = path.with_suffix(path.suffix + ".tmp")
            temp_path.write_text(
                json.dumps(state, indent=2, sort_keys=True), encoding="utf-8"
            )
            os.replace(temp_path, path)
        except OSError:
            # Certificate status remains useful even if the panel filesystem
            # is read-only; the API reports the in-memory/default state.
            pass


def set_auto_renew(enabled: bool) -> dict:
    state = load_state()
    state["auto_renew"] = bool(enabled)
    save_state(state)
    return state


def next_monthly_check(now: Optional[datetime] = None) -> datetime:
    """Next scheduled bi-monthly auto-renew check (1st of Jan/Mar/May/Jul/Sep/Nov at 03:00 UTC)."""
    current = now or _utcnow()
    for month in (1, 3, 5, 7, 9, 11):
        candidate = datetime(current.year, month, 1, 3, 0, tzinfo=timezone.utc)
        if candidate > current:
            return candidate
    return datetime(current.year + 1, 1, 1, 3, 0, tzinfo=timezone.utc)



def _issuer_name(cert: x509.Certificate) -> str:
    attrs = cert.issuer.get_attributes_for_oid(NameOID.ORGANIZATION_NAME)
    if attrs:
        return attrs[0].value
    attrs = cert.issuer.get_attributes_for_oid(NameOID.COMMON_NAME)
    return attrs[0].value if attrs else cert.issuer.rfc4514_string()


def _certificate_domains(cert: x509.Certificate) -> List[str]:
    try:
        san = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName)
        return san.value.get_values_for_type(x509.DNSName)
    except x509.ExtensionNotFound:
        return []


def check_certificate(item: dict) -> dict:
    domain = item["domain"]
    result = {
        **item,
        "dns_addresses": _dns_addresses(domain),
        "certificate_status": "error",
        "issuer": None,
        "not_before": None,
        "not_after": None,
        "days_remaining": None,
        "certificate_domains": [],
        "renewal_due": True,
        "error": None,
    }
    context = ssl.create_default_context()
    try:
        with socket.create_connection((domain, 443), timeout=5) as sock:
            with context.wrap_socket(sock, server_hostname=domain) as tls_sock:
                der = tls_sock.getpeercert(binary_form=True)
        if not der:
            raise ssl.SSLError("Server tidak mengirim certificate")
        cert = x509.load_der_x509_certificate(der)
        not_before = cert.not_valid_before_utc
        not_after = cert.not_valid_after_utc
        days_remaining = (not_after - _utcnow()).days
        result.update(
            {
                "issuer": _issuer_name(cert),
                "not_before": _iso(not_before),
                "not_after": _iso(not_after),
                "days_remaining": days_remaining,
                "certificate_domains": _certificate_domains(cert),
                "renewal_due": days_remaining <= DOMAIN_RENEW_BEFORE_DAYS,
                "certificate_status": (
                    "expired"
                    if days_remaining < 0
                    else "expiring"
                    if days_remaining <= DOMAIN_RENEW_BEFORE_DAYS
                    else "valid"
                ),
            }
        )
    except Exception as err:  # DNS, TCP, TLS and parsing failures are status data.
        result["error"] = str(err)
    return result


def check_domains(db) -> List[dict]:
    domains = collect_domains(db)
    if not domains:
        return []
    with ThreadPoolExecutor(max_workers=min(8, len(domains))) as executor:
        return list(executor.map(check_certificate, domains))



def domain_status(db) -> dict:
    state = load_state()
    return {
        "domains": check_domains(db),
        "auto_renew": bool(state["auto_renew"]),
        "renew_before_days": DOMAIN_RENEW_BEFORE_DAYS,
        "last_check_at": state.get("last_check_at"),
        "last_renew_at": state.get("last_renew_at"),
        "last_result": state.get("last_result"),
        "next_auto_check_at": _iso(next_monthly_check()),
        "certificate_manager": nginx_status(),
    }


def renew_certificates(db, domain: Optional[str] = None) -> dict:
    """Renew due certificates, or one selected configured domain if due."""
    if not _renew_lock.acquire(blocking=False):
        raise RuntimeError("Proses renew certificate sedang berjalan")
    try:
        before_items = check_domains(db)
        selected = [
            item
            for item in before_items
            if domain is None or item["domain"] == domain
        ]
        if domain is not None and not selected:
            raise LookupError(domain)

        due = [item for item in selected if item["renewal_due"]]
        results = []
        for item in selected:
            if not item["renewal_due"]:
                results.append(
                    {
                        "domain": item["domain"],
                        "status": "skipped",
                        "message": (
                            f"Certificate masih aman "
                            f"({item['days_remaining']} hari)"
                        ),
                        "not_after": item["not_after"],
                    }
                )

        state = load_state()
        state["last_check_at"] = _iso(_utcnow())

        if due:
            manager = nginx_status()
            if not manager["available"]:
                for item in due:
                    results.append(
                        {
                            "domain": item["domain"],
                            "status": "failed",
                            "message": manager["error"] or "Helper Nginx tidak tersedia",
                            "not_after": item["not_after"],
                        }
                    )
            else:
                try:
                    helper_result = renew_nginx_certificates(
                        [item["domain"] for item in due]
                    )
                    helper_by_domain = {
                        item["domain"]: item
                        for item in helper_result.get("results") or []
                    }
                    state["last_renew_at"] = _iso(_utcnow())
                    before_expiry = {
                        item["domain"]: item["not_after"] for item in due
                    }
                    after_by_domain = {}
                    # Poll briefly so the UI can distinguish a certificate that
                    # is already served by Nginx from one still pending.
                    for _ in range(6):
                        time.sleep(5)
                        after_by_domain = {
                            item["domain"]: item for item in check_domains(db)
                        }
                        if all(
                            after_by_domain.get(name, {}).get("not_after")
                            not in (None, expiry)
                            for name, expiry in before_expiry.items()
                        ):
                            break
                    for item in due:
                        helper_item = helper_by_domain.get(item["domain"], {})
                        if helper_item.get("status") == "failed":
                            results.append(
                                {
                                    "domain": item["domain"],
                                    "status": "failed",
                                    "message": helper_item.get("message")
                                    or "Certbot gagal memperbarui certificate",
                                    "not_after": item["not_after"],
                                }
                            )
                            continue
                        after = after_by_domain.get(item["domain"], item)
                        renewed = after.get("not_after") not in (
                            None,
                            item["not_after"],
                        )
                        results.append(
                            {
                                "domain": item["domain"],
                                "status": "renewed" if renewed else "pending",
                                "message": (
                                    "Certificate baru sudah aktif"
                                    if renewed
                                    else "Renew selesai di Certbot; certificate "
                                    "baru belum terlihat di Nginx"
                                ),
                                "not_after": after.get("not_after"),
                            }
                        )
                except Exception as err:
                    for item in due:
                        results.append(
                            {
                                "domain": item["domain"],
                                "status": "failed",
                                "message": str(err),
                                "not_after": item["not_after"],
                            }
                        )

        results.sort(key=lambda item: item["domain"])
        summary = ", ".join(
            f"{item['domain']}: {item['status']}" for item in results
        ) or "Tidak ada domain terkonfigurasi"
        state["last_result"] = summary
        save_state(state)
        return {
            "results": results,
            "checked_at": state["last_check_at"],
            "auto_renew": bool(state["auto_renew"]),
        }
    finally:
        _renew_lock.release()


def auto_renew_due(db) -> Optional[dict]:
    state = load_state()
    if not state["auto_renew"]:
        return None
    return renew_certificates(db)
