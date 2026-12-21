from __future__ import annotations

import base64
import io
import json
import math
import struct
import threading
import zlib
from datetime import datetime
from html import escape
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, urlparse

import qrcode

from telebot import types
from telebot.apihelper import ApiTelegramException

from app import xray
from app.db import GetDB, crud
from app.db.models import Admin as DBAdmin, CFWorkerAccount, SSHPayloadPreset, UserGroup, UserStatus
from app.models.user import UserResponse
from app.telegram.utils.keyboard import BotKeyboard, chunk_list
from app.telegram.utils.shared import format_uptime, full_subscription_url, get_user_info_text, statuses
from app.utils.core_config import list_core_config_backups, read_core_config
from app.utils.domain_certificates import domain_status
from app.utils.domain_manager import manager_status
from app.utils.panel_backup import list_local_backups
from app.utils.ssh_service import fetch_ssh_server_status
from app.utils.system import readable_size
from app.utils.telegram_settings import telegram_status

_state_lock = threading.Lock()
_chat_states: Dict[int, Dict[str, Any]] = {}
_chat_cache: Dict[int, Dict[str, Any]] = {}


def set_state(chat_id: int, step: str, data: Optional[dict] = None) -> None:
    with _state_lock:
        _chat_states[chat_id] = {"step": step, "data": dict(data or {})}


def get_state(chat_id: int) -> Optional[Dict[str, Any]]:
    with _state_lock:
        st = _chat_states.get(chat_id)
        return dict(st) if st else None


def clear_state(chat_id: int) -> None:
    with _state_lock:
        _chat_states.pop(chat_id, None)


def set_cache(chat_id: int, key: str, value: Any) -> None:
    with _state_lock:
        _chat_cache.setdefault(chat_id, {})[key] = value


def get_cache(chat_id: int, key: str, default: Any = None) -> Any:
    with _state_lock:
        return _chat_cache.get(chat_id, {}).get(key, default)


def edit_or_send(
    bot,
    chat_id: int,
    message_id: Optional[int],
    text: str,
    reply_markup=None,
    parse_mode: str = "HTML",
):
    if message_id is not None:
        try:
            return bot.edit_message_text(
                text,
                chat_id,
                message_id,
                parse_mode=parse_mode,
                reply_markup=reply_markup,
                disable_web_page_preview=True,
            )
        except ApiTelegramException as err:
            desc = str(err).lower()
            if "message is not modified" in desc:
                return None
    return bot.send_message(
        chat_id,
        text,
        parse_mode=parse_mode,
        reply_markup=reply_markup,
        disable_web_page_preview=True,
    )


def send_long_message(
    bot,
    chat_id: int,
    text: str,
    parse_mode: str = "HTML",
    reply_markup=None,
    chunk_size: int = 3800,
) -> None:
    if len(text) <= chunk_size:
        bot.send_message(
            chat_id,
            text,
            parse_mode=parse_mode,
            reply_markup=reply_markup,
            disable_web_page_preview=True,
        )
        return
    parts: List[str] = []
    cur = ""
    for line in text.splitlines(keepends=True):
        if len(cur) + len(line) > chunk_size and cur:
            parts.append(cur)
            cur = ""
        if len(line) > chunk_size:
            for i in range(0, len(line), chunk_size):
                parts.append(line[i : i + chunk_size])
        else:
            cur += line
    if cur:
        parts.append(cur)
    for idx, part in enumerate(parts):
        kb = reply_markup if idx == len(parts) - 1 else None
        bot.send_message(
            chat_id,
            part,
            parse_mode=parse_mode,
            reply_markup=kb,
            disable_web_page_preview=True,
        )


def make_qr_png(text: str, scale: int = 8, border: int = 3) -> io.BytesIO:
    """Render a QR code PNG into BytesIO using pure Python (no Pillow/pypng needed)."""
    qr = qrcode.QRCode(
        error_correction=qrcode.constants.ERROR_CORRECT_L,
        box_size=1,
        border=0,
    )
    qr.add_data(text)
    qr.make(fit=True)
    matrix = qr.get_matrix()

    rows_n = len(matrix)
    cols_n = len(matrix[0]) if rows_n else 0
    width = (cols_n + border * 2) * scale
    height = (rows_n + border * 2) * scale

    white_row = b"\x00" + (b"\xff" * width)
    raw = bytearray()
    for _ in range(border * scale):
        raw.extend(white_row)
    for row in matrix:
        line = bytearray(b"\x00")
        line.extend(b"\xff" * (border * scale))
        for cell in row:
            line.extend((b"\x00" if cell else b"\xff") * scale)
        line.extend(b"\xff" * (border * scale))
        for _ in range(scale):
            raw.extend(line)
    for _ in range(border * scale):
        raw.extend(white_row)

    def _chunk(tag: bytes, payload: bytes) -> bytes:
        return (
            struct.pack("!I", len(payload))
            + tag
            + payload
            + struct.pack("!I", zlib.crc32(tag + payload) & 0xFFFFFFFF)
        )

    ihdr = struct.pack("!IIBBBBB", width, height, 8, 0, 0, 0, 0)
    idat = zlib.compress(bytes(raw), 6)
    png_bytes = (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", ihdr)
        + _chunk(b"IDAT", idat)
        + _chunk(b"IEND", b"")
    )
    buf = io.BytesIO(png_bytes)
    buf.name = "qrcode.png"
    buf.seek(0)
    return buf


def parse_gb_bytes(raw: str) -> Optional[int]:
    val = (raw or "").strip().lower().replace(",", ".")
    if val in ("0", "unlimited", "unli", "inf", "∞", "-"):
        return 0
    val = val.removesuffix("gb").strip()
    num = float(val)
    if num < 0:
        raise ValueError("Kuota tidak boleh negatif")
    if num == 0:
        return 0
    return int(round(num * 1024 * 1024 * 1024))


def parse_days_expire(raw: str) -> Optional[int]:
    val = (raw or "").strip().lower()
    if val in ("0", "never", "unlimited", "selamanya", "-"):
        return 0
    val = val.rstrip("d").removesuffix("hari").strip()
    days = int(val)
    if days < 0 or days > 36500:
        raise ValueError("Hari tidak valid")
    if days == 0:
        return 0
    return int(datetime.now().timestamp() + days * 86400)


# ---------------------------------------------------------------------------
# Screen Renderers
# ---------------------------------------------------------------------------

def render_main_menu() -> Tuple[str, types.InlineKeyboardMarkup]:
    with GetDB() as db:
        total = crud.get_users_count(db)
        active = crud.get_users_count(db, UserStatus.active)
        xray_cnt, ssh_cnt = crud.get_users_count_by_mode(db)
    ssh_data = fetch_ssh_server_status()
    ssh_online = bool(ssh_data)
    ssh_sessions = int(((ssh_data or {}).get("sessions") or {}).get("total") or 0)
    xray_online = bool(xray.core.started)
    text = (
        "🛡 <b>A2vpn Admin Bot Panel</b>\n"
        "━━━━━━━━━━━━━━━━━━━━\n"
        f"👥 <b>Total User:</b> <code>{total}</code> (Aktif: <code>{active}</code>)\n"
        f"⚡ <b>Xray:</b> <code>{'ONLINE' if xray_online else 'OFFLINE'}</code> (<code>{xray_cnt}</code> user)\n"
        f"🖥 <b>SSH:</b> <code>{'ONLINE' if ssh_online else 'OFFLINE'}</code> (<code>{ssh_cnt}</code> user · <code>{ssh_sessions}</code> sesi)\n\n"
        "Pilih menu di bawah untuk mengelola server secara penuh:"
    )
    return text, BotKeyboard.main_menu()


def render_user_list(
    chat_id: int,
    flt: str = "all",
    page: int = 1,
    search_query: Optional[str] = None,
) -> Tuple[str, types.InlineKeyboardMarkup]:
    per_page = 10
    page = max(1, int(page))
    kwargs: Dict[str, Any] = {
        "offset": (page - 1) * per_page,
        "limit": per_page,
        "return_with_count": True,
    }
    if search_query:
        kwargs["search"] = search_query
    if flt == "xray":
        kwargs["mode"] = "xray"
    elif flt == "ssh":
        kwargs["mode"] = "ssh"
    elif flt in ("active", "expired", "limited", "disabled", "on_hold"):
        kwargs["status"] = UserStatus(flt)

    with GetDB() as db:
        users, total = crud.get_users(db, **kwargs)
        user_items = [
            {
                "id": u.id,
                "username": u.username,
                "status": u.status,
                "is_ssh": any(
                    (p.type.value if hasattr(p.type, "value") else str(p.type)) == "ssh"
                    for p in (u.proxies or [])
                ),
            }
            for u in users
        ]

    total_pages = max(1, math.ceil(total / per_page))
    if page > total_pages:
        page = total_pages

    label_map = {
        "all": "Semua",
        "xray": "Xray",
        "ssh": "SSH",
        "active": "Aktif",
        "expired": "Expired",
        "limited": "Limited",
        "disabled": "Nonaktif",
        "on_hold": "On-Hold",
        "search": f"Cari: {search_query or ''}",
    }
    title = label_map.get(flt, flt)
    lines = [
        f"👥 <b>Daftar User — {escape(title)}</b>",
        f"Total: <code>{total}</code> | Halaman: <code>{page}/{total_pages}</code>",
    ]
    if not user_items:
        lines.append("\n<i>Tidak ada user yang cocok.</i>")

    kb = types.InlineKeyboardMarkup(row_width=2)
    # Filter bar
    kb.row(
        types.InlineKeyboardButton("• Semua" if flt == "all" else "Semua", callback_data="u:list:all:1"),
        types.InlineKeyboardButton("• Xray" if flt == "xray" else "Xray", callback_data="u:list:xray:1"),
        types.InlineKeyboardButton("• SSH" if flt == "ssh" else "SSH", callback_data="u:list:ssh:1"),
    )
    kb.row(
        types.InlineKeyboardButton("• Aktif" if flt == "active" else "Aktif", callback_data="u:list:active:1"),
        types.InlineKeyboardButton("• Expired" if flt == "expired" else "Expired", callback_data="u:list:expired:1"),
        types.InlineKeyboardButton("• Nonaktif" if flt == "disabled" else "Nonaktif", callback_data="u:list:disabled:1"),
    )
    for row in chunk_list(user_items, 2):
        btns = []
        for u in row:
            icon = statuses.get(u["status"], "•")
            proto_badge = "SSH" if u["is_ssh"] else "Xray"
            btns.append(
                types.InlineKeyboardButton(
                    f"{icon} {u['username']} [{proto_badge}]",
                    callback_data=f"u:v:{u['id']}",
                )
            )
        kb.row(*btns)

    nav = []
    if page > 1:
        nav.append(types.InlineKeyboardButton("⬅️ Prev", callback_data=f"u:list:{flt}:{page - 1}"))
    if page < total_pages:
        nav.append(types.InlineKeyboardButton("Next ➡️", callback_data=f"u:list:{flt}:{page + 1}"))
    if nav:
        kb.row(*nav)

    kb.row(
        types.InlineKeyboardButton("🔍 Cari User", callback_data="u:search"),
        types.InlineKeyboardButton("➕ Buat User", callback_data="u:new"),
    )
    kb.row(types.InlineKeyboardButton("🏠 Menu Utama", callback_data="m:home"))
    set_cache(chat_id, "last_user_list_cb", f"u:list:{flt}:{page}")
    return "\n".join(lines), kb


def render_user_detail(chat_id: int, uid: int) -> Tuple[str, types.InlineKeyboardMarkup]:
    with GetDB() as db:
        dbuser = crud.get_user_by_id(db, uid)
        if not dbuser:
            return "❌ User tidak ditemukan.", BotKeyboard.back_home()
        text = get_user_info_text(dbuser)
        back_cb = get_cache(chat_id, "last_user_list_cb", "u:list:all:1")
        kb = BotKeyboard.user_menu(
            {"id": dbuser.id, "username": dbuser.username, "status": dbuser.status},
            with_back=True,
            back_cb=back_cb,
        )
        return text, kb


def render_user_edit_menu(uid: int) -> Tuple[str, types.InlineKeyboardMarkup]:
    with GetDB() as db:
        dbuser = crud.get_user_by_id(db, uid)
        if not dbuser:
            return "❌ User tidak ditemukan.", BotKeyboard.back_home()
        proto_keys = [
            p.type.value if hasattr(p.type, "value") else str(p.type)
            for p in dbuser.proxies
        ]
        is_ssh = "ssh" in proto_keys and len(proto_keys) == 1
        text = (
            f"✏️ <b>Edit User:</b> <code>{escape(dbuser.username)}</code>\n"
            "Pilih data yang ingin diubah:"
        )
        kb = types.InlineKeyboardMarkup(row_width=2)
        kb.add(
            types.InlineKeyboardButton("🔋 Kuota (GB)", callback_data=f"u:ef:quota:{uid}"),
            types.InlineKeyboardButton("📅 Masa Aktif (Hari)", callback_data=f"u:ef:expire:{uid}"),
        )
        kb.add(
            types.InlineKeyboardButton("♻️ Reset Berkala", callback_data=f"u:ef:reset:{uid}"),
            types.InlineKeyboardButton("📱 Maks IP", callback_data=f"u:ef:maxip:{uid}"),
        )
        if is_ssh:
            kb.add(
                types.InlineKeyboardButton("🔐 Ganti Password SSH", callback_data=f"u:ef:sshpass:{uid}"),
            )
        else:
            if "trojan" in proto_keys:
                kb.add(
                    types.InlineKeyboardButton("🛡 Ganti Pass Trojan", callback_data=f"u:ef:trojanpass:{uid}"),
                )
            kb.add(
                types.InlineKeyboardButton("🌐 Protokol & Inbound", callback_data=f"u:ef:proto:{uid}"),
            )
        kb.add(
            types.InlineKeyboardButton("📁 Ubah Grup", callback_data=f"u:ef:group:{uid}"),
            types.InlineKeyboardButton("📝 Ubah Catatan", callback_data=f"u:ef:note:{uid}"),
        )
        kb.add(
            types.InlineKeyboardButton("👨‍💼 Ubah Admin Pemilik", callback_data=f"u:ef:owner:{uid}"),
        )
        kb.add(
            types.InlineKeyboardButton("🔙 Detail User", callback_data=f"u:v:{uid}"),
            types.InlineKeyboardButton("🏠 Menu", callback_data="m:home"),
        )
        return text, kb


def parse_proxy_link_info(link: str) -> Dict[str, str]:
    """Extract protocol, transport, TLS/NTLS mode, and port labels from a share link."""
    raw = (link or "").strip()
    lower = raw.lower()
    if lower.startswith("vmess://"):
        try:
            b64 = raw[8:].strip()
            pad = "=" * ((4 - len(b64) % 4) % 4)
            obj = json.loads(base64.b64decode(b64 + pad).decode("utf-8", errors="ignore"))
            port = str(obj.get("port") or "")
            net = str(obj.get("net") or "ws").upper()
            tls_val = str(obj.get("tls") or "").lower()
            is_tls = tls_val == "tls" or port == "443"
            mode = "TLS" if is_tls else "NTLS"
            icon = "🔒" if is_tls else "🔓"
            port_txt = f"Port {port}" if port else mode
            return {
                "protocol": "VMess",
                "net": net,
                "mode": mode,
                "port": port,
                "icon": icon,
                "label": f"VMess {net} {mode} ({port_txt})",
                "short_label": f"VMess {mode} ({port})" if port else f"VMess {mode}",
            }
        except Exception:
            pass

    if "://" in raw:
        try:
            parsed = urlparse(raw)
            scheme = (parsed.scheme or "").lower()
            proto_map = {
                "vless": "VLESS",
                "trojan": "Trojan",
                "ss": "Shadowsocks",
                "ssh": "SSH",
            }
            proto = proto_map.get(scheme, scheme.upper() or "VPN")
            port = str(parsed.port or ("443" if scheme == "trojan" else ""))
            qs = parse_qs(parsed.query or "")
            net = (qs.get("type", ["ws"])[0] or "ws").upper()
            sec = (qs.get("security", [""])[0] or "").lower()
            if scheme == "ssh":
                port_txt = f"Port {port}" if port else "SSH"
                return {
                    "protocol": "SSH",
                    "net": "SSH",
                    "mode": "SSH",
                    "port": port,
                    "icon": "💻",
                    "label": f"SSH ({port_txt})",
                    "short_label": f"SSH ({port})" if port else "SSH",
                }
            if sec == "reality":
                mode = "Reality"
                icon = "🔒"
            else:
                is_tls = sec == "tls" or (scheme == "trojan" and sec != "none") or port == "443"
                mode = "TLS" if is_tls else "NTLS"
                icon = "🔒" if is_tls else "🔓"
            port_txt = f"Port {port}" if port else mode
            return {
                "protocol": proto,
                "net": net,
                "mode": mode,
                "port": port,
                "icon": icon,
                "label": f"{proto} {net} {mode} ({port_txt})",
                "short_label": f"{proto} {mode} ({port})" if port else f"{proto} {mode}",
            }
        except Exception:
            pass

    return {
        "protocol": "VPN",
        "net": "",
        "mode": "Config",
        "port": "",
        "icon": "📡",
        "label": "VPN Config",
        "short_label": "VPN Config",
    }


def render_user_configs_text(uid: int, mode_filter: str = "all") -> Tuple[Optional[str], Optional[str]]:
    """Return (formatted_html_text, sub_url) for a user."""
    with GetDB() as db:
        dbuser = crud.get_user_by_id(db, uid)
        if not dbuser:
            return None, None
        user = UserResponse.model_validate(dbuser)
        sub_url = full_subscription_url(user.subscription_url)
        proto_keys = [
            k.value if hasattr(k, "value") else str(k) for k in (user.proxies or {}).keys()
        ]
        is_ssh = "ssh" in proto_keys and len(proto_keys) == 1

        mode_filter = (mode_filter or "all").lower()
        filter_badge = {
            "tls": " [TLS 443]",
            "ntls": " [NTLS 80]",
        }.get(mode_filter, "")
        sections = [f"📡 <b>Config & Link{filter_badge} — <code>{escape(user.username)}</code></b>"]
        if sub_url and sub_url != "-":
            sections.append(f"🚀 <b>Subscription URL:</b>\n<code>{escape(sub_url)}</code>")

        shown = 0
        for idx, link in enumerate(user.links or [], 1):
            if link and link.lstrip().startswith("==="):
                if mode_filter == "all":
                    sections.append(f"<b>Config #{idx}:</b>\n<pre>{escape(link)}</pre>")
                    shown += 1
                continue
            info = parse_proxy_link_info(link)
            mode_low = info["mode"].lower()
            if mode_filter == "tls" and mode_low not in {"tls", "reality"}:
                continue
            if mode_filter == "ntls" and mode_low != "ntls":
                continue
            sections.append(
                f"{info['icon']} <b>{idx}. {escape(info['label'])}:</b>\n<pre>{escape(link)}</pre>"
            )
            shown += 1

        if (user.links or []) and shown == 0:
            sections.append(
                f"ℹ️ Tidak ada link mode <b>{escape(mode_filter.upper())}</b> untuk user ini."
            )

        if is_ssh:
            from app.routers.subscription import _render_ssh_payloads_for_user

            rendered_payloads = _render_ssh_payloads_for_user(db, user)
            if rendered_payloads:
                sections.append("<b>🧩 SSH Payload Presets:</b>")
                for p in rendered_payloads[:6]:
                    sections.append(
                        f"• <b>{escape(p['name'])}</b> ({escape(p.get('mode') or 'WS TLS')})"
                        + (f" | Proxy: <code>{escape(p['proxy'])}</code>" if p.get("proxy") else "")
                        + f"\n<pre>{escape(p['payload'])}</pre>"
                    )
        return "\n\n".join(sections), sub_url


def render_groups_list() -> Tuple[str, types.InlineKeyboardMarkup]:
    with GetDB() as db:
        groups = db.query(UserGroup).order_by(UserGroup.id.asc()).all()
        items = [
            {
                "id": g.id,
                "name": g.name,
                "default_data_limit": g.default_data_limit,
                "default_expire_days": g.default_expire_days,
                "count": db.query(crud.User).filter(crud.User.group_id == g.id).count(),
            }
            for g in groups
        ]
    lines = ["📁 <b>Kelola Grup User</b>", "━━━━━━━━━━━━━━━━━━━━"]
    if not items:
        lines.append("<i>Belum ada grup.</i>")
    kb = types.InlineKeyboardMarkup(row_width=1)
    for g in items:
        cnt = g["count"]
        dl = readable_size(g["default_data_limit"]) if g["default_data_limit"] else "Unli"
        exp = f"{g['default_expire_days']}h" if g["default_expire_days"] else "Unli"
        lines.append(f"• <b>{escape(g['name'])}</b> — <code>{cnt}</code> user (Default: {dl}, {exp})")
        kb.add(types.InlineKeyboardButton(f"📁 {g['name']} ({cnt} user)", callback_data=f"g:v:{g['id']}"))
    kb.row(
        types.InlineKeyboardButton("➕ Buat Grup Baru", callback_data="g:new"),
        types.InlineKeyboardButton("🏠 Menu Utama", callback_data="m:home"),
    )
    return "\n".join(lines), kb


def render_ssh_server() -> Tuple[str, types.InlineKeyboardMarkup]:
    data = fetch_ssh_server_status()
    if not data:
        text = "🖥 <b>SSH Server</b>\n\n❌ <b>Status:</b> <code>OFFLINE / Tidak merespons</code>"
        kb = BotKeyboard.back_home([
            [types.InlineKeyboardButton("🧩 Kelola Payload Presets", callback_data="s:pl")],
            [types.InlineKeyboardButton("🔄 Refresh", callback_data="s:home")],
        ])
        return text, kb

    listeners = data.get("listeners") or {}
    sessions = data.get("sessions") or {}
    auth = data.get("auth") or {}
    cooldown = data.get("cooldown") or {}
    active_users = sessions.get("by_user") or []
    blocked_ips = auth.get("blocked_ips") or []
    cooldown_users = cooldown.get("users") or []

    lines = [
        "🖥 <b>SSH / SSH-WS Server</b>",
        "━━━━━━━━━━━━━━━━━━━━",
        f"🟢 <b>Status:</b> <code>ONLINE</code> | ⏱ <b>Uptime:</b> <code>{format_uptime(data.get('uptime_seconds', 0))}</code>",
        f"🔌 <b>WS:</b> <code>{escape(str(listeners.get('ws') or '-'))}</code> | <b>Raw:</b> <code>{escape(str(listeners.get('raw') or '-'))}</code>",
        f"👥 <b>Sesi Aktif:</b> <code>{sessions.get('total', 0)}</code> | 🚫 <b>IP Block:</b> <code>{len(blocked_ips)}</code> | ⏳ <b>Cooldown:</b> <code>{len(cooldown_users)}</code>",
    ]
    if active_users:
        lines.append("\n<b>User Online:</b>")
        for item in active_users[:12]:
            uname = item.get("username", "?")
            cnt = item.get("count", 0)
            ips = ", ".join(item.get("ips") or [])
            lines.append(f"• <code>{escape(uname)}</code> ({cnt} sesi: <code>{escape(ips)}</code>)")
    if cooldown_users:
        lines.append("\n<b>Cooldown Max-IP:</b>")
        for item in cooldown_users[:10]:
            lines.append(f"• <code>{escape(str(item.get('username')))}</code> ({item.get('remaining_seconds', 0)}d)")
    if blocked_ips:
        lines.append("\n<b>IP Terblokir Auth:</b>")
        for item in blocked_ips[:10]:
            lines.append(f"• <code>{escape(str(item.get('ip')))}</code>")

    banner = (data.get("banner") or "").strip()
    if banner:
        lines.append(f"\n📢 <b>Banner:</b> <pre>{escape(banner[:300])}</pre>")

    kb = types.InlineKeyboardMarkup(row_width=2)
    kb.add(
        types.InlineKeyboardButton("👢 Kick Sesi User", callback_data="s:kick"),
        types.InlineKeyboardButton("🔓 Unblock IP/Cooldown", callback_data="s:unblock"),
    )
    kb.add(
        types.InlineKeyboardButton("📢 Edit Banner SSH", callback_data="s:banner"),
        types.InlineKeyboardButton("🧩 Payload Presets", callback_data="s:pl"),
    )
    kb.add(
        types.InlineKeyboardButton("🔄 Refresh", callback_data="s:home"),
        types.InlineKeyboardButton("🏠 Menu", callback_data="m:home"),
    )
    return "\n".join(lines), kb


def render_ssh_payloads(chat_id: int) -> Tuple[str, types.InlineKeyboardMarkup]:
    with GetDB() as db:
        rows = [
            {
                "id": r.id,
                "name": r.name,
                "mode": r.mode or "WS TLS",
                "is_disabled": bool(r.is_disabled),
            }
            for r in db.query(SSHPayloadPreset).order_by(SSHPayloadPreset.id.asc()).all()
        ]
    lines = ["🧩 <b>SSH Payload Presets</b>", "━━━━━━━━━━━━━━━━━━━━"]
    if not rows:
        lines.append("<i>Belum ada preset payload.</i>")
    kb = types.InlineKeyboardMarkup(row_width=1)
    for r in rows:
        st = "🔴 Nonaktif" if r["is_disabled"] else "🟢 Aktif"
        lines.append(f"• <b>{escape(r['name'])}</b> [{escape(r['mode'])}] ({st})")
        kb.add(
            types.InlineKeyboardButton(
                f"{'🔴' if r['is_disabled'] else '🟢'} {r['name']} ({r['mode']})",
                callback_data=f"s:plv:{r['id']}",
            )
        )
    kb.row(
        types.InlineKeyboardButton("➕ Tambah Preset", callback_data="s:plnew"),
        types.InlineKeyboardButton("🔙 SSH Server", callback_data="s:home"),
    )
    kb.row(types.InlineKeyboardButton("🏠 Menu Utama", callback_data="m:home"))
    return "\n".join(lines), kb


def render_xray_server(chat_id: int) -> Tuple[str, types.InlineKeyboardMarkup]:
    from app.routers.server import get_xray_server

    with GetDB() as db:
        status = get_xray_server(db=db, admin=None)

    lines = [
        "⚡ <b>Xray Core Server</b>",
        "━━━━━━━━━━━━━━━━━━━━",
        f"Status: <code>{'🟢 ONLINE' if status.online else '🔴 OFFLINE'}</code> | Versi: <code>{escape(status.version or '-')}</code>",
        f"👥 Online: <code>{status.online_user_count}</code> user (<code>{status.online_ip_count}</code> IP) | ⏳ Cooldown: <code>{status.cooldown_user_count}</code>",
        "",
        "<b>Inbounds:</b>",
    ]
    for ib in status.inbounds:
        badge = "🟢" if ib.reachable else "🔴"
        lat = f" ({ib.latency_ms}ms)" if ib.latency_ms is not None else ""
        lines.append(
            f"{badge} <code>{escape(ib.tag)}</code> · {escape(ib.protocol)}/{escape(ib.network)} :{ib.port}{lat}"
        )

    if status.online_users:
        lines.append("\n<b>User Online / Cooldown:</b>")
        for u in status.online_users[:12]:
            cd = f" ⏳{u.cooldown_remaining_seconds}s" if u.cooldown_remaining_seconds > 0 else ""
            lines.append(f"• <code>{escape(u.username)}</code> ({u.ip_count} IP){cd}")

    kb = types.InlineKeyboardMarkup(row_width=2)
    kb.add(
        types.InlineKeyboardButton("♻️ Restart Xray", callback_data="x:rstc"),
        types.InlineKeyboardButton("🔓 Unblock Cooldown", callback_data="x:unblock"),
    )
    kb.add(
        types.InlineKeyboardButton("📄 Download Config", callback_data="x:cfg"),
        types.InlineKeyboardButton("⏪ Rollback Config", callback_data="x:backups"),
    )
    kb.add(
        types.InlineKeyboardButton("📜 Log Xray", callback_data="x:logs:xray"),
        types.InlineKeyboardButton("📜 Log SSH", callback_data="x:logs:ssh"),
    )
    kb.add(
        types.InlineKeyboardButton("📜 Log Panel", callback_data="x:logs:panel"),
        types.InlineKeyboardButton("📜 Log Nginx", callback_data="x:logs:nginx"),
    )
    kb.add(
        types.InlineKeyboardButton("🔄 Refresh", callback_data="x:home"),
        types.InlineKeyboardButton("🏠 Menu", callback_data="m:home"),
    )
    return "\n".join(lines), kb


def render_xray_backups(chat_id: int) -> Tuple[str, types.InlineKeyboardMarkup]:
    backups = list_core_config_backups()
    set_cache(chat_id, "xray_backups", [b["name"] for b in backups])
    lines = ["⏪ <b>Backup Config Xray</b>", "Pilih backup untuk di-rollback:"]
    kb = types.InlineKeyboardMarkup(row_width=1)
    for idx, b in enumerate(backups[:10]):
        kb.add(
            types.InlineKeyboardButton(
                f"⏪ {b['name']} ({readable_size(b['size'])})",
                callback_data=f"x:rb:{idx}",
            )
        )
    if not backups:
        lines.append("<i>Belum ada backup config Xray.</i>")
    kb.row(
        types.InlineKeyboardButton("🔙 Xray Server", callback_data="x:home"),
        types.InlineKeyboardButton("🏠 Menu", callback_data="m:home"),
    )
    return "\n".join(lines), kb


def render_vps_monitor() -> Tuple[str, types.InlineKeyboardMarkup]:
    from app.routers.system import get_system_monitor

    m = get_system_monitor(admin=None)
    cpu = m["cpu"]
    mem = m["memory"]
    disk = m["disk"]
    net = m["network"]
    lines = [
        "📊 <b>Monitor VPS Real-Time</b>",
        "━━━━━━━━━━━━━━━━━━━━",
        f"🖥 <b>Host:</b> <code>{escape(str(m['hostname']))}</code>",
        f"🐧 <b>OS:</b> <code>{escape(str(m['os']))}</code> ({escape(str(m['arch']))})",
        f"🌍 <b>IP:</b> <code>{escape(str(m['public_ip']))}</code> | <b>ISP:</b> <code>{escape(str(m['isp']))}</code>",
        f"📍 <b>Lokasi:</b> <code>{escape(str(m['location']))}</code>",
        f"⏱ <b>Uptime:</b> <code>{format_uptime(m['uptime_seconds'])}</code>",
        "",
        f"⚙️ <b>CPU:</b> <code>{cpu['percent']}%</code> ({cpu['cores']} core · Load: {cpu['load_1']}/{cpu['load_5']})",
        f"🧠 <b>RAM:</b> <code>{mem['percent']}%</code> ({readable_size(mem['used'])} / {readable_size(mem['total'])})",
        f"💽 <b>Swap:</b> <code>{mem['swap_percent']}%</code> ({readable_size(mem['swap_used'])} / {readable_size(mem['swap_total'])})",
        f"💾 <b>Disk:</b> <code>{disk['percent']}%</code> ({readable_size(disk['used'])} / {readable_size(disk['total'])})",
        f"📶 <b>Net ({escape(str(net['interface']))}):</b> ⬇️ <code>{readable_size(net['rx_bytes_per_sec'])}/s</code> | ⬆️ <code>{readable_size(net['tx_bytes_per_sec'])}/s</code>",
    ]
    kb = types.InlineKeyboardMarkup(row_width=2)
    kb.add(
        types.InlineKeyboardButton("🔄 Refresh", callback_data="m:vps"),
        types.InlineKeyboardButton("🧹 Reset Semua Kuota", callback_data="u:rstallc"),
    )
    kb.add(types.InlineKeyboardButton("🏠 Menu Utama", callback_data="m:home"))
    return "\n".join(lines), kb


def render_domain_ssl(chat_id: int) -> Tuple[str, types.InlineKeyboardMarkup]:
    with GetDB() as db:
        dm = manager_status(db, xray)
        ds = domain_status(db)

    desired = dm.get("desired") or {}
    nginx = ds.get("nginx") or {}
    domains = ds.get("domains") or []
    set_cache(chat_id, "ssl_domains", [d["domain"] for d in domains])

    lines = [
        "🌐 <b>Domain Manager & SSL</b>",
        "━━━━━━━━━━━━━━━━━━━━",
        f"🔗 <b>Panel Domain:</b> <code>{escape(str(desired.get('panel_domain') or '-'))}</code>",
        f"🖥 <b>SSH Domain:</b> <code>{escape(str(desired.get('ssh_domain') or '-'))}</code>",
    ]
    for tag, dom in (desired.get("inbound_domains") or {}).items():
        lines.append(f"⚡ <b>{escape(tag)}:</b> <code>{escape(str(dom or '-'))}</code>")

    lines.extend([
        "",
        f"🧩 <b>Nginx Helper:</b> <code>{'ONLINE' if nginx.get('available') else 'OFFLINE'}</code>",
        f"🔁 <b>Auto-Renew SSL:</b> <code>{'AKTIF' if ds.get('auto_renew') else 'MATI'}</code>",
    ])
    if domains:
        lines.append("\n<b>Status Sertifikat:</b>")
        for d in domains:
            cert = d.get("certificate") or {}
            kind = "Let's Encrypt" if cert.get("kind") == "letsencrypt" else str(cert.get("kind") or "missing")
            days = cert.get("days_left")
            days_txt = f" ({days} hari)" if days is not None else ""
            lines.append(f"• <code>{escape(d['domain'])}</code> — {escape(kind)}{days_txt}")

    kb = types.InlineKeyboardMarkup(row_width=2)
    kb.add(
        types.InlineKeyboardButton("🔄 Renew Semua SSL", callback_data="d:renewall"),
        types.InlineKeyboardButton(
            f"Auto-Renew: {'ON' if ds.get('auto_renew') else 'OFF'}",
            callback_data="d:autorenew",
        ),
    )
    kb.add(
        types.InlineKeyboardButton("✏️ Ubah Panel Domain", callback_data="d:set:panel"),
        types.InlineKeyboardButton("✏️ Ubah SSH Domain", callback_data="d:set:ssh"),
    )
    for idx, d in enumerate(domains[:6]):
        kb.add(
            types.InlineKeyboardButton(
                f"🔐 Renew {d['domain']}",
                callback_data=f"d:rn:{idx}",
            )
        )
    kb.add(
        types.InlineKeyboardButton("🔄 Refresh", callback_data="d:home"),
        types.InlineKeyboardButton("🏠 Menu", callback_data="m:home"),
    )
    return "\n".join(lines), kb


def render_hosts_home(chat_id: int) -> Tuple[str, types.InlineKeyboardMarkup]:
    tags = list(xray.config.inbounds_by_tag.keys())
    set_cache(chat_id, "host_tags", tags)
    lines = ["🔗 <b>Host Settings per Inbound</b>", "Pilih inbound untuk melihat/mengubah host:"]
    kb = types.InlineKeyboardMarkup(row_width=2)
    with GetDB() as db:
        for idx, tag in enumerate(tags):
            cnt = len(crud.get_hosts(db, tag))
            lines.append(f"• <code>{escape(tag)}</code> (<code>{cnt}</code> host)")
            kb.add(types.InlineKeyboardButton(f"🔗 {tag} ({cnt})", callback_data=f"h:in:{idx}"))
    kb.add(types.InlineKeyboardButton("🏠 Menu Utama", callback_data="m:home"))
    return "\n".join(lines), kb


def render_nodes_cf_home() -> Tuple[str, types.InlineKeyboardMarkup]:
    with GetDB() as db:
        nodes = [
            {
                "name": n.name,
                "address": n.address,
                "port": n.port,
                "status": getattr(n.status, "value", str(n.status)),
            }
            for n in crud.get_nodes(db)
        ]
        cf_accounts = [
            {"label": c.label, "daily_limit": c.daily_limit}
            for c in db.query(CFWorkerAccount).order_by(CFWorkerAccount.id.asc()).all()
        ]
    lines = [
        "🧩 <b>Xray Nodes & Cloudflare Workers</b>",
        "━━━━━━━━━━━━━━━━━━━━",
        f"🌐 <b>Nodes:</b> <code>{len(nodes)}</code> | ☁️ <b>Akun CF Workers:</b> <code>{len(cf_accounts)}</code>",
    ]
    for n in nodes[:10]:
        lines.append(f"• Node <b>{escape(n['name'])}</b> (<code>{escape(n['address'])}:{n['port']}</code>) — {escape(n['status'])}")
    if cf_accounts:
        lines.append("\n<b>Cloudflare Accounts:</b>")
        for c in cf_accounts[:10]:
            lines.append(f"• <b>{escape(c['label'])}</b> (Limit: {c['daily_limit']}/hari)")

    kb = types.InlineKeyboardMarkup(row_width=2)
    kb.add(
        types.InlineKeyboardButton("🌐 Kelola Nodes", callback_data="n:nodes"),
        types.InlineKeyboardButton("☁️ CF Workers Usage", callback_data="cf:list"),
    )
    kb.add(types.InlineKeyboardButton("🏠 Menu Utama", callback_data="m:home"))
    return "\n".join(lines), kb


def render_backups(chat_id: int) -> Tuple[str, types.InlineKeyboardMarkup]:
    backups = list_local_backups()
    set_cache(chat_id, "backups", [b["name"] for b in backups])
    lines = [
        "💾 <b>Backup & Restore Panel</b>",
        "━━━━━━━━━━━━━━━━━━━━",
        f"Jumlah backup lokal: <code>{len(backups)}</code>",
        "<i>Anda juga bisa mengirim file <code>.zip</code> backup langsung ke chat ini untuk melakukan upload &amp; restore.</i>",
    ]
    kb = types.InlineKeyboardMarkup(row_width=2)
    kb.add(
        types.InlineKeyboardButton("➕ Buat Backup Baru", callback_data="b:create"),
        types.InlineKeyboardButton("📤 Kirim Backup Terbaru", callback_data="b:sendlatest"),
    )
    for idx, b in enumerate(backups[:8]):
        lines.append(f"• <code>{escape(b['name'])}</code> ({readable_size(b['size'])})")
        kb.row(
            types.InlineKeyboardButton(f"📥 {b['name'][:22]}", callback_data=f"b:dl:{idx}"),
            types.InlineKeyboardButton("♻️ Restore", callback_data=f"b:rsc:{idx}"),
            types.InlineKeyboardButton("🗑", callback_data=f"b:rmc:{idx}"),
        )
    kb.row(
        types.InlineKeyboardButton("🔄 Refresh", callback_data="b:home"),
        types.InlineKeyboardButton("🏠 Menu", callback_data="m:home"),
    )
    return "\n".join(lines), kb


def render_admins_telegram() -> Tuple[str, types.InlineKeyboardMarkup]:
    with GetDB() as db:
        admins = [
            {"id": a.id, "username": a.username, "is_sudo": bool(a.is_sudo)}
            for a in crud.get_admins(db)
        ]
    tg = telegram_status()
    lines = [
        "👨‍💼 <b>Admin Panel & Pengaturan Bot</b>",
        "━━━━━━━━━━━━━━━━━━━━",
        f"👤 <b>Total Admin:</b> <code>{len(admins)}</code>",
    ]
    kb = types.InlineKeyboardMarkup(row_width=2)
    for a in admins[:10]:
        role = "Sudo" if a["is_sudo"] else "Admin"
        lines.append(f"• <code>{escape(a['username'])}</code> ({role})")
        kb.add(
            types.InlineKeyboardButton(
                f"{'👑' if a['is_sudo'] else '👤'} {a['username']}",
                callback_data=f"a:v:{a['id']}",
            )
        )
    lines.extend([
        "",
        "<b>🔔 Notifikasi Telegram:</b>",
        f"• Backup: <code>{'ON' if tg['notify_backup'] else 'OFF'}</code> | Kirim ZIP: <code>{'ON' if tg['send_backup_file'] else 'OFF'}</code>",
        f"• Layanan: <code>{'ON' if tg['notify_service'] else 'OFF'}</code> | Peringatan User: <code>{'ON' if tg['notify_users'] else 'OFF'}</code>",
    ])
    kb.row(
        types.InlineKeyboardButton("➕ Tambah Admin", callback_data="a:new"),
        types.InlineKeyboardButton("🔔 Atur Notifikasi", callback_data="t:home"),
    )
    kb.row(types.InlineKeyboardButton("🏠 Menu Utama", callback_data="m:home"))
    return "\n".join(lines), kb


def render_telegram_toggles() -> Tuple[str, types.InlineKeyboardMarkup]:
    tg = telegram_status()
    lines = [
        "🔔 <b>Pengaturan Notifikasi Telegram</b>",
        "━━━━━━━━━━━━━━━━━━━━",
        f"Admin IDs terdaftar: <code>{', '.join(str(x) for x in tg['admin_ids']) or '-'}</code>",
        f"Logger Channel ID: <code>{tg['logger_channel_id'] or '-'}</code>",
        "",
        "<i>Catatan: Perubahan Token Bot dan Admin ID awal tetap dilakukan melalui Web Panel → Sistem → Telegram.</i>",
    ]
    kb = types.InlineKeyboardMarkup(row_width=1)
    flags = [
        ("notify_backup", "☁️ Notifikasi Backup"),
        ("send_backup_file", "📦 Kirim File ZIP Backup"),
        ("notify_service", "🖥 Peringatan Layanan (SSH/Xray/Nginx)"),
        ("notify_users", "👥 Peringatan User (Expired/Kuota 90%)"),
    ]
    for key, label in flags:
        state_lbl = "🟢 ON" if tg[key] else "🔴 OFF"
        kb.add(types.InlineKeyboardButton(f"{label}: {state_lbl}", callback_data=f"t:tgl:{key}"))
    kb.row(
        types.InlineKeyboardButton("🔙 Admin & Bot", callback_data="a:home"),
        types.InlineKeyboardButton("🏠 Menu", callback_data="m:home"),
    )
    return "\n".join(lines), kb
