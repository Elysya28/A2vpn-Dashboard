#!/usr/bin/env bash
set -euo pipefail

if [[ ${EUID} -ne 0 ]]; then
  echo "Run as root" >&2
  exit 1
fi

SOURCE_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
PANEL_ENV=${1:-/opt/a2vpn/.env}
HELPER_ENV=${2:-/opt/a2vpn/.env.nginx-helper}

install -d -m 0755 \
  /opt/a2vpn \
  /opt/a2vpn/nginx-helper \
  /var/lib/a2vpn/nginx-helper \
  /var/lib/a2vpn/certs \
  /var/www/certbot \
  /etc/letsencrypt \
  /var/log/letsencrypt

install -m 0755 "$SOURCE_DIR/a2vpn_nginx_helper.py" /opt/a2vpn/nginx-helper/a2vpn_nginx_helper.py
install -m 0644 "$SOURCE_DIR/a2vpn-nginx-helper.service" /etc/systemd/system/a2vpn-nginx-helper.service

python3 - "$PANEL_ENV" "$HELPER_ENV" <<'PY'
import os
import secrets
import sys
from pathlib import Path

panel_env = Path(sys.argv[1])
helper_env = Path(sys.argv[2])

def read_env(path):
    values = {}
    if path.is_file():
        for line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip().strip('"').strip("'")
    return values

panel_values = read_env(panel_env)
helper_values = read_env(helper_env)
secret = (
    os.environ.get("A2VPN_NGINX_HELPER_SECRET")
    or panel_values.get("DOMAIN_NGINX_HELPER_SECRET")
    or helper_values.get("A2VPN_NGINX_HELPER_SECRET")
    or secrets.token_hex(32)
)

helper_env.write_text(
    f"A2VPN_NGINX_HELPER_SECRET={secret}\n"
    "A2VPN_NGINX_HELPER_PORT=2020\n"
    "A2VPN_NGINX_STATE_FILE=/var/lib/a2vpn/nginx-helper/state.json\n"
    "A2VPN_FALLBACK_CERT_DIR=/var/lib/a2vpn/certs\n",
    encoding="utf-8",
)
os.chmod(helper_env, 0o600)

if panel_env.parent.is_dir():
    lines = []
    if panel_env.is_file():
        lines = panel_env.read_text(encoding="utf-8", errors="ignore").splitlines()
    updates = {
        "DOMAIN_NGINX_HELPER_URL": "http://127.0.0.1:2020",
        "DOMAIN_NGINX_HELPER_SECRET": secret,
    }
    seen = set()
    output = []
    for line in lines:
        key = line.split("=", 1)[0].strip() if "=" in line else ""
        if key in updates:
            output.append(f"{key}={updates[key]}")
            seen.add(key)
        elif key == "CADDY_ADMIN_URL":
            continue
        else:
            output.append(line)
    for key, value in updates.items():
        if key not in seen:
            output.append(f"{key}={value}")
    panel_env.write_text("\n".join(output).rstrip() + "\n", encoding="utf-8")
    os.chmod(panel_env, 0o600)
PY

systemctl daemon-reload
systemctl enable --now a2vpn-nginx-helper.service
echo "A2vpn Nginx helper installed on 127.0.0.1:2020"
