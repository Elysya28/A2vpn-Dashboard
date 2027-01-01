#!/usr/bin/env python3
"""Restricted host helper for A2vpn Domain Manager (Nginx + Certbot).

The panel runs in Docker and must not receive a Docker socket or unrestricted
host access.  This small root service listens on loopback only and exposes a
narrow API:

* report Nginx/Certbot status and unmanaged server_name values;
* render only the A2vpn-managed Nginx server blocks from validated domain,
  path, and upstream data, validate with ``nginx -t``, then reload;
* obtain/renew certificates for validated domains through Certbot webroot.

It deliberately does not execute arbitrary commands or accept raw Nginx
configuration from the panel.
"""

from __future__ import annotations

import hmac
import json
import os
import re
import shutil
import subprocess
import threading
from collections import defaultdict, deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Set, Tuple

DOMAIN_RE = re.compile(
    r"^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)"
    r"(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$"
)
UPSTREAM_RE = re.compile(r"^(127\.0\.0\.1|localhost|\[::1\]):([0-9]{1,5})$")
PATH_RE = re.compile(r"^/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$")
TAG_RE = re.compile(r"^[A-Za-z0-9._-]{1,80}$")

SECRET = os.environ.get("A2VPN_NGINX_HELPER_SECRET", "")
PORT = int(os.environ.get("A2VPN_NGINX_HELPER_PORT", "2020"))
MANAGED_FILE = Path(
    os.environ.get(
        "A2VPN_NGINX_MANAGED_FILE", "/etc/nginx/sites-available/a2vpn-managed.conf"
    )
)
BOOTSTRAP_FILE = Path(
    os.environ.get(
        "A2VPN_NGINX_BOOTSTRAP_FILE", "/etc/nginx/conf.d/a2vpn-acme-bootstrap.conf"
    )
)
STATE_FILE = Path(
    os.environ.get(
        "A2VPN_NGINX_STATE_FILE", "/var/lib/a2vpn/nginx-helper/state.json"
    )
)
WEBROOT = Path(os.environ.get("A2VPN_CERTBOT_WEBROOT", "/var/www/certbot"))
LETSENCRYPT_DIR = Path(os.environ.get("A2VPN_LETSENCRYPT_DIR", "/etc/letsencrypt"))
FALLBACK_CERT_DIR = Path(os.environ.get("A2VPN_FALLBACK_CERT_DIR", "/var/lib/a2vpn/certs"))
LOG_FILES = [
    Path(item)
    for item in os.environ.get(
        "A2VPN_NGINX_LOG_FILES", "/var/log/nginx/error.log:/var/log/nginx/access.log"
    ).split(":")
    if item
]
CONFIG_ROOTS = [
    Path(item)
    for item in os.environ.get(
        "A2VPN_NGINX_CONFIG_ROOTS", "/etc/nginx/sites-enabled:/etc/nginx/conf.d"
    ).split(":")
    if item
]

_lock = threading.Lock()


class HelperError(ValueError):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def normalize_domain(value: object) -> Optional[str]:
    if not isinstance(value, str):
        return None
    domain = value.strip().lower().rstrip(".")
    if domain.startswith("*."):
        domain = domain[2:]
    if domain.startswith("."):
        domain = domain[1:]
    return domain if DOMAIN_RE.match(domain) else None


def _required_domain(value: object, label: str) -> str:
    domain = normalize_domain(value)
    if not domain:
        raise HelperError(f"{label} tidak valid")
    return domain


def _validate_upstream(value: object, label: str) -> str:
    upstream = str(value or "").strip()
    match = UPSTREAM_RE.match(upstream)
    if not match or not (1 <= int(match.group(2)) <= 65535):
        raise HelperError(f"Upstream {label} harus loopback host:port yang valid")
    return upstream


def _validate_path(value: object, label: str) -> str:
    path = str(value or "").strip()
    if path.endswith("*"):
        path = path[:-1]
    if not path or len(path) > 255 or not PATH_RE.match(path):
        raise HelperError(f"Path {label} tidak valid")
    if ".." in path.split("/"):
        raise HelperError(f"Path {label} tidak valid")
    return path


def validate_payload(payload: object) -> dict:
    if not isinstance(payload, dict):
        raise HelperError("Payload harus berupa object")
    desired_raw = payload.get("desired")
    if not isinstance(desired_raw, dict):
        raise HelperError("desired harus berupa object")

    panel = _required_domain(desired_raw.get("panel_domain"), "Panel domain")
    ssh = _required_domain(desired_raw.get("ssh_domain"), "SSH domain")
    alias_raw = desired_raw.get("panel_alias_domain")
    alias = normalize_domain(alias_raw) if alias_raw else None
    if alias_raw and not alias:
        raise HelperError("Panel alias domain tidak valid")
    if alias == panel:
        alias = None

    inbound_domains_raw = desired_raw.get("inbound_domains") or {}
    if not isinstance(inbound_domains_raw, dict) or len(inbound_domains_raw) > 100:
        raise HelperError("inbound_domains tidak valid")
    inbound_domains: Dict[str, str] = {}
    for tag, domain in inbound_domains_raw.items():
        if not TAG_RE.match(str(tag)):
            raise HelperError("Tag inbound tidak valid")
        inbound_domains[str(tag)] = _required_domain(domain, f"Domain {tag}")

    inbounds_raw = payload.get("inbounds") or []
    if not isinstance(inbounds_raw, list) or len(inbounds_raw) > 100:
        raise HelperError("inbounds tidak valid")
    inbounds = []
    seen_tags: Set[str] = set()
    panel_reserved_paths = {"/", "/api", "/dashboard", "/sub", "/ssh"}
    for item in inbounds_raw:
        if not isinstance(item, dict):
            raise HelperError("Inbound tidak valid")
        tag = str(item.get("tag") or "")
        if not TAG_RE.match(tag) or tag in seen_tags:
            raise HelperError("Tag inbound tidak valid atau duplikat")
        seen_tags.add(tag)
        managed = bool(item.get("nginx_managed"))
        network = str(item.get("network") or "tcp").lower()
        if not re.match(r"^[a-z0-9_-]{1,30}$", network):
            raise HelperError(f"Network {tag} tidak valid")
        path = _validate_path(item.get("path"), tag) if managed else ""
        upstream = _validate_upstream(item.get("upstream"), tag) if managed else ""
        if managed:
            if tag not in inbound_domains:
                raise HelperError(f"Domain {tag} belum diisi")
            target_domain = inbound_domains[tag]
            normalized_path = path.rstrip("/") or "/"
            if target_domain in {panel, alias} and normalized_path in panel_reserved_paths:
                raise HelperError(
                    f"Path {path} pada {tag} bentrok dengan rute Panel/SSH pada domain {target_domain}"
                )
            if target_domain == ssh and normalized_path == "/":
                raise HelperError(
                    f"Path {path} pada {tag} bentrok dengan rute SSH pada domain {target_domain}"
                )
        inbounds.append(
            {
                "tag": tag,
                "network": network,
                "path": path,
                "upstream": upstream,
                "nginx_managed": managed,
            }
        )

    old_domains = set()
    for value in payload.get("old_domains") or []:
        domain = normalize_domain(value)
        if domain:
            old_domains.add(domain)

    return {
        "desired": {
            "panel_domain": panel,
            "panel_alias_domain": alias,
            "ssh_domain": ssh,
            "inbound_domains": inbound_domains,
        },
        "inbounds": inbounds,
        "old_domains": sorted(old_domains),
        "panel_upstream": _validate_upstream(
            payload.get("panel_upstream"), "panel"
        ),
        "ssh_upstream": _validate_upstream(payload.get("ssh_upstream"), "SSH"),
    }


def desired_domains(payload: dict) -> Set[str]:
    desired = payload["desired"]
    domains = {
        desired["panel_domain"],
        desired["ssh_domain"],
        *desired["inbound_domains"].values(),
    }
    if desired.get("panel_alias_domain"):
        domains.add(desired["panel_alias_domain"])
    return domains


def cert_paths(domain: str) -> Optional[Tuple[Path, Path]]:
    candidates = [
        (
            LETSENCRYPT_DIR / "live" / domain / "fullchain.pem",
            LETSENCRYPT_DIR / "live" / domain / "privkey.pem",
        ),
        (
            FALLBACK_CERT_DIR / domain / "fullchain.pem",
            FALLBACK_CERT_DIR / domain / "privkey.pem",
        ),
    ]
    for fullchain, privkey in candidates:
        if fullchain.is_file() and privkey.is_file():
            return fullchain, privkey
    return None


def _proxy_location(path: str, upstream: str, network: str = "ws") -> List[str]:
    location = "/" if path == "/" else f"^~ {path}"
    lines = [f"    location {location} {{"]
    if network in {"grpc", "gun"}:
        lines.extend(
            [
                f"        grpc_pass grpc://{upstream};",
                "        tcp_nodelay on;",
                "        grpc_set_header Host $host;",
                "        grpc_set_header X-Real-IP $remote_addr;",
                "        grpc_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
                "        grpc_set_header X-Forwarded-Proto $scheme;",
                "        grpc_read_timeout 86400s;",
                "        grpc_send_timeout 86400s;",
            ]
        )
    else:
        lines.extend(
            [
                f"        proxy_pass http://{upstream};",
                "        proxy_http_version 1.1;",
                "        tcp_nodelay on;",
                "        proxy_set_header Host $host;",
                "        proxy_set_header X-Real-IP $remote_addr;",
                "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
                "        proxy_set_header X-Forwarded-Proto $scheme;",
                "        proxy_set_header Upgrade $http_upgrade;",
                "        proxy_set_header Connection $a2vpn_connection_upgrade;",
                "        proxy_connect_timeout 10s;",
                "        proxy_read_timeout 86400s;",
                "        proxy_send_timeout 86400s;",
                "        proxy_buffering off;",
                "        proxy_request_buffering off;",
            ]
        )
    lines.append("    }")
    return lines


def _acme_location() -> List[str]:
    return [
        "    location ^~ /.well-known/acme-challenge/ {",
        f"        root {WEBROOT};",
        "        default_type text/plain;",
        "        try_files $uri =404;",
        "    }",
    ]


def _groups(payload: dict) -> Dict[str, dict]:
    desired = payload["desired"]
    groups: Dict[str, dict] = defaultdict(
        lambda: {"hosts": [], "panel": False, "ssh": False, "xray": []}
    )
    panel_group = groups[desired["panel_domain"]]
    panel_group["panel"] = True
    panel_group["hosts"] = [desired["panel_domain"]]
    if desired.get("panel_alias_domain"):
        panel_group["hosts"].append(desired["panel_alias_domain"])

    ssh_group = groups[desired["ssh_domain"]]
    ssh_group["ssh"] = True
    if desired["ssh_domain"] not in ssh_group["hosts"]:
        ssh_group["hosts"].append(desired["ssh_domain"])

    for item in payload["inbounds"]:
        if not item["nginx_managed"]:
            continue
        domain = desired["inbound_domains"][item["tag"]]
        group = groups[domain]
        if not group["hosts"]:
            group["hosts"] = [domain]
        group["xray"].append(item)
    return dict(groups)


def render_managed_config(payload: dict) -> str:
    groups = _groups(payload)
    lines = [
        "# Managed by A2vpn Domain Manager. Do not edit manually.",
        "map $http_upgrade $a2vpn_connection_upgrade {",
        "    default upgrade;",
        "    '' close;",
        "}",
        "",
    ]

    for domain in sorted(groups):
        group = groups[domain]
        hosts = " ".join(group["hosts"])
        xray_locations: List[str] = []
        for item in sorted(
            group["xray"], key=lambda value: len(value["path"]), reverse=True
        ):
            xray_locations.extend(
                _proxy_location(item["path"], item["upstream"], item["network"])
            )

        # HTTP: panel redirects to HTTPS; SSH/Xray remain available as NTLS.
        lines.extend(
            [
                "server {",
                "    listen 80;",
                "    listen [::]:80;",
                f"    server_name {hosts};",
                "    client_max_body_size 100m;",
            ]
        )
        lines.extend(_acme_location())
        lines.extend(xray_locations)
        if group["panel"]:
            if group["ssh"]:
                lines.extend(_proxy_location("/ssh", payload["ssh_upstream"]))
            lines.append("    location / { return 301 https://$host$request_uri; }")
        else:
            if group["ssh"]:
                lines.extend(_proxy_location("/", payload["ssh_upstream"]))
            else:
                lines.append(
                    '    location / { default_type text/plain; return 200 "A2vpn Xray\\n"; }'
                )
        lines.extend(["}", ""])

        paths = cert_paths(domain)
        if not paths:
            raise HelperError(f"Sertifikat untuk {domain} belum tersedia", 409)
        fullchain, privkey = paths
        lines.extend(
            [
                "server {",
                "    listen 443 ssl http2;",
                "    listen [::]:443 ssl http2;",
                f"    server_name {hosts};",
                f"    ssl_certificate {fullchain};",
                f"    ssl_certificate_key {privkey};",
                "    ssl_protocols TLSv1.2 TLSv1.3;",
                "    ssl_buffer_size 4k;",
                "    ssl_session_cache shared:A2vpnSSL:10m;",
                "    ssl_session_timeout 1d;",
                "    client_max_body_size 100m;",
            ]
        )
        lines.extend(_acme_location())
        lines.extend(xray_locations)
        if group["panel"]:
            if group["ssh"]:
                lines.extend(_proxy_location("/ssh", payload["ssh_upstream"]))
            lines.extend(_proxy_location("/", payload["panel_upstream"]))
        elif group["ssh"]:
            lines.extend(_proxy_location("/", payload["ssh_upstream"]))
        else:
            lines.append(
                '    location / { default_type text/plain; return 200 "A2vpn Xray\\n"; }'
            )
        lines.extend(["}", ""])

    return "\n".join(lines)


def render_bootstrap_config(domains: Iterable[str]) -> str:
    lines = ["# Temporary A2vpn ACME bootstrap. Do not edit manually.", ""]
    for domain in sorted(set(domains)):
        lines.extend(
            [
                "server {",
                "    listen 80;",
                "    listen [::]:80;",
                f"    server_name {domain};",
            ]
        )
        lines.extend(_acme_location())
        lines.extend(
            [
                '    location / { default_type text/plain; return 404 "Not found\\n"; }',
                "}",
                "",
            ]
        )
    return "\n".join(lines)


def scan_unmanaged_domains() -> Set[str]:
    domains: Set[str] = set()
    managed_resolved = None
    try:
        managed_resolved = MANAGED_FILE.resolve()
    except OSError:
        pass
    bootstrap_resolved = None
    try:
        bootstrap_resolved = BOOTSTRAP_FILE.resolve()
    except OSError:
        pass

    for root in CONFIG_ROOTS:
        if not root.is_dir():
            continue
        for path in sorted(root.iterdir()):
            try:
                resolved = path.resolve()
            except OSError:
                continue
            if resolved in {managed_resolved, bootstrap_resolved}:
                continue
            if not path.is_file():
                continue
            try:
                text = path.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            text = re.sub(r"#.*", "", text)
            for match in re.finditer(r"\bserver_name\s+([^;]+);", text):
                for token in match.group(1).split():
                    domain = normalize_domain(token)
                    if domain:
                        domains.add(domain)
    return domains


def _run(command: List[str], timeout: int = 120) -> subprocess.CompletedProcess:
    return subprocess.run(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        timeout=timeout,
        check=False,
    )


def _command_error(action: str, result: subprocess.CompletedProcess) -> HelperError:
    output = (result.stdout or "").strip().splitlines()
    detail = output[-1] if output else f"exit code {result.returncode}"
    return HelperError(f"{action} gagal: {detail[:500]}", 409)


def nginx_active() -> bool:
    if not shutil.which("systemctl"):
        return False
    return _run(["systemctl", "is-active", "--quiet", "nginx"], timeout=10).returncode == 0


def reload_nginx() -> None:
    if not shutil.which("nginx"):
        raise HelperError("Nginx belum terpasang", 409)
    result = _run(["nginx", "-t"], timeout=30)
    if result.returncode != 0:
        raise _command_error("Validasi Nginx", result)
    action = "reload" if nginx_active() else "start"
    result = _run(["systemctl", action, "nginx"], timeout=30)
    if result.returncode != 0:
        raise _command_error(f"{action} Nginx", result)


def _atomic_write(path: Path, content: str, mode: int = 0o644) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(content, encoding="utf-8")
    os.chmod(temp, mode)
    os.replace(temp, path)


def _read_bytes(path: Path) -> Optional[bytes]:
    try:
        return path.read_bytes()
    except OSError:
        return None


def _restore_bytes(path: Path, content: Optional[bytes]) -> None:
    if content is None:
        try:
            path.unlink()
        except FileNotFoundError:
            pass
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".rollback")
    temp.write_bytes(content)
    os.replace(temp, path)


def load_state() -> Optional[dict]:
    try:
        raw = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        return validate_payload(raw)
    except (OSError, ValueError, HelperError):
        return None


def _managed_domains_from_file() -> Set[str]:
    domains: Set[str] = set()
    if not MANAGED_FILE.is_file():
        return domains
    try:
        text = MANAGED_FILE.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return domains
    text = re.sub(r"#.*", "", text)
    for match in re.finditer(r"\bserver_name\s+([^;]+);", text):
        for token in match.group(1).split():
            domain = normalize_domain(token)
            if domain:
                domains.add(domain)
    return domains


def status() -> dict:
    state = load_state()
    if state:
        managed = sorted(desired_domains(state))
    else:
        managed = sorted(_managed_domains_from_file())
    nginx_installed = bool(shutil.which("nginx"))
    certbot_installed = bool(shutil.which("certbot"))
    active = nginx_active()
    error = None
    if not SECRET:
        error = "Secret helper Nginx belum dikonfigurasi"
    elif not nginx_installed:
        error = "Nginx belum terpasang"
    elif not certbot_installed:
        error = "Certbot belum terpasang"
    elif not active:
        error = "Nginx belum aktif"
    return {
        "available": bool(SECRET and nginx_installed and certbot_installed and active),
        "provider": "Nginx + Certbot",
        "error": error,
        "nginx_installed": nginx_installed,
        "nginx_active": active,
        "certbot_available": certbot_installed,
        "managed_domains": managed,
        "unmanaged_domains": sorted(scan_unmanaged_domains()),
    }


def _certbot(domain: str, force: bool = False) -> None:
    if not shutil.which("certbot"):
        raise HelperError("Certbot belum terpasang", 409)
    WEBROOT.mkdir(parents=True, exist_ok=True)
    command = [
        "certbot",
        "certonly",
        "--webroot",
        "-w",
        str(WEBROOT),
        "-d",
        domain,
        "--cert-name",
        domain,
        "--non-interactive",
        "--agree-tos",
        "--register-unsafely-without-email",
        "--preferred-challenges",
        "http",
    ]
    command.append("--force-renewal" if force else "--keep-until-expiring")
    result = _run(command, timeout=180)
    if result.returncode != 0:
        raise _command_error(f"Certbot untuk {domain}", result)


def ensure_certificates(domains: Set[str], current_domains: Set[str]) -> None:
    missing = sorted(domain for domain in domains if not cert_paths(domain))
    if not missing:
        return
    bootstrap_domains = [domain for domain in missing if domain not in current_domains]
    previous_bootstrap = _read_bytes(BOOTSTRAP_FILE)
    try:
        if bootstrap_domains:
            _atomic_write(
                BOOTSTRAP_FILE, render_bootstrap_config(bootstrap_domains)
            )
            reload_nginx()
        for domain in missing:
            _certbot(domain)
    finally:
        if bootstrap_domains:
            _restore_bytes(BOOTSTRAP_FILE, previous_bootstrap)
            try:
                reload_nginx()
            except Exception:
                # The final apply/rollback reload below reports the real state.
                pass


def apply_payload(raw_payload: object) -> dict:
    payload = validate_payload(raw_payload)
    domains = desired_domains(payload)
    conflicts = (scan_unmanaged_domains() & domains) - set(payload["old_domains"])
    if conflicts:
        raise HelperError(
            "Domain sudah dipakai konfigurasi Nginx lain: "
            + ", ".join(sorted(conflicts)),
            409,
        )

    previous_config = _read_bytes(MANAGED_FILE)
    previous_state = _read_bytes(STATE_FILE)
    state = load_state()
    current_domains = desired_domains(state) if state else set()
    if state == payload and previous_config is not None and nginx_active():
        try:
            if previous_config.decode("utf-8") == render_managed_config(payload):
                return {
                    "applied": True,
                    "changed": False,
                    "managed_domains": sorted(domains),
                    "provider": "Nginx + Certbot",
                }
        except (UnicodeDecodeError, HelperError):
            pass
    try:
        ensure_certificates(domains, current_domains)
        config = render_managed_config(payload)
        _atomic_write(MANAGED_FILE, config)
        reload_nginx()
        _atomic_write(
            STATE_FILE,
            json.dumps(payload, indent=2, sort_keys=True) + "\n",
            mode=0o600,
        )
    except Exception:
        _restore_bytes(MANAGED_FILE, previous_config)
        _restore_bytes(STATE_FILE, previous_state)
        try:
            reload_nginx()
        except Exception:
            pass
        raise
    return {
        "applied": True,
        "changed": True,
        "managed_domains": sorted(domains),
        "provider": "Nginx + Certbot",
    }


def renew_domains(raw_domains: object) -> dict:
    if not isinstance(raw_domains, list) or len(raw_domains) > 100:
        raise HelperError("domains tidak valid")
    domains = []
    for value in raw_domains:
        domain = _required_domain(value, "Domain")
        if domain not in domains:
            domains.append(domain)
    results = []
    for domain in domains:
        try:
            _certbot(domain, force=True)
            results.append({"domain": domain, "status": "renewed", "message": None})
        except Exception as err:
            results.append(
                {"domain": domain, "status": "failed", "message": str(err)}
            )
    if any(item["status"] == "renewed" for item in results):
        reload_nginx()
    return {"results": results, "provider": "Nginx + Certbot"}


def ensure_routes() -> dict:
    state = load_state()
    if not state:
        return {"changed": False, "managed_domains": []}
    expected = render_managed_config(state)
    current = None
    try:
        current = MANAGED_FILE.read_text(encoding="utf-8")
    except OSError:
        pass
    if current == expected and nginx_active():
        return {"changed": False, "managed_domains": sorted(desired_domains(state))}
    apply_payload(state)
    return {"changed": True, "managed_domains": sorted(desired_domains(state))}


def nginx_logs(limit: int = 300) -> dict:
    lines: List[str] = []
    for path in LOG_FILES:
        try:
            with path.open("r", encoding="utf-8", errors="replace") as file:
                tail = deque(file, maxlen=max(1, limit // max(1, len(LOG_FILES))))
        except OSError:
            continue
        lines.extend(f"[{path.name}] {line.rstrip()}" for line in tail if line.strip())
    return {"lines": lines[-limit:]}


class Handler(BaseHTTPRequestHandler):
    server_version = "A2vpnNginxHelper/1.0"

    def log_message(self, format: str, *args: object) -> None:
        # Avoid logging request data or secrets.
        return

    def _send(self, status_code: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _authorized(self) -> bool:
        supplied = self.headers.get("X-A2vpn-Nginx-Secret", "")
        return bool(SECRET) and hmac.compare_digest(supplied, SECRET)

    def _body(self) -> object:
        length = int(self.headers.get("Content-Length") or 0)
        if length < 0 or length > 262144:
            raise HelperError("Payload terlalu besar", 413)
        raw = self.rfile.read(length) if length else b"{}"
        try:
            return json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError) as err:
            raise HelperError("JSON tidak valid") from err

    def _handle(self, method: str) -> None:
        if not self._authorized():
            self._send(403, {"detail": "Forbidden"})
            return
        try:
            with _lock:
                if method == "GET" and self.path == "/status":
                    result = status()
                elif method == "GET" and self.path == "/logs":
                    result = nginx_logs()
                elif method == "POST" and self.path == "/apply":
                    result = apply_payload(self._body())
                elif method == "POST" and self.path == "/renew":
                    body = self._body()
                    result = renew_domains(
                        body.get("domains") if isinstance(body, dict) else None
                    )
                elif method == "POST" and self.path == "/ensure":
                    self._body()
                    result = ensure_routes()
                else:
                    self._send(404, {"detail": "Not found"})
                    return
            self._send(200, result)
        except HelperError as err:
            self._send(err.status, {"detail": str(err)})
        except Exception as err:
            self._send(500, {"detail": str(err)[:500]})

    def do_GET(self) -> None:
        self._handle("GET")

    def do_POST(self) -> None:
        self._handle("POST")


def main() -> None:
    if not SECRET:
        raise SystemExit("A2VPN_NGINX_HELPER_SECRET wajib diisi")
    WEBROOT.mkdir(parents=True, exist_ok=True)
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    server.serve_forever()


if __name__ == "__main__":
    main()
