from typing import Dict, List, Union

from fastapi import APIRouter, Depends, HTTPException

from app import __version__, xray
from app.db import Session, crud, get_db
from app.models.admin import Admin
from app.models.proxy import ProxyHost, ProxyInbound, ProxyTypes
from app.models.system import SystemStats
from app.models.user import UserStatus
from app.utils import responses
from app.utils.system import cpu_usage, memory_usage, realtime_bandwidth

router = APIRouter(tags=["System"], prefix="/api", responses={401: responses._401})


@router.get("/system", response_model=SystemStats)
def get_system_stats(
    db: Session = Depends(get_db), admin: Admin = Depends(Admin.get_current)
):
    """Fetch system stats including memory, CPU, and user metrics."""
    mem = memory_usage()
    cpu = cpu_usage()
    system = crud.get_system_usage(db)
    dbadmin: Union[Admin, None] = crud.get_admin(db, admin.username)

    total_user = crud.get_users_count(db, admin=dbadmin if not admin.is_sudo else None)
    users_active = crud.get_users_count(
        db, status=UserStatus.active, admin=dbadmin if not admin.is_sudo else None
    )
    users_disabled = crud.get_users_count(
        db, status=UserStatus.disabled, admin=dbadmin if not admin.is_sudo else None
    )
    users_on_hold = crud.get_users_count(
        db, status=UserStatus.on_hold, admin=dbadmin if not admin.is_sudo else None
    )
    users_expired = crud.get_users_count(
        db, status=UserStatus.expired, admin=dbadmin if not admin.is_sudo else None
    )
    users_limited = crud.get_users_count(
        db, status=UserStatus.limited, admin=dbadmin if not admin.is_sudo else None
    )
    online_users = crud.count_online_users(db, 24)
    users_xray, users_ssh = crud.get_users_count_by_mode(
        db, admin=dbadmin if not admin.is_sudo else None
    )
    realtime_bandwidth_stats = realtime_bandwidth()

    return SystemStats(
        version=__version__,
        mem_total=mem.total,
        mem_used=mem.used,
        cpu_cores=cpu.cores,
        cpu_usage=cpu.percent,
        total_user=total_user,
        online_users=online_users,
        users_active=users_active,
        users_disabled=users_disabled,
        users_expired=users_expired,
        users_limited=users_limited,
        users_on_hold=users_on_hold,
        users_xray=users_xray,
        users_ssh=users_ssh,
        incoming_bandwidth=system.uplink,
        outgoing_bandwidth=system.downlink,
        incoming_bandwidth_speed=realtime_bandwidth_stats.incoming_bytes,
        outgoing_bandwidth_speed=realtime_bandwidth_stats.outgoing_bytes,
    )


@router.get("/inbounds", response_model=Dict[ProxyTypes, List[ProxyInbound]])
def get_inbounds(admin: Admin = Depends(Admin.get_current)):
    """Retrieve inbound configurations grouped by protocol."""
    return xray.config.inbounds_by_protocol


@router.get(
    "/hosts", response_model=Dict[str, List[ProxyHost]], responses={403: responses._403}
)
def get_hosts(
    db: Session = Depends(get_db), admin: Admin = Depends(Admin.check_sudo_admin)
):
    """Get a list of proxy hosts grouped by inbound tag."""
    hosts = {tag: crud.get_hosts(db, tag) for tag in xray.config.inbounds_by_tag}
    return hosts


@router.put(
    "/hosts", response_model=Dict[str, List[ProxyHost]], responses={403: responses._403}
)
def modify_hosts(
    modified_hosts: Dict[str, List[ProxyHost]],
    db: Session = Depends(get_db),
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    """Modify proxy hosts and update the configuration."""
    for inbound_tag in modified_hosts:
        if inbound_tag not in xray.config.inbounds_by_tag:
            raise HTTPException(
                status_code=400, detail=f"Inbound {inbound_tag} doesn't exist"
            )

    for inbound_tag, hosts in modified_hosts.items():
        crud.update_hosts(db, inbound_tag, hosts)

    xray.hosts.update()

    return {tag: crud.get_hosts(db, tag) for tag in xray.config.inbounds_by_tag}


import json as _json
import os as _os
import platform as _platform
import socket as _socket
import time as _time
import urllib.request as _urllib_request

import psutil as _psutil

_MONITOR_GEO_CACHE = {"ts": 0.0, "public_ip": "", "isp": "", "location": ""}
_MONITOR_NET_PREV = {"ts": 0.0, "rx": 0, "tx": 0}


def _read_cpu_model() -> str:
    try:
        with open("/proc/cpuinfo", "r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                if line.lower().startswith("model name"):
                    parts = line.split(":", 1)
                    if len(parts) == 2 and parts[1].strip():
                        return parts[1].strip()
    except Exception:
        pass
    return _platform.processor() or _platform.machine() or "CPU"


def _read_host_uptime() -> int:
    try:
        with open("/proc/uptime", "r", encoding="utf-8") as f:
            return int(float(f.read().split()[0]))
    except Exception:
        try:
            return max(0, int(_time.time() - _psutil.boot_time()))
        except Exception:
            return 0


def _read_os_pretty() -> str:
    for path in ("/host/etc/os-release", "/etc/os-release"):
        try:
            with open(path, "r", encoding="utf-8", errors="ignore") as f:
                for line in f:
                    if line.startswith("PRETTY_NAME="):
                        return line.split("=", 1)[1].strip().strip('"')
        except Exception:
            pass
    return f"{_platform.system()} {_platform.release()}"


def _get_geo_info() -> dict:
    now = _time.time()
    if _MONITOR_GEO_CACHE["public_ip"] and (now - _MONITOR_GEO_CACHE["ts"]) < 21600:
        return {
            "public_ip": _MONITOR_GEO_CACHE["public_ip"],
            "isp": _MONITOR_GEO_CACHE["isp"],
            "location": _MONITOR_GEO_CACHE["location"],
        }

    # Try ipinfo.io first, then ip-api.com
    for url in ("https://ipinfo.io/json", "http://ip-api.com/json/?fields=query,isp,org,city,country,countryCode"):
        try:
            req = _urllib_request.Request(url, headers={"User-Agent": "A2vpn-Monitor/1.0"})
            with _urllib_request.urlopen(req, timeout=3) as resp:
                data = _json.loads(resp.read().decode("utf-8", errors="ignore"))
            if "ip" in data:
                ip = str(data.get("ip") or "")
                isp = str(data.get("org") or "")
                city = str(data.get("city") or "")
                country = str(data.get("country") or "")
                loc = ", ".join(p for p in (city, country) if p)
            else:
                ip = str(data.get("query") or "")
                isp = str(data.get("isp") or data.get("org") or "")
                city = str(data.get("city") or "")
                country = str(data.get("countryCode") or data.get("country") or "")
                loc = ", ".join(p for p in (city, country) if p)
            if ip:
                _MONITOR_GEO_CACHE.update({"ts": now, "public_ip": ip, "isp": isp, "location": loc})
                return {"public_ip": ip, "isp": isp, "location": loc}
        except Exception:
            continue

    return {
        "public_ip": _MONITOR_GEO_CACHE["public_ip"] or "-",
        "isp": _MONITOR_GEO_CACHE["isp"] or "-",
        "location": _MONITOR_GEO_CACHE["location"] or "-",
    }


def _get_live_net() -> dict:
    now = _time.monotonic()
    counters = _psutil.net_io_counters(pernic=True)
    # Sum non-loopback physical/primary interfaces to avoid double counting lo/docker bridges
    rx_total = 0
    tx_total = 0
    chosen_if = ""
    best_bytes = -1
    for name, c in counters.items():
        if name == "lo" or name.startswith(("docker", "br-", "veth")):
            continue
        rx_total += int(c.bytes_recv)
        tx_total += int(c.bytes_sent)
        if (c.bytes_recv + c.bytes_sent) > best_bytes:
            best_bytes = c.bytes_recv + c.bytes_sent
            chosen_if = name

    rx_rate = 0.0
    tx_rate = 0.0
    prev_ts = _MONITOR_NET_PREV["ts"]
    if prev_ts > 0 and now > prev_ts:
        dt = now - prev_ts
        if dt >= 0.2:
            rx_rate = max(0.0, (rx_total - _MONITOR_NET_PREV["rx"]) / dt)
            tx_rate = max(0.0, (tx_total - _MONITOR_NET_PREV["tx"]) / dt)

    _MONITOR_NET_PREV.update({"ts": now, "rx": rx_total, "tx": tx_total})
    return {
        "interface": chosen_if or "eth0",
        "rx_bytes_per_sec": round(rx_rate, 1),
        "tx_bytes_per_sec": round(tx_rate, 1),
        "rx_total": rx_total,
        "tx_total": tx_total,
    }


@router.get("/system/monitor", responses={403: responses._403})
def get_system_monitor(admin: Admin = Depends(Admin.check_sudo_admin)):
    """Return live VPS hardware, OS, ISP/IP, and real-time bandwidth metrics."""
    geo = _get_geo_info()
    vm = _psutil.virtual_memory()
    sm = _psutil.swap_memory()
    disk = _psutil.disk_usage("/")
    cpu_pct = _psutil.cpu_percent(interval=None)
    try:
        load1, load5, load15 = _os.getloadavg()
    except Exception:
        load1, load5, load15 = 0.0, 0.0, 0.0

    net = _get_live_net()
    return {
        "hostname": _socket.gethostname(),
        "os": _read_os_pretty(),
        "kernel": _platform.release(),
        "arch": _platform.machine(),
        "uptime_seconds": _read_host_uptime(),
        "public_ip": geo["public_ip"],
        "isp": geo["isp"],
        "location": geo["location"],
        "cpu": {
            "percent": round(float(cpu_pct), 1),
            "cores": _psutil.cpu_count(logical=True) or 1,
            "model": _read_cpu_model(),
            "load_1": round(load1, 2),
            "load_5": round(load5, 2),
            "load_15": round(load15, 2),
        },
        "memory": {
            "total": int(vm.total),
            "used": int(vm.used),
            "available": int(vm.available),
            "percent": round(float(vm.percent), 1),
            "swap_total": int(sm.total),
            "swap_used": int(sm.used),
            "swap_percent": round(float(sm.percent), 1),
        },
        "disk": {
            "total": int(disk.total),
            "used": int(disk.used),
            "free": int(disk.free),
            "percent": round(float(disk.percent), 1),
            "mount": "/",
        },
        "network": net,
    }
