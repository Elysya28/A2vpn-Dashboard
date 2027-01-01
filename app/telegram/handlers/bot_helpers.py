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

from app.db import GetDB, crud
from app.db.models import UserStatus
from app.models.user import UserResponse
from app.telegram.utils.keyboard import BotKeyboard, chunk_list
from app.telegram.utils.shared import full_subscription_url, get_user_info_text, user_presence
from app.utils.panel_backup import list_local_backups
from app.utils.system import readable_size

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


# ---------------------------------------------------------------------------
# One active menu per chat
#
# Every menu/screen the bot shows is recorded per chat. Navigating edits
# that message in place; when a new message has to be sent instead
# (slash command, text-input step, photo, long config text, or an edit
# Telegram refuses, e.g. the old screen is a photo), the previously
# recorded menu messages are deleted so menus never pile up in the chat.
# Backup documents and automatic notifications are deliberately NOT
# recorded here, so navigation never deletes them.
# The recorded ids are persisted beside telegram.json so the cleanup
# also works for the menu that was open before a panel restart/update.
# ---------------------------------------------------------------------------

_menu_messages: Optional[Dict[int, List[int]]] = None


def _menu_state_path():
    from pathlib import Path

    from config import XRAY_JSON

    return Path(XRAY_JSON).resolve().parent / "telegram_menu_state.json"


def _load_menu_messages() -> Dict[int, List[int]]:
    global _menu_messages
    if _menu_messages is None:
        loaded: Dict[int, List[int]] = {}
        try:
            raw = json.loads(_menu_state_path().read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                for chat_id, ids in raw.items():
                    clean = [int(i) for i in ids if str(i).lstrip("-").isdigit()]
                    if clean:
                        loaded[int(chat_id)] = clean
        except Exception:
            loaded = {}
        _menu_messages = loaded
    return _menu_messages


def _save_menu_messages() -> None:
    try:
        path = _menu_state_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        payload = {str(k): v for k, v in (_menu_messages or {}).items() if v}
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload), encoding="utf-8")
        tmp.replace(path)
    except Exception:
        pass


def delete_message_safe(bot, chat_id: int, message_id: Optional[int]) -> None:
    """Delete a message, ignoring every failure (too old, already gone,
    no permission, ...). Cleanup must never break a handler."""
    if not message_id:
        return
    try:
        bot.delete_message(chat_id, message_id)
    except Exception:
        pass


def _prune_menu_messages(bot, chat_id: int, keep_ids: List[int]) -> None:
    """Record keep_ids as the chat's menu messages and delete every
    previously recorded menu message that is not kept."""
    with _state_lock:
        menus = _load_menu_messages()
        old_ids = list(menus.get(chat_id, []))
        keep = [int(i) for i in keep_ids if i]
        menus[chat_id] = keep
        _save_menu_messages()
    for old_id in old_ids:
        if old_id not in keep:
            delete_message_safe(bot, chat_id, old_id)


def edit_or_send(
    bot,
    chat_id: int,
    message_id: Optional[int],
    text: str,
    reply_markup=None,
    parse_mode: str = "HTML",
) -> int:
    """Show a screen, replacing the previous menu.

    Edits message_id in place when possible. Otherwise sends a new
    message and deletes the old menu message(s) after the new one is
    safely delivered. Returns the message_id now showing the screen.
    """
    if message_id is not None:
        try:
            bot.edit_message_text(
                text,
                chat_id,
                message_id,
                parse_mode=parse_mode,
                reply_markup=reply_markup,
                disable_web_page_preview=True,
            )
            _prune_menu_messages(bot, chat_id, [message_id])
            return message_id
        except ApiTelegramException as err:
            if "message is not modified" in str(err).lower():
                _prune_menu_messages(bot, chat_id, [message_id])
                return message_id
            # e.g. the old screen is a photo, or it was already deleted:
            # fall through, send a fresh message, then remove the old one.
        except Exception:
            pass
    sent = bot.send_message(
        chat_id,
        text,
        parse_mode=parse_mode,
        reply_markup=reply_markup,
        disable_web_page_preview=True,
    )
    new_id = sent.message_id
    if message_id is not None and message_id != new_id:
        delete_message_safe(bot, chat_id, message_id)
    _prune_menu_messages(bot, chat_id, [new_id])
    return new_id


def send_long_message(
    bot,
    chat_id: int,
    text: str,
    parse_mode: str = "HTML",
    reply_markup=None,
    chunk_size: int = 3800,
    replace_previous: bool = True,
) -> int:
    """Send possibly multi-part text as the current screen.

    With replace_previous the old menu is deleted once the new text is
    delivered. Without it (config text shown under a user detail) the
    parts are recorded alongside the existing menu, so the next
    navigation cleans them up together with that menu.
    Returns the last message_id sent.
    """
    parts: List[str] = []
    if len(text) <= chunk_size:
        parts = [text]
    else:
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
    sent_ids: List[int] = []
    for idx, part in enumerate(parts):
        kb = reply_markup if idx == len(parts) - 1 else None
        sent = bot.send_message(
            chat_id,
            part,
            parse_mode=parse_mode,
            reply_markup=kb,
            disable_web_page_preview=True,
        )
        sent_ids.append(sent.message_id)
    if replace_previous:
        _prune_menu_messages(bot, chat_id, sent_ids)
    else:
        with _state_lock:
            menus = _load_menu_messages()
            menus[chat_id] = list(menus.get(chat_id, [])) + sent_ids
            _save_menu_messages()
    return sent_ids[-1]


def send_menu_photo(bot, chat_id: int, photo, caption: str, reply_markup=None):
    """Send a photo (QR code) as the current screen, deleting the
    previous menu. Navigating away from it later deletes the photo,
    because edit_or_send falls back to send + delete for photos."""
    sent = bot.send_photo(
        chat_id,
        photo,
        caption=caption,
        parse_mode="HTML",
        reply_markup=reply_markup,
    )
    _prune_menu_messages(bot, chat_id, [sent.message_id])
    return sent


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


def parse_extend_days(raw: str) -> int:
    """Parse an extension input into a plain day count (0 = Selamanya)."""
    val = (raw or "").strip().lower()
    if val in ("0", "never", "unlimited", "selamanya", "-"):
        return 0
    val = val.rstrip("d").removesuffix("hari").strip()
    days = int(val)
    if days < 0 or days > 36500:
        raise ValueError("Hari tidak valid")
    return days


def extend_expire_ts(current_expire, days: int, now_ts=None):
    """Perpanjangan masa aktif: sisa hari sekarang + input hari baru.

    Returns (new_expire_ts, remaining_days_before_extension).
    - days == 0          -> 0 (Selamanya), remaining None
    - current empty/0    -> already Selamanya, stays 0, remaining None
      (extending must never downgrade a forever account to a date)
    - current in future  -> current + days (remaining time is kept)
    - current in past    -> now + days (expired: remaining counts as 0,
      never add to a past date that could stay expired)
    """
    now = int(now_ts if now_ts is not None else datetime.now().timestamp())
    if days == 0 or not current_expire:
        return 0, None
    base = max(int(current_expire), now)
    remaining_days = (base - now) / 86400
    return base + days * 86400, remaining_days


def remaining_active_label(status, expire, on_hold_expire_duration=None, now_ts=None) -> str:
    """Short remaining-active-time label for the Telegram user list.

    - on-hold            -> "on-hold 30 hari" (its stored duration)
    - expire empty/0     -> "selamanya"
    - expired / past     -> "expired"
    - under a day left   -> "sisa 5 jam" / "sisa <1 jam"
    - otherwise          -> "sisa 30 hari" (whole days, same floor
      counting as the user-detail "X hari lagi" text)
    """
    status_value = status.value if hasattr(status, "value") else str(status)
    if status_value == UserStatus.on_hold.value:
        duration = int(on_hold_expire_duration or 0)
        if duration <= 0:
            return "on-hold"
        if duration < 86400:
            hours = duration // 3600
            return f"on-hold {hours} jam" if hours >= 1 else "on-hold <1 jam"
        return f"on-hold {duration // 86400} hari"
    if not expire:
        return "selamanya"
    now = int(now_ts if now_ts is not None else datetime.now().timestamp())
    if status_value == UserStatus.expired.value or int(expire) <= now:
        return "expired"
    delta = int(expire) - now
    if delta < 86400:
        hours = delta // 3600
        return f"sisa {hours} jam" if hours >= 1 else "sisa <1 jam"
    return f"sisa {delta // 86400} hari"


# ---------------------------------------------------------------------------
# Screen Renderers
# ---------------------------------------------------------------------------

def _server_data_usage() -> Dict[str, int]:
    """Total Xray+SSH traffic (NodeUsage hourly rows, stored in UTC).

    Period boundaries follow Asia/Jakarta (WIB, UTC+7, no DST).
    """
    from datetime import datetime, timedelta, timezone

    from sqlalchemy import func

    from app.db.models import NodeUsage

    wib = timezone(timedelta(hours=7))
    now_wib = datetime.now(wib)
    today = now_wib.replace(hour=0, minute=0, second=0, microsecond=0)
    month = today.replace(day=1)
    last_month = (month - timedelta(days=1)).replace(day=1)
    periods = {
        "today": (today, today + timedelta(days=1)),
        "yesterday": (today - timedelta(days=1), today),
        "this_month": (month, now_wib + timedelta(hours=1)),
        "last_month": (last_month, month),
    }
    result: Dict[str, int] = {}
    with GetDB() as db:
        for key, (start, end) in periods.items():
            start_utc = start.astimezone(timezone.utc).replace(tzinfo=None)
            end_utc = end.astimezone(timezone.utc).replace(tzinfo=None)
            total = (
                db.query(
                    func.coalesce(func.sum(NodeUsage.uplink), 0)
                    + func.coalesce(func.sum(NodeUsage.downlink), 0)
                )
                .filter(NodeUsage.created_at >= start_utc, NodeUsage.created_at < end_utc)
                .scalar()
            )
            result[key] = int(total or 0)
    return result


def _format_data_size(size_bytes: int) -> str:
    """Format bytes like the reference bot: 0.00 B, 47.77 GB, 1.24 TB."""
    size = float(max(0, int(size_bytes or 0)))
    for unit in ("B", "KB", "MB", "GB", "TB", "PB"):
        if size < 1024 or unit == "PB":
            return f"{size:.2f} {unit}"
        size /= 1024
    return f"{size:.2f} PB"


def render_main_menu() -> Tuple[str, types.InlineKeyboardMarkup]:
    """Front page: VPS info plus the three bot functions Josi kept."""
    from app.routers.system import _get_geo_info, _read_os_pretty
    from app.utils.domain_manager_state import load_manager_state
    from config import DOMAIN_PANEL_DOMAIN

    with GetDB() as db:
        total = crud.get_users_count(db)
        active = crud.get_users_count(db, UserStatus.active)
        # "Lock" covers every non-active, non-expired account state in
        # this panel: disabled, limited (quota reached), and on_hold.
        locked = (
            crud.get_users_count(db, UserStatus.disabled)
            + crud.get_users_count(db, UserStatus.limited)
            + crud.get_users_count(db, UserStatus.on_hold)
        )
        expired = crud.get_users_count(db, UserStatus.expired)
    domain = str(load_manager_state().get("panel_domain") or DOMAIN_PANEL_DOMAIN or "-").strip() or "-"
    try:
        public_ip = _get_geo_info().get("public_ip") or "-"
    except Exception:
        public_ip = "-"
    try:
        usage = _server_data_usage()
    except Exception:
        usage = {}
    separator = "===================="
    text = (
        "🚀 <b>MANAJEMEN VPN A2VPN</b> 🚀\n"
        f"{separator}\n"
        f"🌐 <b>Domain :</b> <code>{escape(domain)}</code>\n"
        f"🔑 <b>IP VPS :</b> <code>{escape(str(public_ip))}</code>\n"
        f"🖥️ <b>OS :</b> <code>{escape(_read_os_pretty())}</code>\n"
        f"{separator}\n"
        "📊 <b>PENGGUNAAN DATA (SERVER)</b>\n"
        f"🔹 Hari Ini : <code>{_format_data_size(usage.get('today', 0))}</code>\n"
        f"🔹 Kemarin : <code>{_format_data_size(usage.get('yesterday', 0))}</code>\n"
        f"🔹 Bulan Ini : <code>{_format_data_size(usage.get('this_month', 0))}</code>\n"
        f"🔹 Bulan Lalu : <code>{_format_data_size(usage.get('last_month', 0))}</code>\n"
        "<i>Data layanan panel (Xray + SSH)</i>\n"
        f"{separator}\n"
        f"👥 <b>TOTAL AKUN: {total}</b>\n"
        f"✅ Aktif: {active} | 🔒 Lock: {locked} | ❌ Exp: {expired}"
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
    if flt == "search":
        if search_query:
            set_cache(chat_id, "last_user_search", search_query)
        else:
            search_query = get_cache(chat_id, "last_user_search")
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
                "online_at": u.online_at,
                "expire": u.expire,
                "on_hold_expire_duration": u.on_hold_expire_duration,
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
        if total > 0:
            kwargs["offset"] = (page - 1) * per_page
            with GetDB() as db:
                users, total = crud.get_users(db, **kwargs)
                user_items = [
                    {
                        "id": u.id,
                        "username": u.username,
                        "status": u.status,
                        "online_at": u.online_at,
                "expire": u.expire,
                "on_hold_expire_duration": u.on_hold_expire_duration,
                        "is_ssh": any(
                            (p.type.value if hasattr(p.type, "value") else str(p.type)) == "ssh"
                            for p in (u.proxies or [])
                        ),
                    }
                    for u in users
                ]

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
        "🟢 Online  ⚪ Offline  🔴 Expired",
    ]
    if user_items:
        lines.append("")
        for u in user_items:
            icon, _presence_label = user_presence(u["status"], u["online_at"])
            proto_badge = "SSH" if u["is_ssh"] else "Xray"
            sisa = remaining_active_label(
                u["status"], u["expire"], u["on_hold_expire_duration"]
            )
            lines.append(
                f"{icon} <b>{escape(u['username'])}</b> [{proto_badge}] — {sisa}"
            )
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
            icon, _presence_label = user_presence(u["status"], u["online_at"])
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


