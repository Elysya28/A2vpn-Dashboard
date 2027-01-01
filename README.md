<div align="center">

# A2vpn Dashboard

</div>

**VPN Panel for Xray (VMess · VLESS · Trojan) & SSH-WS over Port 80 / 443**

## Instalasi

Supported OS: **Ubuntu 22.04 / 24.04** and **Debian 12+** (`amd64` & `arm64`).

Syarat sebelum install:

- Jalankan sebagai **root** di VPS baru
- Domain panel sudah diarahkan (A record) ke IP VPS
- Port **80** dan **443** terbuka

Perintah install satu baris:

```bash
apt-get update && apt-get install -y git && git clone https://github.com/Elysya28/A2vpn-Dashboard.git && cd A2vpn-Dashboard && bash install.sh
```

Saat script berjalan, kamu akan diminta mengisi:

1. Domain Panel
2. Domain SSH-WS (Enter = sama dengan domain panel)
3. Email SSL Let's Encrypt (opsional, Enter untuk lewati)
4. Username Admin Panel
5. Password Admin (Enter = dibuatkan otomatis, ditampilkan di akhir instalasi)

Setelah selesai, buka `https://domain-panel-kamu/dashboard/` dan login dengan akun admin yang dibuat.

## Catatan

- CEK STATUS

```bash
sudo a2vpn status
```

- UPDATE JIKA ADA PEMBARUAN

```bash
sudo a2vpn update
```

Cukup satu perintah itu, tanpa `cd` dan tanpa `git pull`. Script menarik image terbaru, memperbarui panel, binary SSH-WS, helper, dan CLI-nya sendiri, lalu memastikan panel menyala lagi. Update berjalan di latar belakang, jadi aman bila koneksi SSH putus di tengah jalan; kemajuannya tercatat di `/var/log/a2vpn-update.log`.

- BACKUP DATABASE DAN CONFIG

```bash
sudo a2vpn backup
```
