<div align="center">

<img src="app/dashboard/public/statics/favicon/android-chrome-192x192.png" alt="A2vpn Logo" width="96" height="96" />

# A2vpn Dashboard

**All-in-One Self-Hosted VPN Panel for Xray (VMess · VLESS · Trojan) & SSH-WS over Port 80 / 443**

[![Platform](https://img.shields.io/badge/OS-Ubuntu%20%7C%20Debian-4EDEA3?style=for-the-badge&logo=linux&logoColor=141824)](#quick-install)
[![License](https://img.shields.io/badge/License-AGPL--3.0-blue?style=for-the-badge)](LICENSE)

*Clean, fast, mobile-friendly, bilingual (**ID / EN**), and built specifically for reliable **Port 80 & 443** WebSocket tunneling behind Nginx + Cloudflare.*

</div>

---

## Preview

<p align="center">
  <strong>Unified Users Dashboard (Xray + SSH-WS)</strong><br/><br/>
  <img src="docs/screenshots/dashboard.jpg" alt="A2vpn Users Dashboard" width="100%" />
</p>

<p align="center">
  <strong>Live VPS Monitor &amp; Tunneling Health</strong><br/><br/>
  <img src="docs/screenshots/monitor.jpg" alt="A2vpn VPS Monitor" width="100%" />
</p>

---

## Why A2vpn?

Instead of bloating the server with dozens of rarely used protocols and random ports, **A2vpn** focuses 100% on the four protocols that matter most in production — **VMess, VLESS, Trojan, and SSH-WS** — cleanly routed behind **Nginx on Port 80 & 443**:

| Capability | What You Get |
|---|---|
| **Unified Xray + SSH-WS** | Create and manage **VMess**, **VLESS**, **Trojan**, and **SSH / SSH-WS** accounts in a single panel with shared quotas, expiry dates, status controls, and per-user usage graphs. |
| **Port 80 & 443 Native** | All WebSocket tunnels share standard web ports (`:80` / `:443`) behind Nginx — fully compatible with **Cloudflare CDN**, SNI, v2rayNG, HTTP Custom, and DarkTunnel. *(Plus built-in Raw SSH `:143` & UDPGW `7000-7999`.)* |
| **Lightweight Go SSH Sidecar** | Powered by a dedicated static Go binary (`a2vpn-ssh`) with direct SQLite sync — real-time **Max IP & auto-cooldown**, live online session viewer, 1-click Kick, and Web UI banner editor. |
| **1-Click Domain & SSL + Auto-Sync** | Separate public domains for Panel, SSH, and each Xray Inbound with automated **Let's Encrypt** issuance & renewal. Saving/rolling back **Xray Config** or **Restoring Backups** automatically syncs Nginx routes and SQLite in-place. |
| **Live VPS Telemetry (`Monitor`)** | Real-time 240° open-arc dials for **CPU, RAM, Storage, and Network Speed**, host OS/ISP/IP info, and clickable Tunneling health cards (`Xray`, `SSH`, `Nginx & SSL`, `Users & Cooldown`). |
| **Backup, Restore & Telegram Bot** | Automated daily local backups, browser upload-restore, and Telegram alerts (ZIP backup delivery, service down/recovery alerts, expiring & 90%-quota user warnings). |
| **Modern Bilingual UI** | Crisp **Dark & Light** themes, **Indonesian / English** switcher, responsive mobile layout, and built-in **Change Admin Password** modal. |

---

## Quick Install

Supported OS: **Ubuntu 22.04 / 24.04** and **Debian 12+** (`amd64` & `arm64`).

Run directly from inside the cloned/copied A2vpn repository directory:

```bash
sudo bash install.sh
```

During installation, you only enter:
1. **Panel Domain** *(e.g. `panel.yourdomain.com`)*
2. **SSH-WS Domain** *(optional — press Enter to share the panel domain)*
3. **SSL Email** *(optional — for Let's Encrypt notifications)*
4. **Admin Username & Password** *(custom username required; press Enter on password to auto-generate a strong 16-character password)*

### Non-Interactive Install

```bash
sudo bash install.sh \
  --domain panel.yourdomain.com \
  --ssh-domain ssh.yourdomain.com \
  --email admin@yourdomain.com \
  --admin-user myadmin \
  --non-interactive
```

---

## Management CLI (`a2vpn`)

```bash
a2vpn status                       # Check Panel, SSH, Nginx Helper & Nginx status
a2vpn up | down | restart [target] # Start, stop, or restart services (all|panel|ssh|helper|nginx)
a2vpn logs [panel|ssh|helper|nginx]# Stream live service logs
a2vpn backup                       # Create compressed backup of /var/lib/a2vpn
a2vpn update [src_dir]             # Rebuild & update Panel, a2vpn-ssh & CLI from local source
a2vpn cli <args...>                # Run a2vpn-cli inside the panel container
a2vpn uninstall                    # Cleanly remove services and stack
```

---

## Architecture & Directory Layout

```text
Internet :80 / :443
        │
     Nginx + Certbot (Let's Encrypt)
        ├── A2vpn Panel (Docker — FastAPI + React)   127.0.0.1:8000
        │     └── Xray Core (VLESS/VMess/Trojan WS)  127.0.0.1:10001-10003
        ├── A2vpn SSH Sidecar (Go — systemd)         127.0.0.1:8880 (WS) · :143 (Raw) · UDPGW 7000-7999
        └── A2vpn Nginx Helper (Python — systemd)    127.0.0.1:2020
```

| Path | Purpose |
|---|---|
| `/opt/a2vpn/` | `docker-compose.yml`, `.env*` (`chmod 600`), `bin/a2vpn-ssh`, `nginx-helper/a2vpn_nginx_helper.py` |
| `/var/lib/a2vpn/` | Persistent state: `db.sqlite3`, `xray_config.json`, `ssh/`, `certs/`, `backups/`, `domain-manager.json`, `telegram.json` |
| `/usr/local/bin/a2vpn` | Host management CLI wrapper |
| `/etc/letsencrypt/` | Managed Let's Encrypt SSL certificates |

---

## License & Attribution

A2vpn is distributed under the **GNU Affero General Public License v3.0**. See [`LICENSE`](LICENSE) and [`NOTICE.md`](NOTICE.md) for full license terms and upstream attribution.
