"""Small domain helpers shared by certificate and Domain Manager code."""

from __future__ import annotations

import ipaddress
import re
import socket
from typing import List, Optional
from urllib.parse import urlparse

_DOMAIN_RE = re.compile(
    r"^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$"
)


def normalize_domain(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    candidate = str(value).strip().lower()
    if not candidate or "{" in candidate or "}" in candidate:
        return None
    if "://" in candidate:
        candidate = urlparse(candidate).hostname or ""
    candidate = candidate.split("/")[0].split(":")[0].strip().rstrip(".")
    if candidate.startswith("*."):
        candidate = candidate[2:]
    if candidate in {"localhost", "example.com"}:
        return None
    try:
        ipaddress.ip_address(candidate)
        return None
    except ValueError:
        pass
    return candidate if _DOMAIN_RE.match(candidate) else None


def split_domains(value: Optional[str]) -> List[str]:
    if not value:
        return []
    domains = []
    for part in re.split(r"[,\s]+", str(value)):
        domain = normalize_domain(part)
        if domain:
            domains.append(domain)
    return domains


def dns_addresses(domain: str) -> List[str]:
    try:
        infos = socket.getaddrinfo(domain, 443, type=socket.SOCK_STREAM)
    except OSError:
        return []
    addresses = []
    for info in infos:
        address = info[4][0]
        if address not in addresses:
            addresses.append(address)
    return addresses[:6]
