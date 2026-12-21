<div align="center">

# A2vpn Dashboard

</div>

**VPN Panel for Xray (VMess · VLESS · Trojan) & SSH-WS over Port 80 / 443**


## Installasi

Supported OS: **Ubuntu 22.04 / 24.04** and **Debian 12+** (`amd64` & `arm64`).

- LANGKAH-LANGKAH INSTALLASI:

```bash
apt-get update -qq && apt-get install -y -qq git tmux
```
```bash
tmux new -s a2vpn
```
```bash
git clone https://github.com/Elysya28/A2vpn-Dashboard.git /opt/a2vpn-src
```
```bash
cd /opt/a2vpn-src && sudo bash install.sh
```
NOTE: Jika nanti koneksi SSH terputus di tengah proses, login lagi ke VPS lalu jalankan perintah di bawah untuk melanjutkan tampilan yang sedang berjalan

```bash
tmux attach -t a2vpn
```

## NOTE : 

- CEK STATUS 

```bash
sudo a2vpn status
```
- UPDATE SCRIPT JIKA ADA PEMBAHARUSAN :
```bash
cd /opt/a2vpn-src && git pull && sudo a2vpn update
```
- BACKUP DATABASE DAN CONFIG
```bash
sudo a2vpn backup
```
- MENGATUR ULANG AUTO BACKUP DAN BERAPA FILE BACKUP MAKSIMAL
- jalankan di terminal vps
```bash
cat <<'EOF' >> /opt/a2vpn/.env
BACKUP_AUTO=true
BACKUP_RETENTION=7
EOF
```

