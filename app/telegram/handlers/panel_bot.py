from __future__ import annotations

import io
import json
import os
import random
import string
import tempfile
from datetime import datetime, timezone
from html import escape
from pathlib import Path
from typing import Any, Dict, List

from sqlalchemy.exc import IntegrityError
from telebot import types
from telebot.apihelper import ApiTelegramException
from telebot.util import extract_arguments

from app import logger, xray
from app.db import GetDB, crud
from app.db.models import (
    Admin as DBAdmin,
    CFWorkerAccount,
    SSHPayloadPreset,
    UserGroup,
    UserStatus,
)
from app.models.admin import AdminCreate, AdminModify
from app.models.node import NodeCreate
from app.models.proxy import ProxyHost as ProxyHostModel, ProxyTypes
from app.models.user import UserCreate, UserDataLimitResetStrategy, UserModify, UserResponse
from app.routers.backup import _restore_archive
from app.routers.cf_monitor import (
    _encrypt_token,
    _fetch_single_account_usage,
    _invalidate_cache,
    _mask_token,
    _verify_and_detect_account,
)
from app.routers.core import _apply_config, get_recent_core_logs
from app.routers.node import add_host_if_needed
from app.routers.server import get_ssh_server, get_xray_server
from app.telegram.handlers.bot_helpers import (
    clear_state,
    edit_or_send,
    get_cache,
    get_state,
    make_qr_png,
    parse_days_expire,
    parse_gb_bytes,
    parse_proxy_link_info,
    render_admins_telegram,
    render_backups,
    render_domain_ssl,
    render_groups_list,
    render_hosts_home,
    render_main_menu,
    render_nodes_cf_home,
    render_ssh_payloads,
    render_ssh_server,
    render_telegram_toggles,
    render_user_configs_text,
    render_user_detail,
    render_user_edit_menu,
    render_user_list,
    render_vps_monitor,
    render_xray_backups,
    render_xray_server,
    send_long_message,
    set_cache,
    set_state,
)
from app.telegram.utils.custom_filters import get_authorized_admin_ids
from app.telegram.utils.keyboard import BotKeyboard
from app.telegram.utils.shared import full_subscription_url, get_user_info_text
from app.utils.core_config import read_core_config_backup
from app.utils.domain_certificates import normalize_domain, renew_certificates, set_auto_renew
from app.utils.domain_manager import DomainManagerError, apply_domains, manager_status
from app.utils.panel_backup import create_backup, delete_local_backup, list_local_backups, local_backup_path
from app.utils.ssh_service import kick_ssh_user_result, unblock_ssh_ip, update_ssh_banner
from app.utils.system import readable_size
from app.utils.telegram_settings import toggle_telegram_preference
from app.xray.operations import add_user as xray_add_user, remove_user as xray_remove_user, update_user as xray_update_user
from app.utils.xray_online import (
    active_ips as xray_active_ips,
    blocked_until as xray_blocked_until,
    lock as xray_online_lock,
)
from config import XRAY_JSON


def _rand_str(length: int = 8) -> str:
    chars = string.ascii_letters + string.digits
    return "".join(random.choice(chars) for _ in range(length))


def _default_panel_admin(db):
    return db.query(DBAdmin).filter(DBAdmin.is_sudo.is_(True)).first() or db.query(DBAdmin).first()


def register(bot) -> None:
    """Register all commands, inline callback handlers, state steps, and file uploads."""

    # -----------------------------------------------------------------------
    # Public / Helper Commands
    # -----------------------------------------------------------------------
    @bot.message_handler(commands=["id"])
    def cmd_id(message: types.Message):
        uid = message.from_user.id if message.from_user else message.chat.id
        bot.reply_to(
            message,
            f"🆔 <b>Telegram User ID Anda:</b> <code>{uid}</code>\n"
            f"💬 <b>Chat ID:</b> <code>{message.chat.id}</code>\n\n"
            "Masukkan ID di atas pada menu <b>Web Panel → Sistem → Telegram → Admin Telegram IDs</b>.",
            parse_mode="HTML",
        )

    @bot.message_handler(is_admin=False, func=lambda m: bool(m.text and m.text.startswith("/")))
    def unauthorized_command(message: types.Message):
        uid = message.from_user.id if message.from_user else message.chat.id
        bot.reply_to(
            message,
            "⛔ <b>Akses Ditolak</b>\n"
            f"ID Telegram Anda (<code>{uid}</code>) belum terdaftar sebagai Admin.\n"
            "Daftarkan ID tersebut di <b>Web Panel → Sistem → Telegram → Admin Telegram IDs</b>.",
            parse_mode="HTML",
        )

    # -----------------------------------------------------------------------
    # Admin Slash Commands
    # -----------------------------------------------------------------------
    @bot.message_handler(commands=["start", "menu", "help"], is_admin=True)
    def cmd_start(message: types.Message):
        clear_state(message.chat.id)
        text, kb = render_main_menu()
        bot.send_message(message.chat.id, text, parse_mode="HTML", reply_markup=kb)

    @bot.message_handler(commands=["vps"], is_admin=True)
    def cmd_vps(message: types.Message):
        clear_state(message.chat.id)
        text, kb = render_vps_monitor()
        bot.send_message(message.chat.id, text, parse_mode="HTML", reply_markup=kb)

    @bot.message_handler(commands=["backup"], is_admin=True)
    def cmd_backup(message: types.Message):
        clear_state(message.chat.id)
        text, kb = render_backups(message.chat.id)
        bot.send_message(message.chat.id, text, parse_mode="HTML", reply_markup=kb)

    @bot.message_handler(commands=["user"], is_admin=True)
    def cmd_user(message: types.Message):
        clear_state(message.chat.id)
        args = extract_arguments(message.text or "").strip()
        if not args:
            text, kb = render_user_list(message.chat.id, "all", 1)
            return bot.send_message(message.chat.id, text, parse_mode="HTML", reply_markup=kb)
        with GetDB() as db:
            for uname in args.split():
                dbuser = crud.get_user(db, uname)
                if not dbuser:
                    bot.reply_to(message, f"❌ User <code>{escape(uname)}</code> tidak ditemukan.", parse_mode="HTML")
                    continue
                txt, kb = render_user_detail(message.chat.id, dbuser.id)
                bot.send_message(message.chat.id, txt, parse_mode="HTML", reply_markup=kb)

    @bot.message_handler(commands=["usage"], is_admin=True)
    def cmd_usage(message: types.Message):
        uname = extract_arguments(message.text or "").strip()
        if not uname:
            return bot.reply_to(message, "Gunakan: <code>/usage &lt;username&gt;</code>", parse_mode="HTML")
        with GetDB() as db:
            dbuser = crud.get_user(db, uname)
            if not dbuser:
                return bot.reply_to(message, f"❌ User <code>{escape(uname)}</code> tidak ditemukan.", parse_mode="HTML")
            txt, kb = render_user_detail(message.chat.id, dbuser.id)
            return bot.send_message(message.chat.id, txt, parse_mode="HTML", reply_markup=kb)

    # -----------------------------------------------------------------------
    # Upload .zip Backup Restore Handler
    # -----------------------------------------------------------------------
    @bot.message_handler(content_types=["document"], is_admin=True)
    def handle_document(message: types.Message):
        doc = message.document
        if not doc or not (doc.file_name or "").lower().endswith(".zip"):
            return
        chat_id = message.chat.id
        wait = bot.reply_to(message, "⏳ Mengunduh dan merestore file backup...")
        try:
            file_info = bot.get_file(doc.file_id)
            raw = bot.download_file(file_info.file_path)
            with tempfile.NamedTemporaryFile(suffix=".zip", delete=False) as tf:
                tf.write(raw)
                tmp_path = Path(tf.name)
            try:
                res = _restore_archive(tmp_path)
            finally:
                try:
                    tmp_path.unlink()
                except OSError:
                    pass
            edit_or_send(
                bot,
                chat_id,
                wait.message_id,
                f"✅ <b>Backup berhasil di-restore!</b>\n"
                f"• File: <code>{escape(doc.file_name or 'backup.zip')}</code>\n"
                f"• Nginx sync: <code>{'OK' if res.get('nginx_synced') else 'Skipped'}</code>",
                reply_markup=BotKeyboard.back_home(),
            )
        except Exception as err:
            edit_or_send(
                bot,
                chat_id,
                wait.message_id,
                f"❌ <b>Restore gagal:</b> <code>{escape(str(err))}</code>",
                reply_markup=BotKeyboard.back_home(),
            )

    # -----------------------------------------------------------------------
    # Callback Helpers for Create User Wizard
    # -----------------------------------------------------------------------
    def _wizard_prompt_step(chat_id: int, message_id: int, data: dict):
        mode = data.get("mode", "xray")
        step = data.get("step", "")

        if step == "username":
            kb = types.InlineKeyboardMarkup(row_width=2)
            kb.add(types.InlineKeyboardButton("🎲 Username Acak", callback_data="u:w:randuser"))
            kb.add(types.InlineKeyboardButton("❌ Batal", callback_data="m:home"))
            return edit_or_send(
                bot,
                chat_id,
                message_id,
                f"➕ <b>Buat User ({mode.upper()})</b>\n\nKetik <b>Username</b> (3–32 karakter, huruf/angka/`_`), atau klik tombol Acak:",
                reply_markup=kb,
            )

        if step == "protocols":
            available = list(xray.config.inbounds_by_protocol.keys())
            selected = data.get("protocols") or []
            kb = types.InlineKeyboardMarkup(row_width=2)
            for proto in available:
                pname = proto.value if hasattr(proto, "value") else str(proto)
                if pname == "ssh":
                    continue
                mark = "✅" if pname in selected else "⬜"
                kb.add(types.InlineKeyboardButton(f"{mark} {pname.upper()}", callback_data=f"u:w:ptgl:{pname}"))
            kb.row(
                types.InlineKeyboardButton("➡️ Lanjut", callback_data="u:w:pnext"),
                types.InlineKeyboardButton("❌ Batal", callback_data="m:home"),
            )
            return edit_or_send(
                bot,
                chat_id,
                message_id,
                f"➕ <b>Buat User Xray:</b> <code>{escape(data['username'])}</code>\n\nPilih satu atau lebih protokol:",
                reply_markup=kb,
            )

        if step == "trojan_pass":
            kb = types.InlineKeyboardMarkup(row_width=2)
            kb.add(
                types.InlineKeyboardButton("⏭ Otomatis (Acak)", callback_data="u:w:tpass_auto"),
                types.InlineKeyboardButton("❌ Batal", callback_data="m:home"),
            )
            return edit_or_send(
                bot,
                chat_id,
                message_id,
                "🛡 <b>Password Trojan</b>\n\nKetik password Trojan manual yang diinginkan, atau klik <b>Otomatis</b>:",
                reply_markup=kb,
            )

        if step == "ssh_pass":
            kb = types.InlineKeyboardMarkup(row_width=2)
            kb.add(
                types.InlineKeyboardButton("🎲 Password Acak", callback_data="u:w:spass_rand"),
                types.InlineKeyboardButton("❌ Batal", callback_data="m:home"),
            )
            return edit_or_send(
                bot,
                chat_id,
                message_id,
                f"🔐 <b>Password SSH</b> untuk <code>{escape(data['username'])}</code>\n\nKetik password SSH manual atau klik <b>Password Acak</b>:",
                reply_markup=kb,
            )

        if step == "max_ip":
            kb = types.InlineKeyboardMarkup(row_width=4)
            kb.add(
                types.InlineKeyboardButton("1 IP", callback_data="u:w:mip:1"),
                types.InlineKeyboardButton("2 IP", callback_data="u:w:mip:2"),
                types.InlineKeyboardButton("3 IP", callback_data="u:w:mip:3"),
                types.InlineKeyboardButton("5 IP", callback_data="u:w:mip:5"),
            )
            if mode == "xray":
                kb.add(types.InlineKeyboardButton("∞ Unlimited", callback_data="u:w:mip:0"))
            kb.add(types.InlineKeyboardButton("❌ Batal", callback_data="m:home"))
            return edit_or_send(
                bot,
                chat_id,
                message_id,
                "📱 <b>Maks IP (Multi-Login)</b>\n\nPilih di bawah atau ketik angka batas IP:",
                reply_markup=kb,
            )

        if step == "quota":
            kb = types.InlineKeyboardMarkup(row_width=3)
            kb.add(
                types.InlineKeyboardButton("10 GB", callback_data="u:w:qt:10"),
                types.InlineKeyboardButton("50 GB", callback_data="u:w:qt:50"),
                types.InlineKeyboardButton("100 GB", callback_data="u:w:qt:100"),
            )
            kb.add(
                types.InlineKeyboardButton("500 GB", callback_data="u:w:qt:500"),
                types.InlineKeyboardButton("∞ Unlimited", callback_data="u:w:qt:0"),
            )
            kb.add(types.InlineKeyboardButton("❌ Batal", callback_data="m:home"))
            return edit_or_send(
                bot,
                chat_id,
                message_id,
                "🔋 <b>Batas Kuota (GB)</b>\n\nPilih kuota atau ketik angka GB (misal <code>25</code>, atau <code>0</code> untuk Unlimited):",
                reply_markup=kb,
            )

        if step == "expire":
            kb = types.InlineKeyboardMarkup(row_width=3)
            kb.add(
                types.InlineKeyboardButton("7 Hari", callback_data="u:w:exp:7"),
                types.InlineKeyboardButton("30 Hari", callback_data="u:w:exp:30"),
                types.InlineKeyboardButton("60 Hari", callback_data="u:w:exp:60"),
            )
            kb.add(
                types.InlineKeyboardButton("365 Hari", callback_data="u:w:exp:365"),
                types.InlineKeyboardButton("∞ Selamanya", callback_data="u:w:exp:0"),
            )
            kb.add(types.InlineKeyboardButton("❌ Batal", callback_data="m:home"))
            return edit_or_send(
                bot,
                chat_id,
                message_id,
                "📅 <b>Masa Aktif (Hari)</b>\n\nPilih masa aktif atau ketik jumlah hari (<code>0</code> = Selamanya):",
                reply_markup=kb,
            )

        if step == "group":
            with GetDB() as db:
                groups = db.query(UserGroup).order_by(UserGroup.id.asc()).all()
            if not groups:
                return _wizard_finish_create(chat_id, message_id, data)
            kb = types.InlineKeyboardMarkup(row_width=2)
            kb.add(types.InlineKeyboardButton("⏭ Tanpa Grup", callback_data="u:w:grp:0"))
            for g in groups:
                kb.add(types.InlineKeyboardButton(f"📁 {g.name}", callback_data=f"u:w:grp:{g.id}"))
            kb.add(types.InlineKeyboardButton("❌ Batal", callback_data="m:home"))
            return edit_or_send(
                bot,
                chat_id,
                message_id,
                "📁 <b>Pilih Grup (Opsional)</b>:",
                reply_markup=kb,
            )

    def _wizard_finish_create(chat_id: int, message_id: int, data: dict):
        clear_state(chat_id)
        mode = data["mode"]
        username = data["username"]
        data_limit = data.get("data_limit") or None
        expire = data.get("expire") or None
        group_id = data.get("group_id") or None
        max_ip = data.get("max_ip")

        if mode == "ssh":
            proxies = {
                "ssh": {
                    "password": data.get("ssh_pass") or _rand_str(10),
                    "max_ip": max_ip if (max_ip and max_ip >= 1) else 2,
                }
            }
            inbounds = {"ssh": ["SSH"]}
            xray_max = None
        else:
            protos = data.get("protocols") or []
            proxies = {}
            inbounds = {}
            for p in protos:
                inbounds[p] = [i["tag"] for i in xray.config.inbounds_by_protocol.get(p, [])]
                if p == "trojan" and data.get("trojan_pass"):
                    proxies[p] = {"password": data["trojan_pass"]}
                else:
                    proxies[p] = {}
            xray_max = max_ip if (max_ip and max_ip > 0) else None

        try:
            new_user = UserCreate(
                username=username,
                status="active",
                data_limit=data_limit,
                expire=expire,
                xray_max_ip=xray_max,
                group_id=group_id,
                proxies=proxies,
                inbounds=inbounds,
            )
            with GetDB() as db:
                admin_obj = _default_panel_admin(db)
                dbuser = crud.create_user(db, new_user, admin=admin_obj)
                xray_add_user(dbuser)
                uid = dbuser.id
        except Exception as err:
            return edit_or_send(
                bot,
                chat_id,
                message_id,
                f"❌ <b>Gagal membuat user:</b> <code>{escape(str(err))}</code>",
                reply_markup=BotKeyboard.back_home(),
            )

        txt, kb = render_user_detail(chat_id, uid)
        edit_or_send(bot, chat_id, message_id, f"✅ <b>User berhasil dibuat!</b>\n\n{txt}", reply_markup=kb)
        cfg_txt, _ = render_user_configs_text(uid)
        if cfg_txt:
            send_long_message(bot, chat_id, cfg_txt)

    # -----------------------------------------------------------------------
    # Inline Callback Dispatcher
    # -----------------------------------------------------------------------
    @bot.callback_query_handler(is_admin=True, func=lambda c: True)
    def handle_callback(call: types.CallbackQuery):
        chat_id = call.message.chat.id
        mid = call.message.message_id
        data = call.data or ""

        try:
            bot.answer_callback_query(call.id)
        except Exception:
            pass

        try:
            return _dispatch_callback(call, chat_id, mid, data)
        except Exception as err:
            logger.exception("Telegram bot callback error (%s): %s", data, err)
            try:
                bot.send_message(
                    chat_id,
                    f"❌ <b>Terjadi kesalahan:</b> <code>{escape(str(err))}</code>",
                    parse_mode="HTML",
                    reply_markup=BotKeyboard.back_home(),
                )
            except Exception:
                pass

    def _dispatch_callback(call: types.CallbackQuery, chat_id: int, mid: int, data: str):

        # Navigation & Main
        if data in ("m:home", "cancel"):
            clear_state(chat_id)
            txt, kb = render_main_menu()
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "m:vps":
            clear_state(chat_id)
            txt, kb = render_vps_monitor()
            return edit_or_send(bot, chat_id, mid, txt, kb)

        # ---- USERS ----
        if data.startswith("u:list:"):
            clear_state(chat_id)
            _, _, flt, page_s = data.split(":", 3)
            txt, kb = render_user_list(chat_id, flt, int(page_s))
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "u:search":
            set_state(chat_id, "user_search", {})
            return edit_or_send(
                bot,
                chat_id,
                mid,
                "🔍 <b>Cari User</b>\n\nKetik sebagian username atau catatan user yang ingin dicari:",
                BotKeyboard.cancel_flow("u:list:all:1"),
            )

        if data == "u:new":
            clear_state(chat_id)
            kb = types.InlineKeyboardMarkup(row_width=2)
            kb.add(
                types.InlineKeyboardButton("⚡ Xray (VMess/VLESS/Trojan)", callback_data="u:newmode:xray"),
                types.InlineKeyboardButton("🖥 SSH / SSH-WS", callback_data="u:newmode:ssh"),
            )
            kb.add(types.InlineKeyboardButton("🏠 Menu Utama", callback_data="m:home"))
            return edit_or_send(
                bot,
                chat_id,
                mid,
                "➕ <b>Buat User Baru</b>\n\nPilih mode akun VPN:",
                kb,
            )

        if data.startswith("u:newmode:"):
            mode = data.split(":")[2]
            wdata = {"mode": mode, "step": "username", "mid": mid}
            set_state(chat_id, "create_user_wizard", wdata)
            return _wizard_prompt_step(chat_id, mid, wdata)

        if data.startswith("u:w:"):
            st = get_state(chat_id)
            if not st or st.get("step") != "create_user_wizard":
                return edit_or_send(bot, chat_id, mid, "⚠️ Sesi wizard berakhir.", BotKeyboard.main_menu())
            wdata = st["data"]
            sub = data[4:]
            if sub == "randuser":
                wdata["username"] = "u_" + _rand_str(6).lower()
                wdata["step"] = "ssh_pass" if wdata["mode"] == "ssh" else "protocols"
                if wdata["step"] == "protocols":
                    avail = [
                        (p.value if hasattr(p, "value") else str(p))
                        for p in xray.config.inbounds_by_protocol.keys()
                        if (p.value if hasattr(p, "value") else str(p)) != "ssh"
                    ]
                    wdata["protocols"] = ["vless"] if "vless" in avail else (avail[:1] if avail else [])
                set_state(chat_id, "create_user_wizard", wdata)
                return _wizard_prompt_step(chat_id, mid, wdata)
            if sub.startswith("ptgl:"):
                pname = sub.split(":", 1)[1]
                protos = list(wdata.get("protocols") or [])
                if pname in protos:
                    protos.remove(pname)
                else:
                    protos.append(pname)
                wdata["protocols"] = protos
                set_state(chat_id, "create_user_wizard", wdata)
                return _wizard_prompt_step(chat_id, mid, wdata)
            if sub == "pnext":
                protos = wdata.get("protocols") or []
                if not protos:
                    return bot.send_message(chat_id, "❌ Pilih minimal 1 protokol Xray.")
                wdata["step"] = "trojan_pass" if "trojan" in protos else "max_ip"
                set_state(chat_id, "create_user_wizard", wdata)
                return _wizard_prompt_step(chat_id, mid, wdata)
            if sub == "tpass_auto":
                wdata["trojan_pass"] = ""
                wdata["step"] = "max_ip"
                set_state(chat_id, "create_user_wizard", wdata)
                return _wizard_prompt_step(chat_id, mid, wdata)
            if sub == "spass_rand":
                wdata["ssh_pass"] = _rand_str(10)
                wdata["step"] = "max_ip"
                set_state(chat_id, "create_user_wizard", wdata)
                return _wizard_prompt_step(chat_id, mid, wdata)
            if sub.startswith("mip:"):
                wdata["max_ip"] = int(sub.split(":")[1])
                wdata["step"] = "quota"
                set_state(chat_id, "create_user_wizard", wdata)
                return _wizard_prompt_step(chat_id, mid, wdata)
            if sub.startswith("qt:"):
                gb = int(sub.split(":")[1])
                wdata["data_limit"] = gb * 1024 * 1024 * 1024 if gb > 0 else 0
                wdata["step"] = "expire"
                set_state(chat_id, "create_user_wizard", wdata)
                return _wizard_prompt_step(chat_id, mid, wdata)
            if sub.startswith("exp:"):
                days = int(sub.split(":")[1])
                wdata["expire"] = int(datetime.now().timestamp() + days * 86400) if days > 0 else 0
                wdata["step"] = "group"
                set_state(chat_id, "create_user_wizard", wdata)
                return _wizard_prompt_step(chat_id, mid, wdata)
            if sub.startswith("grp:"):
                gid = int(sub.split(":")[1])
                wdata["group_id"] = gid if gid > 0 else None
                return _wizard_finish_create(chat_id, mid, wdata)

        if data.startswith("u:v:"):
            clear_state(chat_id)
            uid = int(data.split(":")[2])
            txt, kb = render_user_detail(chat_id, uid)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data.startswith("u:tgl:"):
            uid = int(data.split(":")[2])
            with GetDB() as db:
                dbuser = crud.get_user_by_id(db, uid)
                if not dbuser:
                    return edit_or_send(bot, chat_id, mid, "❌ User tidak ditemukan.", BotKeyboard.back_home())
                new_st = UserStatus.disabled if dbuser.status == UserStatus.active else UserStatus.active
                dbuser = crud.update_user(db, dbuser, UserModify(status=new_st))
                if new_st == UserStatus.active:
                    xray_add_user(dbuser)
                else:
                    xray_remove_user(dbuser)
            txt, kb = render_user_detail(chat_id, uid)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data.startswith("u:delc:"):
            uid = int(data.split(":")[2])
            with GetDB() as db:
                dbuser = crud.get_user_by_id(db, uid)
                uname = dbuser.username if dbuser else "?"
            return edit_or_send(
                bot,
                chat_id,
                mid,
                f"⚠️ Yakin ingin menghapus user <code>{escape(uname)}</code> secara permanen?",
                BotKeyboard.confirm_action(f"u:del:{uid}", f"u:v:{uid}", "🗑 Ya, Hapus"),
            )

        if data.startswith("u:del:"):
            from types import SimpleNamespace
            uid = int(data.split(":")[2])
            with GetDB() as db:
                dbuser = crud.get_user_by_id(db, uid)
                if dbuser:
                    uname = dbuser.username
                    target = SimpleNamespace(id=dbuser.id, username=dbuser.username)
                    crud.remove_user(db, dbuser)
                    xray_remove_user(target)
                else:
                    uname = "?"
            txt, kb = render_user_list(chat_id, "all", 1)
            return edit_or_send(bot, chat_id, mid, f"🗑 User <code>{escape(uname)}</code> dihapus.\n\n{txt}", kb)

        if data.startswith("u:rstc:"):
            uid = int(data.split(":")[2])
            return edit_or_send(
                bot,
                chat_id,
                mid,
                "⚠️ Reset pemakaian kuota user ini ke <b>0 B</b>?",
                BotKeyboard.confirm_action(f"u:rst:{uid}", f"u:v:{uid}", "🔁 Ya, Reset"),
            )

        if data.startswith("u:rst:"):
            uid = int(data.split(":")[2])
            with GetDB() as db:
                dbuser = crud.get_user_by_id(db, uid)
                if dbuser:
                    dbuser = crud.reset_user_data_usage(db, dbuser)
                    if dbuser.status in (UserStatus.active, UserStatus.on_hold):
                        xray_add_user(dbuser)
            txt, kb = render_user_detail(chat_id, uid)
            return edit_or_send(bot, chat_id, mid, f"🔁 Kuota user direset.\n\n{txt}", kb)

        if data.startswith("u:rvkc:"):
            uid = int(data.split(":")[2])
            return edit_or_send(
                bot,
                chat_id,
                mid,
                "⚠️ Cabut link subscription & acak ulang kredensial proxy user ini?",
                BotKeyboard.confirm_action(f"u:rvk:{uid}", f"u:v:{uid}", "🚫 Ya, Cabut"),
            )

        if data.startswith("u:rvk:"):
            uid = int(data.split(":")[2])
            with GetDB() as db:
                dbuser = crud.get_user_by_id(db, uid)
                if dbuser:
                    dbuser = crud.revoke_user_sub(db, dbuser)
                    xray_update_user(dbuser)
            txt, kb = render_user_detail(chat_id, uid)
            return edit_or_send(bot, chat_id, mid, f"🚫 Subscription dicabut & diperbarui.\n\n{txt}", kb)

        if data.startswith("u:lnk:") or data.startswith("u:lnkf:"):
            parts = data.split(":")
            uid = int(parts[2])
            mode_filter = parts[3] if data.startswith("u:lnkf:") and len(parts) > 3 else "all"
            cfg_txt, _ = render_user_configs_text(uid, mode_filter=mode_filter)
            if not cfg_txt:
                return edit_or_send(bot, chat_id, mid, "❌ User tidak ditemukan.", BotKeyboard.back_home())
            kb = types.InlineKeyboardMarkup(row_width=3)
            kb.add(
                types.InlineKeyboardButton(
                    f"{'• ' if mode_filter == 'tls' else ''}🔒 TLS (443)",
                    callback_data=f"u:lnkf:{uid}:tls",
                ),
                types.InlineKeyboardButton(
                    f"{'• ' if mode_filter == 'ntls' else ''}🔓 NTLS (80)",
                    callback_data=f"u:lnkf:{uid}:ntls",
                ),
                types.InlineKeyboardButton(
                    f"{'• ' if mode_filter == 'all' else ''}📋 Semua",
                    callback_data=f"u:lnkf:{uid}:all",
                ),
            )
            kb.add(
                types.InlineKeyboardButton("🖼 QR Code", callback_data=f"u:qr:{uid}"),
                types.InlineKeyboardButton("🔙 Detail User", callback_data=f"u:v:{uid}"),
                types.InlineKeyboardButton("🏠 Menu", callback_data="m:home"),
            )
            if data.startswith("u:lnkf:") and len(cfg_txt) <= 3900:
                return edit_or_send(bot, chat_id, mid, cfg_txt, kb)
            return send_long_message(bot, chat_id, cfg_txt, reply_markup=kb)

        if data.startswith("u:qr:"):
            uid = int(data.split(":")[2])
            with GetDB() as db:
                dbuser = crud.get_user_by_id(db, uid)
                if not dbuser:
                    return edit_or_send(bot, chat_id, mid, "❌ User tidak ditemukan.", BotKeyboard.back_home())
                user = UserResponse.model_validate(dbuser)
                uname = user.username
                sub_url = full_subscription_url(user.subscription_url)
                links = [lnk for lnk in (user.links or []) if lnk and not lnk.lstrip().startswith("===")]

            qr_target = sub_url if sub_url and sub_url != "-" else (links[0] if links else uname)
            buf = make_qr_png(qr_target)
            kb = types.InlineKeyboardMarkup(row_width=2)
            qr_buttons = []
            for idx, lnk in enumerate(links[:10]):
                info = parse_proxy_link_info(lnk)
                qr_buttons.append(
                    types.InlineKeyboardButton(
                        f"{info['icon']} QR {info['short_label']}",
                        callback_data=f"u:qrc:{uid}:{idx}",
                    )
                )
            if qr_buttons:
                kb.add(*qr_buttons)
            kb.add(
                types.InlineKeyboardButton("🔙 Detail User", callback_data=f"u:v:{uid}"),
                types.InlineKeyboardButton("🏠 Menu", callback_data="m:home"),
            )
            short_target = qr_target if len(qr_target) <= 850 else (qr_target[:847] + "...")
            return bot.send_photo(
                chat_id,
                buf,
                caption=f"🖼 <b>QR Code Subscription:</b> <code>{escape(uname)}</code>\n<code>{escape(short_target)}</code>",
                parse_mode="HTML",
                reply_markup=kb,
            )

        if data.startswith("u:qrc:"):
            parts = data.split(":")
            uid, idx = int(parts[2]), int(parts[3])
            with GetDB() as db:
                dbuser = crud.get_user_by_id(db, uid)
                if not dbuser:
                    return edit_or_send(bot, chat_id, mid, "❌ User tidak ditemukan.", BotKeyboard.back_home())
                user = UserResponse.model_validate(dbuser)
                uname = user.username
                links = [lnk for lnk in (user.links or []) if lnk and not lnk.lstrip().startswith("===")]
            if not (0 <= idx < len(links)):
                return bot.send_message(chat_id, "❌ Config tidak ditemukan.")
            target = links[idx]
            info = parse_proxy_link_info(target)
            buf = make_qr_png(target)
            short_target = target if len(target) <= 850 else (target[:847] + "...")
            return bot.send_photo(
                chat_id,
                buf,
                caption=f"{info['icon']} <b>QR {escape(info['label'])}:</b> <code>{escape(uname)}</code>\n<code>{escape(short_target)}</code>",
                parse_mode="HTML",
                reply_markup=types.InlineKeyboardMarkup().add(
                    types.InlineKeyboardButton("🔙 Detail User", callback_data=f"u:v:{uid}"),
                    types.InlineKeyboardButton("🏠 Menu", callback_data="m:home"),
                ),
            )

        if data.startswith("u:ed:"):
            uid = int(data.split(":")[2])
            txt, kb = render_user_edit_menu(uid)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data.startswith("u:ef:"):
            _, _, field, uid_s = data.split(":", 3)
            uid = int(uid_s)
            if field == "reset":
                kb = types.InlineKeyboardMarkup(row_width=3)
                for strat, lbl in [("no_reset", "Tidak ada"), ("day", "Harian"), ("week", "Mingguan"), ("month", "Bulanan"), ("year", "Tahunan")]:
                    kb.add(types.InlineKeyboardButton(lbl, callback_data=f"u:setrst:{uid}:{strat}"))
                kb.add(types.InlineKeyboardButton("🔙 Kembali", callback_data=f"u:ed:{uid}"))
                return edit_or_send(bot, chat_id, mid, "♻️ Pilih strategi reset kuota berkala:", kb)
            if field == "group":
                with GetDB() as db:
                    groups = [
                        {"id": g.id, "name": g.name}
                        for g in db.query(UserGroup).order_by(UserGroup.id.asc()).all()
                    ]
                kb = types.InlineKeyboardMarkup(row_width=2)
                kb.add(types.InlineKeyboardButton("Tanpa Grup", callback_data=f"u:setgrp:{uid}:0"))
                for g in groups:
                    kb.add(types.InlineKeyboardButton(f"📁 {g['name']}", callback_data=f"u:setgrp:{uid}:{g['id']}"))
                kb.add(types.InlineKeyboardButton("🔙 Kembali", callback_data=f"u:ed:{uid}"))
                return edit_or_send(bot, chat_id, mid, "📁 Pilih grup baru untuk user:", kb)
            if field == "owner":
                with GetDB() as db:
                    admins = [
                        {"id": a.id, "username": a.username}
                        for a in crud.get_admins(db)
                    ]
                kb = types.InlineKeyboardMarkup(row_width=2)
                for a in admins:
                    kb.add(types.InlineKeyboardButton(a["username"], callback_data=f"u:setown:{uid}:{a['id']}"))
                kb.add(types.InlineKeyboardButton("🔙 Kembali", callback_data=f"u:ed:{uid}"))
                return edit_or_send(bot, chat_id, mid, "👨‍💼 Pilih admin pemilik baru:", kb)
            if field == "proto":
                with GetDB() as db:
                    dbuser = crud.get_user_by_id(db, uid)
                    if not dbuser:
                        return edit_or_send(bot, chat_id, mid, "❌ User tidak ditemukan.", BotKeyboard.back_home())
                    cur_protos = [
                        p.type.value if hasattr(p.type, "value") else str(p.type)
                        for p in dbuser.proxies
                        if (p.type.value if hasattr(p.type, "value") else str(p.type)) != "ssh"
                    ]
                set_cache(chat_id, f"edit_proto:{uid}", cur_protos)
                kb = types.InlineKeyboardMarkup(row_width=2)
                for p in xray.config.inbounds_by_protocol.keys():
                    pn = p.value if hasattr(p, "value") else str(p)
                    if pn == "ssh":
                        continue
                    kb.add(types.InlineKeyboardButton(f"{'✅' if pn in cur_protos else '⬜'} {pn.upper()}", callback_data=f"u:ptgl:{uid}:{pn}"))
                kb.row(
                    types.InlineKeyboardButton("💾 Simpan Protokol", callback_data=f"u:psave:{uid}"),
                    types.InlineKeyboardButton("🔙 Kembali", callback_data=f"u:ed:{uid}"),
                )
                return edit_or_send(bot, chat_id, mid, "🌐 Toggle protokol Xray user:", kb)

            prompts = {
                "quota": "🔋 Ketik kuota baru dalam <b>GB</b> (ketik <code>0</code> untuk Unlimited):",
                "expire": "📅 Ketik masa aktif baru dalam <b>Hari</b> dari sekarang (ketik <code>0</code> untuk Selamanya):",
                "maxip": "📱 Ketik batas <b>Maks IP</b> baru (angka, atau <code>0</code> untuk Unlimited Xray):",
                "sshpass": "🔐 Ketik <b>Password SSH</b> baru:",
                "trojanpass": "🛡 Ketik <b>Password Trojan</b> baru (ketik <code>auto</code> untuk acak otomatis):",
                "note": "📝 Ketik <b>Catatan</b> baru (ketik <code>-</code> untuk hapus catatan):",
            }
            set_state(chat_id, "edit_user_field", {"uid": uid, "field": field, "mid": mid})
            return edit_or_send(bot, chat_id, mid, prompts[field], BotKeyboard.cancel_flow(f"u:ed:{uid}"))

        if data.startswith("u:ptgl:"):
            _, _, uid_s, pn = data.split(":", 3)
            uid = int(uid_s)
            cur_protos = list(get_cache(chat_id, f"edit_proto:{uid}", []))
            if pn in cur_protos:
                cur_protos.remove(pn)
            else:
                cur_protos.append(pn)
            set_cache(chat_id, f"edit_proto:{uid}", cur_protos)
            kb = types.InlineKeyboardMarkup(row_width=2)
            for p in xray.config.inbounds_by_protocol.keys():
                pname = p.value if hasattr(p, "value") else str(p)
                if pname == "ssh":
                    continue
                kb.add(types.InlineKeyboardButton(f"{'✅' if pname in cur_protos else '⬜'} {pname.upper()}", callback_data=f"u:ptgl:{uid}:{pname}"))
            kb.row(
                types.InlineKeyboardButton("💾 Simpan Protokol", callback_data=f"u:psave:{uid}"),
                types.InlineKeyboardButton("🔙 Kembali", callback_data=f"u:ed:{uid}"),
            )
            return edit_or_send(bot, chat_id, mid, "🌐 Toggle protokol Xray user:", kb)

        if data.startswith("u:psave:"):
            uid = int(data.split(":")[2])
            cur_protos = list(get_cache(chat_id, f"edit_proto:{uid}", []))
            if not cur_protos:
                return bot.send_message(chat_id, "❌ Minimal 1 protokol harus dipilih.")
            with GetDB() as db:
                dbuser = crud.get_user_by_id(db, uid)
                if dbuser:
                    old_proxies = {
                        (p.type.value if hasattr(p.type, "value") else str(p.type)): p.settings
                        for p in dbuser.proxies
                    }
                    new_proxies = {p: old_proxies.get(p, {}) for p in cur_protos}
                    new_inbounds = {
                        p: [i["tag"] for i in xray.config.inbounds_by_protocol.get(p, [])]
                        for p in cur_protos
                    }
                    dbuser = crud.update_user(db, dbuser, UserModify(proxies=new_proxies, inbounds=new_inbounds))
                    if dbuser.status == UserStatus.active:
                        xray_update_user(dbuser)
            txt, kb = render_user_detail(chat_id, uid)
            return edit_or_send(bot, chat_id, mid, f"✅ Protokol diperbarui.\n\n{txt}", kb)

        if data.startswith("u:setrst:"):
            _, _, uid_s, strat = data.split(":", 3)
            uid = int(uid_s)
            with GetDB() as db:
                dbuser = crud.get_user_by_id(db, uid)
                if dbuser:
                    crud.update_user(db, dbuser, UserModify(data_limit_reset_strategy=UserDataLimitResetStrategy(strat)))
            txt, kb = render_user_detail(chat_id, uid)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data.startswith("u:setgrp:"):
            _, _, uid_s, gid_s = data.split(":", 3)
            uid, gid = int(uid_s), int(gid_s)
            with GetDB() as db:
                dbuser = crud.get_user_by_id(db, uid)
                if dbuser:
                    crud.update_user(db, dbuser, UserModify(group_id=gid))
            txt, kb = render_user_detail(chat_id, uid)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data.startswith("u:setown:"):
            _, _, uid_s, aid_s = data.split(":", 3)
            uid, aid = int(uid_s), int(aid_s)
            with GetDB() as db:
                dbuser = crud.get_user_by_id(db, uid)
                adm = crud.get_admin_by_id(db, aid)
                if dbuser and adm:
                    crud.set_owner(db, dbuser, adm)
            txt, kb = render_user_detail(chat_id, uid)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        # ---- BULK ACTIONS ----
        if data == "u:bulk":
            kb = types.InlineKeyboardMarkup(row_width=2)
            kb.add(
                types.InlineKeyboardButton("🗑 Hapus Expired", callback_data="u:b:delexp"),
                types.InlineKeyboardButton("🗑 Hapus Limited", callback_data="u:b:dellim"),
            )
            kb.add(
                types.InlineKeyboardButton("🔋 +/- Kuota Semua", callback_data="u:b:adddata"),
                types.InlineKeyboardButton("📅 +/- Hari Semua", callback_data="u:b:adddays"),
            )
            kb.add(
                types.InlineKeyboardButton("🧹 Reset Semua Kuota", callback_data="u:rstallc"),
            )
            kb.add(types.InlineKeyboardButton("🏠 Menu Utama", callback_data="m:home"))
            return edit_or_send(bot, chat_id, mid, "✏️ <b>Aksi Massal User</b>\n\nPilih operasi massal:", kb)

        if data == "u:b:delexp":
            return edit_or_send(bot, chat_id, mid, "⚠️ Hapus semua user <b>Expired</b>?", BotKeyboard.confirm_action("u:b:delexp_ok", "u:bulk"))

        if data == "u:b:delexp_ok":
            from types import SimpleNamespace
            with GetDB() as db:
                users = crud.get_users(db, status=[UserStatus.expired])
                targets = [(u, SimpleNamespace(id=u.id, username=u.username)) for u in users]
                cnt = len(targets)
                for u, target in targets:
                    crud.remove_user(db, u)
                    xray_remove_user(target)
            return edit_or_send(bot, chat_id, mid, f"✅ <code>{cnt}</code> user Expired dihapus.", BotKeyboard.back_home())

        if data == "u:b:dellim":
            return edit_or_send(bot, chat_id, mid, "⚠️ Hapus semua user <b>Limited</b>?", BotKeyboard.confirm_action("u:b:dellim_ok", "u:bulk"))

        if data == "u:b:dellim_ok":
            from types import SimpleNamespace
            with GetDB() as db:
                users = crud.get_users(db, status=[UserStatus.limited])
                targets = [(u, SimpleNamespace(id=u.id, username=u.username)) for u in users]
                cnt = len(targets)
                for u, target in targets:
                    crud.remove_user(db, u)
                    xray_remove_user(target)
            return edit_or_send(bot, chat_id, mid, f"✅ <code>{cnt}</code> user Limited dihapus.", BotKeyboard.back_home())

        if data == "u:b:adddata":
            set_state(chat_id, "bulk_add_data", {"mid": mid})
            return edit_or_send(bot, chat_id, mid, "🔋 Ketik perubahan kuota dalam <b>GB</b> (contoh <code>10</code> atau <code>-5</code>):", BotKeyboard.cancel_flow("u:bulk"))

        if data == "u:b:adddays":
            set_state(chat_id, "bulk_add_days", {"mid": mid})
            return edit_or_send(bot, chat_id, mid, "📅 Ketik perubahan masa aktif dalam <b>Hari</b> (contoh <code>30</code> atau <code>-7</code>):", BotKeyboard.cancel_flow("u:bulk"))

        if data == "u:rstallc":
            return edit_or_send(
                bot,
                chat_id,
                mid,
                "⚠️ <b>PERINGATAN!</b> Reset pemakaian trafik <b>SEMUA USER</b> ke 0?",
                BotKeyboard.confirm_action("u:rstall", "m:vps", "🧹 Ya, Reset Semua"),
            )

        if data == "u:rstall":
            with GetDB() as db:
                crud.reset_all_users_data_usage(db)
            return edit_or_send(bot, chat_id, mid, "✅ Pemakaian semua user telah direset ke 0.", BotKeyboard.back_home())

        # ---- GROUPS ----
        if data == "g:list":
            clear_state(chat_id)
            txt, kb = render_groups_list()
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "g:new":
            set_state(chat_id, "group_create", {"mid": mid})
            return edit_or_send(
                bot,
                chat_id,
                mid,
                "➕ <b>Buat Grup Baru</b>\n\nKetik nama grup (opsional: <code>Nama | KuotaGB | Hari | MaksIP</code>, contoh: <code>VIP | 100 | 30 | 2</code>):",
                BotKeyboard.cancel_flow("g:list"),
            )

        if data.startswith("g:v:"):
            gid = int(data.split(":")[2])
            with GetDB() as db:
                g = db.query(UserGroup).filter(UserGroup.id == gid).first()
                if not g:
                    return edit_or_send(bot, chat_id, mid, "❌ Grup tidak ditemukan.", BotKeyboard.back_home())
                members = db.query(crud.User).filter(crud.User.group_id == gid).all()
            txt = (
                f"📁 <b>Grup: {escape(g.name)}</b>\n"
                f"• Anggota: <code>{len(members)}</code> user\n"
                f"• Default Kuota: <code>{readable_size(g.default_data_limit) if g.default_data_limit else 'Unlimited'}</code>\n"
                f"• Default Masa Aktif: <code>{f'{g.default_expire_days} hari' if g.default_expire_days else 'Unlimited'}</code>\n"
                f"• Default Maks IP: <code>{g.default_max_ip or 'Unlimited'}</code>"
            )
            kb = types.InlineKeyboardMarkup(row_width=2)
            kb.add(
                types.InlineKeyboardButton("🗑 Hapus Grup", callback_data=f"g:delc:{gid}"),
                types.InlineKeyboardButton("🔙 Daftar Grup", callback_data="g:list"),
            )
            kb.add(types.InlineKeyboardButton("🏠 Menu Utama", callback_data="m:home"))
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data.startswith("g:delc:"):
            gid = int(data.split(":")[2])
            return edit_or_send(bot, chat_id, mid, "⚠️ Hapus grup ini? (User di dalamnya tidak akan terhapus)", BotKeyboard.confirm_action(f"g:del:{gid}", "g:list"))

        if data.startswith("g:del:"):
            gid = int(data.split(":")[2])
            with GetDB() as db:
                g = db.query(UserGroup).filter(UserGroup.id == gid).first()
                if g:
                    db.query(crud.User).filter(crud.User.group_id == gid).update({"group_id": None})
                    db.delete(g)
                    db.commit()
            txt, kb = render_groups_list()
            return edit_or_send(bot, chat_id, mid, txt, kb)

        # ---- SSH SERVER & PAYLOADS ----
        if data == "s:home":
            clear_state(chat_id)
            txt, kb = render_ssh_server()
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "s:kick":
            sdata = fetch_ssh_server_status() or {}
            by_user = (sdata.get("sessions") or {}).get("by_user") or []
            set_cache(chat_id, "ssh_online_users", [u.get("username") for u in by_user if u.get("username")])
            kb = types.InlineKeyboardMarkup(row_width=2)
            for idx, item in enumerate(by_user[:10]):
                uname = item.get("username", "")
                if uname:
                    kb.add(types.InlineKeyboardButton(f"👢 {uname} ({item.get('count', 0)})", callback_data=f"s:k:{idx}"))
            kb.add(types.InlineKeyboardButton("🔙 SSH Server", callback_data="s:home"))
            set_state(chat_id, "ssh_kick_user", {"mid": mid})
            return edit_or_send(bot, chat_id, mid, "👢 Pilih user di bawah atau ketik <b>username</b> yang ingin di-kick:", kb)

        if data.startswith("s:k:"):
            idx = int(data.split(":")[2])
            users = get_cache(chat_id, "ssh_online_users", [])
            if 0 <= idx < len(users):
                kick_ssh_user_result(users[idx])
            clear_state(chat_id)
            txt, kb = render_ssh_server()
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "s:unblock":
            sdata = fetch_ssh_server_status() or {}
            cooldowns = [u.get("username") for u in (sdata.get("cooldown") or {}).get("users") or [] if u.get("username")]
            blocked = [b.get("ip") for b in (sdata.get("auth") or {}).get("blocked_ips") or [] if b.get("ip")]
            set_cache(chat_id, "ssh_cd_users", cooldowns)
            set_cache(chat_id, "ssh_blk_ips", blocked)
            kb = types.InlineKeyboardMarkup(row_width=2)
            for idx, u in enumerate(cooldowns[:8]):
                kb.add(types.InlineKeyboardButton(f"🔓 Cooldown: {u}", callback_data=f"s:ubu:{idx}"))
            for idx, ip in enumerate(blocked[:8]):
                kb.add(types.InlineKeyboardButton(f"🔓 IP: {ip}", callback_data=f"s:ubi:{idx}"))
            kb.add(types.InlineKeyboardButton("🔙 SSH Server", callback_data="s:home"))
            return edit_or_send(bot, chat_id, mid, "🔓 Pilih user cooldown atau IP terblokir untuk dibuka:", kb)

        if data.startswith("s:ubu:"):
            idx = int(data.split(":")[2])
            arr = get_cache(chat_id, "ssh_cd_users", [])
            if 0 <= idx < len(arr):
                unblock_ssh_ip(username=arr[idx])
            txt, kb = render_ssh_server()
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data.startswith("s:ubi:"):
            idx = int(data.split(":")[2])
            arr = get_cache(chat_id, "ssh_blk_ips", [])
            if 0 <= idx < len(arr):
                unblock_ssh_ip(ip=arr[idx])
            txt, kb = render_ssh_server()
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "s:banner":
            set_state(chat_id, "ssh_set_banner", {"mid": mid})
            return edit_or_send(bot, chat_id, mid, "📢 Ketik teks <b>SSH Banner</b> baru (maks 4096 karakter):", BotKeyboard.cancel_flow("s:home"))

        if data == "s:pl":
            clear_state(chat_id)
            txt, kb = render_ssh_payloads(chat_id)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data.startswith("s:plv:"):
            pid = int(data.split(":")[2])
            with GetDB() as db:
                row = db.query(SSHPayloadPreset).filter(SSHPayloadPreset.id == pid).first()
                if not row:
                    return edit_or_send(bot, chat_id, mid, "❌ Preset tidak ditemukan.", BotKeyboard.back_home())
                txt = (
                    f"🧩 <b>Preset: {escape(row.name)}</b>\n"
                    f"• Mode: <code>{escape(row.mode or 'WS TLS')}</code>\n"
                    f"• Bug Host: <code>{escape(row.bug_host or '-')}</code> | Proxy: <code>{escape(row.proxy or '-')}</code>\n"
                    f"• Port: <code>{row.port or '-'}</code> | SNI: <code>{escape(row.sni or '-')}</code>\n"
                    f"• Status: <code>{'Nonaktif' if row.is_disabled else 'Aktif'}</code>\n\n"
                    f"<pre>{escape(row.payload)}</pre>"
                )
            kb = types.InlineKeyboardMarkup(row_width=2)
            kb.add(
                types.InlineKeyboardButton("🔁 Toggle Aktif/Mati", callback_data=f"s:pltgl:{pid}"),
                types.InlineKeyboardButton("🗑 Hapus", callback_data=f"s:pldel:{pid}"),
            )
            kb.add(types.InlineKeyboardButton("🔙 Daftar Preset", callback_data="s:pl"))
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data.startswith("s:pltgl:"):
            pid = int(data.split(":")[2])
            with GetDB() as db:
                row = db.query(SSHPayloadPreset).filter(SSHPayloadPreset.id == pid).first()
                if row:
                    row.is_disabled = not bool(row.is_disabled)
                    db.commit()
            txt, kb = render_ssh_payloads(chat_id)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data.startswith("s:pldel:"):
            pid = int(data.split(":")[2])
            with GetDB() as db:
                row = db.query(SSHPayloadPreset).filter(SSHPayloadPreset.id == pid).first()
                if row:
                    db.delete(row)
                    db.commit()
            txt, kb = render_ssh_payloads(chat_id)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "s:plnew":
            set_state(chat_id, "ssh_payload_create", {"mid": mid})
            return edit_or_send(
                bot,
                chat_id,
                mid,
                "➕ <b>Tambah SSH Payload Preset</b>\n\nKirim format:\n<code>Nama | Mode | BugHost | Proxy | Payload</code>\n"
                "(Contoh: <code>XL WS | WS TLS | bug.com | | GET / HTTP/1.1[crlf]Host: [host][crlf]...</code>)",
                BotKeyboard.cancel_flow("s:pl"),
            )

        # ---- XRAY SERVER ----
        if data == "x:home":
            clear_state(chat_id)
            txt, kb = render_xray_server(chat_id)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "x:rstc":
            return edit_or_send(bot, chat_id, mid, "⚠️ Restart Xray Core & semua node terhubung?", BotKeyboard.confirm_action("x:rst", "x:home", "♻️ Ya, Restart"))

        if data == "x:rst":
            startup_cfg = xray.config.include_db_users()
            xray.core.restart(startup_cfg)
            for nid, node in list(xray.nodes.items()):
                if node.connected:
                    xray.operations.restart_node(nid, startup_cfg)
            txt, kb = render_xray_server(chat_id)
            return edit_or_send(bot, chat_id, mid, f"✅ Xray Core direstart.\n\n{txt}", kb)

        if data == "x:unblock":
            with GetDB() as db:
                st = get_xray_server(db=db, admin=None)
            cd_users = [u.username for u in st.online_users if u.cooldown_remaining_seconds > 0]
            set_cache(chat_id, "xray_cd_users", cd_users)
            if not cd_users:
                return edit_or_send(bot, chat_id, mid, "✅ Tidak ada user Xray yang sedang cooldown.", BotKeyboard.back_home([[types.InlineKeyboardButton("🔙 Xray Server", callback_data="x:home")]]))
            kb = types.InlineKeyboardMarkup(row_width=2)
            for idx, uname in enumerate(cd_users[:10]):
                kb.add(types.InlineKeyboardButton(f"🔓 {uname}", callback_data=f"x:ub:{idx}"))
            kb.add(types.InlineKeyboardButton("🔙 Xray Server", callback_data="x:home"))
            return edit_or_send(bot, chat_id, mid, "🔓 Pilih user Xray untuk dibuka cooldown-nya:", kb)

        if data.startswith("x:ub:"):
            idx = int(data.split(":")[2])
            arr = get_cache(chat_id, "xray_cd_users", [])
            if 0 <= idx < len(arr):
                with GetDB() as db:
                    dbuser = crud.get_user(db, arr[idx])
                    if dbuser:
                        email = f"{dbuser.id}.{dbuser.username}"
                        with xray_online_lock:
                            xray_blocked_until.pop(dbuser.id, None)
                            xray_active_ips.pop(email, None)
                        if xray.core.started and dbuser.status == UserStatus.active:
                            xray_add_user(dbuser)
            txt, kb = render_xray_server(chat_id)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "x:cfg":
            cfg_path = Path(XRAY_JSON)
            if cfg_path.is_file():
                with cfg_path.open("rb") as f:
                    return bot.send_document(chat_id, f, caption="📄 <code>xray_config.json</code>", parse_mode="HTML")
            return bot.send_message(chat_id, "❌ File xray_config.json tidak ditemukan.")

        if data == "x:backups":
            txt, kb = render_xray_backups(chat_id)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data.startswith("x:rb:"):
            idx = int(data.split(":")[2])
            names = get_cache(chat_id, "xray_backups", [])
            if 0 <= idx < len(names):
                try:
                    cfg = read_core_config_backup(names[idx])
                    _apply_config(cfg)
                    txt, kb = render_xray_server(chat_id)
                    return edit_or_send(bot, chat_id, mid, f"✅ Config di-rollback ke <code>{escape(names[idx])}</code>.\n\n{txt}", kb)
                except Exception as err:
                    return edit_or_send(bot, chat_id, mid, f"❌ Gagal rollback: <code>{escape(str(err))}</code>", BotKeyboard.back_home())

        if data.startswith("x:logs:"):
            src = data.split(":")[2]
            logs_obj = get_recent_core_logs(admin=None)
            src_obj = getattr(logs_obj, src, None)
            if src_obj and src_obj.error:
                msg = f"❌ Log {src}: <code>{escape(src_obj.error)}</code>"
            else:
                lines = (src_obj.lines if src_obj else [])[-35:]
                body = "\n".join(lines) if lines else "(kosong)"
                msg = f"📜 <b>Log {escape(src.upper())} (terbaru):</b>\n<pre>{escape(body[-3400:])}</pre>"
            return send_long_message(
                bot,
                chat_id,
                msg,
                reply_markup=BotKeyboard.back_home([[types.InlineKeyboardButton("🔙 Xray Server", callback_data="x:home")]]),
            )

        # ---- DOMAIN & SSL ----
        if data == "d:home":
            clear_state(chat_id)
            txt, kb = render_domain_ssl(chat_id)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "d:autorenew":
            with GetDB() as db:
                from app.utils.domain_certificates import load_state
                cur = bool(load_state().get("auto_renew", True))
                set_auto_renew(not cur)
            txt, kb = render_domain_ssl(chat_id)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "d:renewall":
            edit_or_send(bot, chat_id, mid, "⏳ Memperbarui sertifikat SSL semua domain...")
            try:
                with GetDB() as db:
                    renew_certificates(db, None)
                txt, kb = render_domain_ssl(chat_id)
                return edit_or_send(bot, chat_id, mid, f"✅ Renew SSL selesai.\n\n{txt}", kb)
            except Exception as err:
                return edit_or_send(bot, chat_id, mid, f"❌ Renew SSL gagal: <code>{escape(str(err))}</code>", BotKeyboard.back_home([[types.InlineKeyboardButton("🔙 Domain & SSL", callback_data="d:home")]]))

        if data.startswith("d:rn:"):
            idx = int(data.split(":")[2])
            doms = get_cache(chat_id, "ssl_domains", [])
            if 0 <= idx < len(doms):
                dom = normalize_domain(doms[idx])
                edit_or_send(bot, chat_id, mid, f"⏳ Renew SSL untuk <code>{escape(dom or doms[idx])}</code>...")
                try:
                    with GetDB() as db:
                        renew_certificates(db, dom)
                    txt, kb = render_domain_ssl(chat_id)
                    return edit_or_send(bot, chat_id, mid, f"✅ SSL <code>{escape(dom)}</code> diperbarui.\n\n{txt}", kb)
                except Exception as err:
                    return edit_or_send(bot, chat_id, mid, f"❌ Gagal renew: <code>{escape(str(err))}</code>", BotKeyboard.back_home([[types.InlineKeyboardButton("🔙 Domain & SSL", callback_data="d:home")]]))

        if data.startswith("d:set:"):
            kind = data.split(":")[2]
            set_state(chat_id, "domain_set", {"kind": kind, "mid": mid})
            lbl = "Panel Domain" if kind == "panel" else "SSH Domain"
            return edit_or_send(bot, chat_id, mid, f"🌐 Ketik <b>{lbl}</b> baru (contoh: <code>panel.domainkamu.com</code>):", BotKeyboard.cancel_flow("d:home"))

        # ---- HOSTS ----
        if data == "h:home":
            clear_state(chat_id)
            txt, kb = render_hosts_home(chat_id)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data.startswith("h:in:"):
            tidx = int(data.split(":")[2])
            tags = get_cache(chat_id, "host_tags", [])
            if not (0 <= tidx < len(tags)):
                return edit_or_send(bot, chat_id, mid, "❌ Inbound tidak valid.", BotKeyboard.back_home())
            tag = tags[tidx]
            with GetDB() as db:
                hosts = crud.get_hosts(db, tag)
            lines = [f"🔗 <b>Hosts untuk <code>{escape(tag)}</code></b>"]
            kb = types.InlineKeyboardMarkup(row_width=2)
            for hidx, h in enumerate(hosts):
                st = "🔴" if h.is_disabled else "🟢"
                lines.append(f"{hidx + 1}. {st} <b>{escape(h.remark)}</b> — <code>{escape(h.address)}:{h.port or '-'}</code>")
                kb.row(
                    types.InlineKeyboardButton(f"{st} Toggle #{hidx+1}", callback_data=f"h:tgl:{tidx}:{hidx}"),
                    types.InlineKeyboardButton(f"🗑 Hapus #{hidx+1}", callback_data=f"h:del:{tidx}:{hidx}"),
                )
            kb.row(
                types.InlineKeyboardButton("➕ Tambah Host", callback_data=f"h:add:{tidx}"),
                types.InlineKeyboardButton("🔙 Daftar Inbound", callback_data="h:home"),
            )
            return edit_or_send(bot, chat_id, mid, "\n".join(lines), kb)

        if data.startswith("h:tgl:") or data.startswith("h:del:"):
            parts = data.split(":")
            act, tidx, hidx = parts[1], int(parts[2]), int(parts[3])
            tags = get_cache(chat_id, "host_tags", [])
            if 0 <= tidx < len(tags):
                tag = tags[tidx]
                with GetDB() as db:
                    hosts = crud.get_hosts(db, tag)
                    models = [ProxyHostModel.model_validate(h) for h in hosts]
                    if 0 <= hidx < len(models):
                        if act == "tgl":
                            models[hidx].is_disabled = not bool(models[hidx].is_disabled)
                        else:
                            models.pop(hidx)
                        crud.update_hosts(db, tag, models)
                        xray.hosts.update()
            call.data = f"h:in:{tidx}"
            return _dispatch_callback(call, chat_id, mid, call.data)

        if data.startswith("h:add:"):
            tidx = int(data.split(":")[2])
            set_state(chat_id, "host_add", {"tidx": tidx, "mid": mid})
            return edit_or_send(
                bot,
                chat_id,
                mid,
                "➕ <b>Tambah Host Baru</b>\n\nKirim format:\n<code>Remark | Address | Port | SNI | HostHeader | Path</code>\n"
                "(Contoh: <code>SG CF | sg.domain.com | 443 | sg.domain.com | sg.domain.com | /vless</code>)",
                BotKeyboard.cancel_flow(f"h:in:{tidx}"),
            )

        # ---- NODES & CF WORKERS ----
        if data == "n:home":
            clear_state(chat_id)
            txt, kb = render_nodes_cf_home()
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "n:nodes":
            with GetDB() as db:
                nodes = [
                    {
                        "id": n.id,
                        "name": n.name,
                        "address": n.address,
                        "port": n.port,
                        "status": getattr(n.status, "value", str(n.status)),
                    }
                    for n in crud.get_nodes(db)
                ]
            lines = ["🌐 <b>Daftar Xray Nodes</b>"]
            kb = types.InlineKeyboardMarkup(row_width=2)
            for n in nodes:
                lines.append(f"• <b>{escape(n['name'])}</b> (<code>{escape(n['address'])}:{n['port']}</code>) [{escape(n['status'])}]")
                kb.row(
                    types.InlineKeyboardButton(f"🔄 Reconnect {n['name']}", callback_data=f"n:rc:{n['id']}"),
                    types.InlineKeyboardButton(f"🗑 Hapus {n['name']}", callback_data=f"n:del:{n['id']}"),
                )
            if not nodes:
                lines.append("<i>Belum ada node tambahan.</i>")
            kb.row(
                types.InlineKeyboardButton("➕ Tambah Node", callback_data="n:add"),
                types.InlineKeyboardButton("📜 Cert Node", callback_data="n:cert"),
            )
            kb.row(
                types.InlineKeyboardButton("🧹 Reset Usage Nodes", callback_data="n:rst"),
                types.InlineKeyboardButton("🔙 Kembali", callback_data="n:home"),
            )
            return edit_or_send(bot, chat_id, mid, "\n".join(lines), kb)

        if data == "n:cert":
            with GetDB() as db:
                tls = crud.get_tls_certificate(db)
            return send_long_message(bot, chat_id, f"📜 <b>Node TLS Certificate:</b>\n<pre>{escape(tls.certificate)}</pre>")

        if data == "n:add":
            set_state(chat_id, "node_add", {"mid": mid})
            return edit_or_send(
                bot,
                chat_id,
                mid,
                "➕ <b>Tambah Node Baru</b>\n\nKirim format:\n<code>Nama | Address | Port | API_Port</code>\n"
                "(Contoh: <code>Node SG | 1.2.3.4 | 62050 | 62051</code>)",
                BotKeyboard.cancel_flow("n:nodes"),
            )

        if data.startswith("n:rc:"):
            nid = int(data.split(":")[2])
            xray.operations.connect_node(nid)
            return edit_or_send(bot, chat_id, mid, "🔄 Permintaan reconnect node dikirim.", BotKeyboard.back_home([[types.InlineKeyboardButton("🔙 Daftar Nodes", callback_data="n:nodes")]]))

        if data.startswith("n:del:"):
            nid = int(data.split(":")[2])
            with GetDB() as db:
                dbnode = crud.get_node_by_id(db, nid)
                if dbnode:
                    xray.operations.remove_node(nid)
                    crud.remove_node(db, dbnode)
            call.data = "n:nodes"
            return _dispatch_callback(call, chat_id, mid, call.data)

        if data == "n:rst":
            with GetDB() as db:
                crud.reset_nodes_usage(db)
            return edit_or_send(bot, chat_id, mid, "✅ Usage semua node direset.", BotKeyboard.back_home([[types.InlineKeyboardButton("🔙 Daftar Nodes", callback_data="n:nodes")]]))

        if data == "cf:list":
            with GetDB() as db:
                rows = db.query(CFWorkerAccount).order_by(CFWorkerAccount.id.asc()).all()
                accs = [
                    {
                        "id": r.id,
                        "label": r.label,
                        "account_id": r.account_id,
                        "account_name": r.account_name or "",
                        "token_mask": r.token_mask or "",
                        "api_token_enc": r.api_token_enc,
                        "daily_limit": r.daily_limit,
                        "is_active": bool(r.is_active),
                    }
                    for r in rows
                ]
            lines = ["☁️ <b>Cloudflare Workers Usage (Hari Ini UTC)</b>"]
            kb = types.InlineKeyboardMarkup(row_width=2)
            since_utc = datetime.now(timezone.utc).strftime("%Y-%m-%dT00:00:00Z")
            for a in accs:
                if not a["is_active"]:
                    lines.append(f"• <b>{escape(a['label'])}</b> — Nonaktif")
                else:
                    u = _fetch_single_account_usage(a, since_utc)
                    if u.get("status") == "error":
                        lines.append(f"• <b>{escape(a['label'])}</b> — ❌ {escape(str(u.get('error')))}")
                    else:
                        lines.append(
                            f"• <b>{escape(a['label'])}</b>: <code>{u.get('requests_today', 0)}</code> / <code>{a['daily_limit']}</code> ({u.get('percent', 0)}%)"
                        )
                kb.add(types.InlineKeyboardButton(f"🗑 Hapus {a['label']}", callback_data=f"cf:del:{a['id']}"))
            if not accs:
                lines.append("<i>Belum ada akun Cloudflare tersimpan.</i>")
            kb.row(
                types.InlineKeyboardButton("➕ Tambah Akun CF", callback_data="cf:add"),
                types.InlineKeyboardButton("🔙 Kembali", callback_data="n:home"),
            )
            return edit_or_send(bot, chat_id, mid, "\n".join(lines), kb)

        if data == "cf:add":
            set_state(chat_id, "cf_add", {"mid": mid})
            return edit_or_send(
                bot,
                chat_id,
                mid,
                "➕ <b>Tambah Akun Cloudflare</b>\n\nKirim format:\n<code>Label | API_Token | DailyLimit</code>\n"
                "(Contoh: <code>CF Utama | token_api_cloudflare | 100000</code>)",
                BotKeyboard.cancel_flow("cf:list"),
            )

        if data.startswith("cf:del:"):
            cid = int(data.split(":")[2])
            with GetDB() as db:
                row = db.query(CFWorkerAccount).filter(CFWorkerAccount.id == cid).first()
                if row:
                    db.delete(row)
                    db.commit()
            _invalidate_cache()
            call.data = "cf:list"
            return _dispatch_callback(call, chat_id, mid, call.data)

        # ---- BACKUP & RESTORE ----
        if data == "b:home":
            clear_state(chat_id)
            txt, kb = render_backups(chat_id)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "b:create":
            info = create_backup()
            p = local_backup_path(info["name"])
            with p.open("rb") as f:
                bot.send_document(chat_id, f, caption=f"📦 Backup baru: <code>{escape(info['name'])}</code>", parse_mode="HTML")
            txt, kb = render_backups(chat_id)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "b:sendlatest":
            backups = list_local_backups()
            if not backups:
                return bot.send_message(chat_id, "❌ Belum ada file backup lokal.")
            p = local_backup_path(backups[0]["name"])
            with p.open("rb") as f:
                return bot.send_document(chat_id, f, caption=f"📦 <code>{escape(p.name)}</code>", parse_mode="HTML")

        if data.startswith("b:dl:"):
            idx = int(data.split(":")[2])
            names = get_cache(chat_id, "backups", [])
            if 0 <= idx < len(names):
                p = local_backup_path(names[idx])
                with p.open("rb") as f:
                    return bot.send_document(chat_id, f, caption=f"📦 <code>{escape(p.name)}</code>", parse_mode="HTML")

        if data.startswith("b:rsc:"):
            idx = int(data.split(":")[2])
            names = get_cache(chat_id, "backups", [])
            if 0 <= idx < len(names):
                return edit_or_send(bot, chat_id, mid, f"⚠️ Restore panel dari <code>{escape(names[idx])}</code>?", BotKeyboard.confirm_action(f"b:rs:{idx}", "b:home", "♻️ Ya, Restore"))

        if data.startswith("b:rs:"):
            idx = int(data.split(":")[2])
            names = get_cache(chat_id, "backups", [])
            if 0 <= idx < len(names):
                p = local_backup_path(names[idx])
                res = _restore_archive(p)
                return edit_or_send(
                    bot,
                    chat_id,
                    mid,
                    f"✅ Restore dari <code>{escape(names[idx])}</code> berhasil!\nNginx sync: <code>{'OK' if res.get('nginx_synced') else 'Skipped'}</code>",
                    BotKeyboard.back_home(),
                )

        if data.startswith("b:rmc:"):
            idx = int(data.split(":")[2])
            names = get_cache(chat_id, "backups", [])
            if 0 <= idx < len(names):
                return edit_or_send(bot, chat_id, mid, f"⚠️ Hapus file backup <code>{escape(names[idx])}</code>?", BotKeyboard.confirm_action(f"b:rm:{idx}", "b:home", "🗑 Ya, Hapus"))

        if data.startswith("b:rm:"):
            idx = int(data.split(":")[2])
            names = get_cache(chat_id, "backups", [])
            if 0 <= idx < len(names):
                delete_local_backup(names[idx])
            txt, kb = render_backups(chat_id)
            return edit_or_send(bot, chat_id, mid, txt, kb)

        # ---- ADMINS & TELEGRAM ----
        if data == "a:home":
            clear_state(chat_id)
            txt, kb = render_admins_telegram()
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "a:new":
            set_state(chat_id, "admin_create", {"mid": mid})
            return edit_or_send(
                bot,
                chat_id,
                mid,
                "➕ <b>Tambah Admin Baru</b>\n\nKirim format:\n<code>username | password | sudo(ya/tidak)</code>\n"
                "(Mendukung password singkat, contoh: <code>reseller1 | 123 | tidak</code>)",
                BotKeyboard.cancel_flow("a:home"),
            )

        if data.startswith("a:v:"):
            aid = int(data.split(":")[2])
            with GetDB() as db:
                adm = crud.get_admin_by_id(db, aid)
                if not adm:
                    return edit_or_send(bot, chat_id, mid, "❌ Admin tidak ditemukan.", BotKeyboard.back_home())
                txt = (
                    f"👨‍💼 <b>Admin: <code>{escape(adm.username)}</code></b>\n"
                    f"• Role: <code>{'Sudo Admin' if adm.is_sudo else 'Admin'}</code>\n"
                    f"• Telegram ID: <code>{adm.telegram_id or '-'}</code>\n"
                    f"• Usage User: <code>{readable_size(adm.users_usage)}</code>"
                )
                is_sudo = bool(adm.is_sudo)
            kb = types.InlineKeyboardMarkup(row_width=2)
            kb.add(
                types.InlineKeyboardButton("🔐 Ganti Password", callback_data=f"a:pwd:{aid}"),
                types.InlineKeyboardButton("🔁 Reset Usage", callback_data=f"a:rst:{aid}"),
            )
            kb.add(
                types.InlineKeyboardButton("⏸ Nonaktifkan Semua User", callback_data=f"a:disu:{aid}"),
                types.InlineKeyboardButton("✅ Aktifkan Semua User", callback_data=f"a:actu:{aid}"),
            )
            if not is_sudo:
                kb.add(types.InlineKeyboardButton("🗑 Hapus Admin", callback_data=f"a:delc:{aid}"))
            kb.add(types.InlineKeyboardButton("🔙 Admin & Bot", callback_data="a:home"))
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data.startswith("a:pwd:"):
            aid = int(data.split(":")[2])
            set_state(chat_id, "admin_set_pass", {"aid": aid, "mid": mid})
            return edit_or_send(bot, chat_id, mid, "🔐 Ketik password baru untuk admin ini (mendukung password singkat):", BotKeyboard.cancel_flow(f"a:v:{aid}"))

        if data.startswith("a:rst:"):
            aid = int(data.split(":")[2])
            with GetDB() as db:
                adm = crud.get_admin_by_id(db, aid)
                if adm:
                    crud.reset_admin_usage(db, adm)
            call.data = f"a:v:{aid}"
            return _dispatch_callback(call, chat_id, mid, call.data)

        if data.startswith("a:disu:") or data.startswith("a:actu:"):
            act, aid_s = data.split(":")[1], data.split(":")[2]
            aid = int(aid_s)
            with GetDB() as db:
                adm = crud.get_admin_by_id(db, aid)
                if adm:
                    if act == "disu":
                        crud.disable_all_active_users(db, adm)
                    else:
                        crud.activate_all_disabled_users(db, adm)
                    startup_cfg = xray.config.include_db_users()
                    xray.core.restart(startup_cfg)
            return edit_or_send(bot, chat_id, mid, "✅ Status user milik admin tersebut telah diperbarui.", BotKeyboard.back_home([[types.InlineKeyboardButton("🔙 Detail Admin", callback_data=f"a:v:{aid}")]]))

        if data.startswith("a:delc:"):
            aid = int(data.split(":")[2])
            return edit_or_send(bot, chat_id, mid, "⚠️ Hapus admin ini?", BotKeyboard.confirm_action(f"a:del:{aid}", f"a:v:{aid}"))

        if data.startswith("a:del:"):
            aid = int(data.split(":")[2])
            with GetDB() as db:
                adm = crud.get_admin_by_id(db, aid)
                if adm and not adm.is_sudo:
                    crud.remove_admin(db, adm)
            txt, kb = render_admins_telegram()
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "t:home":
            txt, kb = render_telegram_toggles()
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data.startswith("t:tgl:"):
            key = data.split(":")[2]
            toggle_telegram_preference(key)
            txt, kb = render_telegram_toggles()
            return edit_or_send(bot, chat_id, mid, txt, kb)

        # ---- LEGACY REPORT CALLBACKS (from report.py notifications) ----
        if ":" in data:
            prefix, target = data.split(":", 1)
            with GetDB() as db:
                dbuser = crud.get_user(db, target)
                uid = dbuser.id if dbuser else None
            if uid is not None:
                if prefix == "user":
                    return _dispatch_callback(call, chat_id, mid, f"u:v:{uid}")
                if prefix in ("suspend", "activate"):
                    return _dispatch_callback(call, chat_id, mid, f"u:tgl:{uid}")
                if prefix == "delete":
                    return _dispatch_callback(call, chat_id, mid, f"u:delc:{uid}")
                if prefix == "links":
                    return _dispatch_callback(call, chat_id, mid, f"u:lnk:{uid}")
                if prefix == "reset_usage":
                    return _dispatch_callback(call, chat_id, mid, f"u:rstc:{uid}")
                if prefix == "revoke_sub":
                    return _dispatch_callback(call, chat_id, mid, f"u:rvkc:{uid}")

    # -----------------------------------------------------------------------
    # Text Input State Machine Handler
    # -----------------------------------------------------------------------
    @bot.message_handler(is_admin=True, content_types=["text"], func=lambda m: True)
    def handle_text_input(message: types.Message):
        chat_id = message.chat.id
        text = (message.text or "").strip()
        st = get_state(chat_id)
        if not st:
            return
        try:
            return _dispatch_text_input(message, chat_id, text, st)
        except Exception as err:
            logger.exception("Telegram bot text input error (%s): %s", st.get("step"), err)
            try:
                bot.reply_to(
                    message,
                    f"❌ <b>Terjadi kesalahan:</b> <code>{escape(str(err))}</code>",
                    parse_mode="HTML",
                    reply_markup=BotKeyboard.back_home(),
                )
            except Exception:
                pass

    def _dispatch_text_input(message: types.Message, chat_id: int, text: str, st: dict):

        step = st["step"]
        sdata = st["data"]
        mid = sdata.get("mid")

        if step == "user_search":
            clear_state(chat_id)
            txt, kb = render_user_list(chat_id, "search", 1, search_query=text)
            return bot.send_message(chat_id, txt, parse_mode="HTML", reply_markup=kb)

        if step == "create_user_wizard":
            wstep = sdata.get("step")
            if wstep == "username":
                if len(text) < 3 or len(text) > 32:
                    return bot.reply_to(message, "❌ Username harus 3–32 karakter.")
                with GetDB() as db:
                    if crud.get_user(db, text):
                        return bot.reply_to(message, "❌ Username sudah dipakai, ketik username lain:")
                sdata["username"] = text
                if sdata["mode"] == "ssh":
                    sdata["step"] = "ssh_pass"
                else:
                    avail = [
                        (p.value if hasattr(p, "value") else str(p))
                        for p in xray.config.inbounds_by_protocol.keys()
                        if (p.value if hasattr(p, "value") else str(p)) != "ssh"
                    ]
                    sdata["protocols"] = ["vless"] if "vless" in avail else (avail[:1] if avail else [])
                    sdata["step"] = "protocols"
                set_state(chat_id, "create_user_wizard", sdata)
                return _wizard_prompt_step(chat_id, None, sdata)

            if wstep == "trojan_pass":
                sdata["trojan_pass"] = text
                sdata["step"] = "max_ip"
                set_state(chat_id, "create_user_wizard", sdata)
                return _wizard_prompt_step(chat_id, None, sdata)

            if wstep == "ssh_pass":
                if not text:
                    return bot.reply_to(message, "❌ Password SSH tidak boleh kosong.")
                sdata["ssh_pass"] = text
                sdata["step"] = "max_ip"
                set_state(chat_id, "create_user_wizard", sdata)
                return _wizard_prompt_step(chat_id, None, sdata)

            if wstep == "max_ip":
                try:
                    n = int(text)
                    if n < 0:
                        raise ValueError
                except ValueError:
                    return bot.reply_to(message, "❌ Masukkan angka bulat >= 0.")
                sdata["max_ip"] = n
                sdata["step"] = "quota"
                set_state(chat_id, "create_user_wizard", sdata)
                return _wizard_prompt_step(chat_id, None, sdata)

            if wstep == "quota":
                try:
                    b = parse_gb_bytes(text)
                except ValueError:
                    return bot.reply_to(message, "❌ Masukkan angka GB yang valid (misal `50` atau `0`).")
                sdata["data_limit"] = b
                sdata["step"] = "expire"
                set_state(chat_id, "create_user_wizard", sdata)
                return _wizard_prompt_step(chat_id, None, sdata)

            if wstep == "expire":
                try:
                    exp = parse_days_expire(text)
                except ValueError:
                    return bot.reply_to(message, "❌ Masukkan jumlah hari yang valid (misal `30` atau `0`).")
                sdata["expire"] = exp
                sdata["step"] = "group"
                set_state(chat_id, "create_user_wizard", sdata)
                return _wizard_prompt_step(chat_id, None, sdata)

        if step == "edit_user_field":
            uid = int(sdata["uid"])
            field = sdata["field"]
            clear_state(chat_id)
            try:
                with GetDB() as db:
                    dbuser = crud.get_user_by_id(db, uid)
                    if not dbuser:
                        return bot.reply_to(message, "❌ User tidak ditemukan.")
                    mod = None
                    if field == "quota":
                        mod = UserModify(data_limit=parse_gb_bytes(text))
                    elif field == "expire":
                        mod = UserModify(expire=parse_days_expire(text))
                    elif field == "maxip":
                        n = int(text)
                        cur_proxies = {
                            (p.type.value if hasattr(p.type, "value") else str(p.type)): dict(p.settings or {})
                            for p in dbuser.proxies
                        }
                        if "ssh" in cur_proxies and len(cur_proxies) == 1:
                            cur_proxies["ssh"]["max_ip"] = max(1, n)
                            mod = UserModify(proxies=cur_proxies)
                        else:
                            mod = UserModify(xray_max_ip=max(0, n))
                    elif field == "sshpass":
                        cur_proxies = {
                            (p.type.value if hasattr(p.type, "value") else str(p.type)): dict(p.settings or {})
                            for p in dbuser.proxies
                        }
                        if "ssh" in cur_proxies:
                            cur_proxies["ssh"]["password"] = text
                            mod = UserModify(proxies=cur_proxies)
                    elif field == "trojanpass":
                        cur_proxies = {
                            (p.type.value if hasattr(p.type, "value") else str(p.type)): dict(p.settings or {})
                            for p in dbuser.proxies
                        }
                        if "trojan" in cur_proxies:
                            if text.lower() == "auto":
                                cur_proxies["trojan"].pop("password", None)
                            else:
                                cur_proxies["trojan"]["password"] = text
                            mod = UserModify(proxies=cur_proxies)
                    elif field == "note":
                        mod = UserModify(note="" if text == "-" else text)

                    if mod is not None:
                        dbuser = crud.update_user(db, dbuser, mod)
                        if dbuser.status == UserStatus.active:
                            xray_update_user(dbuser)
                txt, kb = render_user_detail(chat_id, uid)
                return bot.send_message(chat_id, f"✅ Data user diperbarui.\n\n{txt}", parse_mode="HTML", reply_markup=kb)
            except Exception as err:
                return bot.reply_to(message, f"❌ Gagal update: <code>{escape(str(err))}</code>", parse_mode="HTML")

        if step in ("bulk_add_data", "bulk_add_days"):
            clear_state(chat_id)
            try:
                val = float(text) if step == "bulk_add_data" else int(text)
                if val == 0:
                    raise ValueError("Tidak boleh 0")
            except ValueError:
                return bot.reply_to(message, "❌ Nilai angka tidak valid.")
            cnt = 0
            with GetDB() as db:
                for u in crud.get_users(db):
                    if step == "bulk_add_data" and u.data_limit and u.status not in (UserStatus.limited, UserStatus.expired):
                        nl = max(1, int(u.data_limit + val * 1024 * 1024 * 1024))
                        crud.update_user(db, u, UserModify(data_limit=nl))
                        cnt += 1
                    elif step == "bulk_add_days" and u.expire and u.status not in (UserStatus.limited, UserStatus.expired):
                        ne = int(u.expire + int(val) * 86400)
                        crud.update_user(db, u, UserModify(expire=ne))
                        cnt += 1
            return bot.send_message(chat_id, f"✅ Berhasil memperbarui <code>{cnt}</code> user.", parse_mode="HTML", reply_markup=BotKeyboard.back_home())

        if step == "group_create":
            clear_state(chat_id)
            parts = [p.strip() for p in text.split("|")]
            name = parts[0] if parts else ""
            if not name:
                return bot.reply_to(message, "❌ Nama grup wajib diisi.")
            dl = parse_gb_bytes(parts[1]) if len(parts) > 1 and parts[1] else None
            days = int(parts[2]) if len(parts) > 2 and parts[2] else None
            mip = int(parts[3]) if len(parts) > 3 and parts[3] else None
            try:
                with GetDB() as db:
                    g = UserGroup(
                        name=name,
                        default_data_limit=dl if (dl and dl > 0) else None,
                        default_expire_days=days if (days and days > 0) else None,
                        default_max_ip=mip if (mip and mip > 0) else None,
                    )
                    db.add(g)
                    db.commit()
                txt, kb = render_groups_list()
                return bot.send_message(chat_id, txt, parse_mode="HTML", reply_markup=kb)
            except IntegrityError:
                return bot.reply_to(message, "❌ Nama grup sudah ada.")

        if step == "ssh_kick_user":
            clear_state(chat_id)
            res = kick_ssh_user_result(text)
            if res is None:
                return bot.reply_to(message, "❌ SSH service tidak merespons.")
            txt, kb = render_ssh_server()
            return bot.send_message(chat_id, f"👢 User <code>{escape(text)}</code> di-kick.\n\n{txt}", parse_mode="HTML", reply_markup=kb)

        if step == "ssh_set_banner":
            clear_state(chat_id)
            res = update_ssh_banner(text)
            if res is None:
                return bot.reply_to(message, "❌ Gagal memperbarui banner SSH.")
            txt, kb = render_ssh_server()
            return bot.send_message(chat_id, f"✅ Banner SSH diperbarui.\n\n{txt}", parse_mode="HTML", reply_markup=kb)

        if step == "ssh_payload_create":
            clear_state(chat_id)
            parts = [p.strip() for p in text.split("|", 4)]
            if len(parts) < 5 or not parts[0] or not parts[4]:
                return bot.reply_to(message, "❌ Format salah. Gunakan: `Nama | Mode | BugHost | Proxy | Payload`")
            with GetDB() as db:
                row = SSHPayloadPreset(
                    name=parts[0],
                    mode=parts[1] or "WS TLS",
                    bug_host=parts[2] or None,
                    proxy=parts[3] or None,
                    payload=parts[4],
                    is_disabled=False,
                )
                db.add(row)
                db.commit()
            txt, kb = render_ssh_payloads(chat_id)
            return bot.send_message(chat_id, txt, parse_mode="HTML", reply_markup=kb)

        if step == "domain_set":
            clear_state(chat_id)
            kind = sdata["kind"]
            dom = normalize_domain(text)
            if not dom:
                return bot.reply_to(message, "❌ Format domain tidak valid.")
            try:
                with GetDB() as db:
                    cur = manager_status(db, xray).get("desired") or {}
                    payload = {
                        "panel_domain": dom if kind == "panel" else cur.get("panel_domain", ""),
                        "ssh_domain": dom if kind == "ssh" else cur.get("ssh_domain", ""),
                        "inbound_domains": cur.get("inbound_domains") or {},
                    }
                    apply_domains(db, xray, payload)
                txt, kb = render_domain_ssl(chat_id)
                return bot.send_message(chat_id, f"✅ Domain diterapkan.\n\n{txt}", parse_mode="HTML", reply_markup=kb)
            except DomainManagerError as err:
                return bot.reply_to(message, f"❌ Gagal menerapkan domain: <code>{escape(str(err))}</code>", parse_mode="HTML")

        if step == "host_add":
            clear_state(chat_id)
            tidx = int(sdata["tidx"])
            tags = get_cache(chat_id, "host_tags", [])
            parts = [p.strip() for p in text.split("|")]
            if len(parts) < 2 or not (0 <= tidx < len(tags)):
                return bot.reply_to(message, "❌ Format salah. Minimal: `Remark | Address`")
            tag = tags[tidx]
            try:
                host = ProxyHostModel(
                    remark=parts[0],
                    address=parts[1],
                    port=int(parts[2]) if len(parts) > 2 and parts[2] else None,
                    sni=(parts[3] if len(parts) > 3 and parts[3] else None),
                    host=(parts[4] if len(parts) > 4 and parts[4] else None),
                    path=(parts[5] if len(parts) > 5 and parts[5] else None),
                )
                with GetDB() as db:
                    crud.add_host(db, tag, host)
                xray.hosts.update()
                return bot.send_message(chat_id, f"✅ Host ditambahkan ke <code>{escape(tag)}</code>.", parse_mode="HTML", reply_markup=BotKeyboard.back_home([[types.InlineKeyboardButton("🔙 Host Settings", callback_data=f"h:in:{tidx}")]]))
            except Exception as err:
                return bot.reply_to(message, f"❌ Gagal tambah host: <code>{escape(str(err))}</code>", parse_mode="HTML")

        if step == "node_add":
            clear_state(chat_id)
            parts = [p.strip() for p in text.split("|")]
            if len(parts) < 2:
                return bot.reply_to(message, "❌ Format: `Nama | Address | Port | API_Port`")
            try:
                new_node = NodeCreate(
                    name=parts[0],
                    address=parts[1],
                    port=int(parts[2]) if len(parts) > 2 and parts[2] else 62050,
                    api_port=int(parts[3]) if len(parts) > 3 and parts[3] else 62051,
                )
                with GetDB() as db:
                    dbnode = crud.create_node(db, new_node)
                    add_host_if_needed(new_node, db)
                    xray.operations.connect_node(dbnode.id)
                return bot.send_message(chat_id, f"✅ Node <b>{escape(new_node.name)}</b> ditambahkan.", parse_mode="HTML", reply_markup=BotKeyboard.back_home([[types.InlineKeyboardButton("🔙 Daftar Nodes", callback_data="n:nodes")]]))
            except Exception as err:
                return bot.reply_to(message, f"❌ Gagal tambah node: <code>{escape(str(err))}</code>", parse_mode="HTML")

        if step == "cf_add":
            clear_state(chat_id)
            parts = [p.strip() for p in text.split("|")]
            if len(parts) < 2:
                return bot.reply_to(message, "❌ Format: `Label | API_Token | DailyLimit`")
            try:
                label, token = parts[0], parts[1]
                limit = int(parts[2]) if len(parts) > 2 and parts[2] else 100000
                account_id, account_name = _verify_and_detect_account(token)
                with GetDB() as db:
                    row = CFWorkerAccount(
                        label=label,
                        account_id=account_id,
                        account_name=account_name,
                        api_token_enc=_encrypt_token(token),
                        token_mask=_mask_token(token),
                        daily_limit=limit,
                        is_active=True,
                    )
                    db.add(row)
                    db.commit()
                _invalidate_cache()
                return bot.send_message(chat_id, f"✅ Akun CF <b>{escape(label)}</b> ditambahkan.", parse_mode="HTML", reply_markup=BotKeyboard.back_home([[types.InlineKeyboardButton("🔙 CF Workers", callback_data="cf:list")]]))
            except Exception as err:
                return bot.reply_to(message, f"❌ Gagal tambah akun CF: <code>{escape(str(err))}</code>", parse_mode="HTML")

        if step == "admin_create":
            clear_state(chat_id)
            parts = [p.strip() for p in text.split("|")]
            if len(parts) < 2 or not parts[0] or not parts[1]:
                return bot.reply_to(message, "❌ Format: `username | password | sudo(ya/tidak)`")
            uname, pwd = parts[0], parts[1]
            is_sudo = (parts[2].lower() in ("ya", "yes", "true", "1", "sudo")) if len(parts) > 2 else False
            try:
                with GetDB() as db:
                    crud.create_admin(db, AdminCreate(username=uname, password=pwd, is_sudo=is_sudo))
                txt, kb = render_admins_telegram()
                return bot.send_message(chat_id, f"✅ Admin <code>{escape(uname)}</code> dibuat.\n\n{txt}", parse_mode="HTML", reply_markup=kb)
            except IntegrityError:
                return bot.reply_to(message, "❌ Username admin sudah ada.")
            except Exception as err:
                return bot.reply_to(message, f"❌ Gagal buat admin: <code>{escape(str(err))}</code>", parse_mode="HTML")

        if step == "admin_set_pass":
            clear_state(chat_id)
            aid = int(sdata["aid"])
            if not text:
                return bot.reply_to(message, "❌ Password tidak boleh kosong.")
            with GetDB() as db:
                adm = crud.get_admin_by_id(db, aid)
                if adm:
                    crud.update_admin(db, adm, AdminModify(is_sudo=adm.is_sudo, password=text))
            txt, kb = render_admins_telegram()
            return bot.send_message(chat_id, f"✅ Password admin diperbarui.\n\n{txt}", parse_mode="HTML", reply_markup=kb)
