from __future__ import annotations

import random
import re
import string
import tempfile
from datetime import datetime
from html import escape
from pathlib import Path

from telebot import types
from telebot.util import extract_arguments

from app import logger, xray
from app.db import GetDB, crud
from app.db.models import Admin as DBAdmin, UserGroup, UserStatus
from app.models.user import UserCreate, UserDataLimitResetStrategy, UserModify, UserResponse
from app.routers.backup import _restore_archive
from app.telegram.handlers.bot_helpers import (
    clear_state,
    delete_message_safe,
    edit_or_send,
    get_cache,
    get_state,
    make_qr_png,
    extend_expire_ts,
    parse_days_expire,
    parse_extend_days,
    parse_gb_bytes,
    parse_proxy_link_info,
    render_backups,
    render_main_menu,
    render_user_configs_text,
    render_user_detail,
    render_user_edit_menu,
    render_user_list,
    send_long_message,
    send_menu_photo,
    set_cache,
    set_state,
)
from app.telegram.utils.keyboard import BotKeyboard
from app.telegram.utils.shared import full_subscription_url
from app.utils.panel_backup import create_backup, delete_local_backup, list_local_backups, local_backup_path
from app.xray.operations import add_user as xray_add_user, remove_user as xray_remove_user, update_user as xray_update_user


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
        delete_message_safe(bot, message.chat.id, message.message_id)
        edit_or_send(
            bot,
            message.chat.id,
            None,
            f"🆔 <b>Telegram User ID Anda:</b> <code>{uid}</code>\n"
            f"💬 <b>Chat ID:</b> <code>{message.chat.id}</code>\n\n"
            "Masukkan ID di atas pada menu <b>Web Panel → Sistem → Telegram → Admin Telegram IDs</b>.",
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
        delete_message_safe(bot, message.chat.id, message.message_id)
        text, kb = render_main_menu()
        edit_or_send(bot, message.chat.id, None, text, kb)

    @bot.message_handler(commands=["backup"], is_admin=True)
    def cmd_backup(message: types.Message):
        clear_state(message.chat.id)
        delete_message_safe(bot, message.chat.id, message.message_id)
        text, kb = render_backups(message.chat.id)
        edit_or_send(bot, message.chat.id, None, text, kb)

    @bot.message_handler(commands=["user"], is_admin=True)
    def cmd_user(message: types.Message):
        clear_state(message.chat.id)
        delete_message_safe(bot, message.chat.id, message.message_id)
        args = extract_arguments(message.text or "").strip()
        if not args:
            text, kb = render_user_list(message.chat.id, "all", 1)
            return edit_or_send(bot, message.chat.id, None, text, kb)
        with GetDB() as db:
            for uname in args.split():
                dbuser = crud.get_user(db, uname)
                if not dbuser:
                    edit_or_send(
                        bot,
                        message.chat.id,
                        None,
                        f"❌ User <code>{escape(uname)}</code> tidak ditemukan.",
                        BotKeyboard.back_home(),
                    )
                    continue
                txt, kb = render_user_detail(message.chat.id, dbuser.id)
                edit_or_send(bot, message.chat.id, None, txt, kb)

    # -----------------------------------------------------------------------
    # Upload .zip Backup Restore Handler
    # -----------------------------------------------------------------------
    @bot.message_handler(content_types=["document"], is_admin=True)
    def handle_document(message: types.Message):
        doc = message.document
        if not doc or not (doc.file_name or "").lower().endswith(".zip"):
            return
        chat_id = message.chat.id
        wait_id = edit_or_send(bot, chat_id, None, "⏳ Mengunduh dan merestore file backup...")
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
                wait_id,
                f"✅ <b>Backup berhasil di-restore!</b>\n"
                f"• File: <code>{escape(doc.file_name or 'backup.zip')}</code>\n"
                f"• Nginx sync: <code>{'OK' if res.get('nginx_synced') else 'Skipped'}</code>",
                reply_markup=BotKeyboard.back_home(),
            )
        except Exception as err:
            edit_or_send(
                bot,
                chat_id,
                wait_id,
                f"❌ <b>Restore gagal:</b> <code>{escape(str(err))}</code>",
                reply_markup=BotKeyboard.back_home(),
            )

    # -----------------------------------------------------------------------
    # Callback Helpers for Create User Wizard
    # -----------------------------------------------------------------------
    def _wizard_prompt_step(chat_id: int, message_id: int, data: dict, notice: str = ""):
        mode = data.get("mode", "xray")
        step = data.get("step", "")
        prefix = f"{notice}\n\n" if notice else ""

        def show(text, kb):
            return edit_or_send(bot, chat_id, message_id, prefix + text, kb)

        if step == "username":
            kb = types.InlineKeyboardMarkup(row_width=2)
            kb.add(types.InlineKeyboardButton("🎲 Username Acak", callback_data="u:w:randuser"))
            kb.add(types.InlineKeyboardButton("❌ Batal", callback_data="m:home"))
            return show(f"➕ <b>Buat User ({mode.upper()})</b>\n\nKetik <b>Username</b> (3–32 karakter, huruf/angka/`_`), atau klik tombol Acak:",
                kb,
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
            return show(f"➕ <b>Buat User Xray:</b> <code>{escape(data['username'])}</code>\n\nPilih satu atau lebih protokol:",
                kb,
            )

        if step == "trojan_pass":
            kb = types.InlineKeyboardMarkup(row_width=2)
            kb.add(
                types.InlineKeyboardButton("⏭ Otomatis (Acak)", callback_data="u:w:tpass_auto"),
                types.InlineKeyboardButton("❌ Batal", callback_data="m:home"),
            )
            return show("🛡 <b>Password Trojan</b>\n\nKetik password Trojan manual yang diinginkan, atau klik <b>Otomatis</b>:",
                kb,
            )

        if step == "ssh_pass":
            kb = types.InlineKeyboardMarkup(row_width=2)
            kb.add(
                types.InlineKeyboardButton("🎲 Password Acak", callback_data="u:w:spass_rand"),
                types.InlineKeyboardButton("❌ Batal", callback_data="m:home"),
            )
            return show(f"🔐 <b>Password SSH</b> untuk <code>{escape(data['username'])}</code>\n\nKetik password SSH manual atau klik <b>Password Acak</b>:",
                kb,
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
            return show("📱 <b>Maks IP (Multi-Login)</b>\n\nPilih di bawah atau ketik angka batas IP:",
                kb,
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
            return show("🔋 <b>Batas Kuota (GB)</b>\n\nPilih kuota atau ketik angka GB (misal <code>25</code>, atau <code>0</code> untuk Unlimited):",
                kb,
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
            return show("📅 <b>Masa Aktif (Hari)</b>\n\nPilih masa aktif atau ketik jumlah hari (<code>0</code> = Selamanya):",
                kb,
            )

        if step == "group":
            with GetDB() as db:
                groups = db.query(UserGroup).order_by(UserGroup.id.asc()).all()
            if not groups:
                data["step"] = "owner"
                return _wizard_prompt_step(chat_id, message_id, data, notice=notice)
            kb = types.InlineKeyboardMarkup(row_width=2)
            kb.add(types.InlineKeyboardButton("⏭ Tanpa Grup", callback_data="u:w:grp:0"))
            for g in groups:
                kb.add(types.InlineKeyboardButton(f"📁 {g.name}", callback_data=f"u:w:grp:{g.id}"))
            kb.add(types.InlineKeyboardButton("❌ Batal", callback_data="m:home"))
            return show("📁 <b>Pilih Grup (Opsional)</b>:",
                kb,
            )

        if step == "owner":
            with GetDB() as db:
                admins = [
                    {"id": a.id, "username": a.username}
                    for a in crud.get_admins(db)
                ]
            if len(admins) <= 1:
                if admins:
                    data["owner_id"] = admins[0]["id"]
                return _wizard_finish_create(chat_id, message_id, data)
            kb = types.InlineKeyboardMarkup(row_width=2)
            for a in admins:
                kb.add(types.InlineKeyboardButton(
                    "👨‍💼 " + a["username"],
                    callback_data="u:w:own:" + str(a["id"]),
                ))
            kb.add(types.InlineKeyboardButton("❌ Batal", callback_data="m:home"))
            return show("👨‍💼 <b>Pilih Admin Pemilik</b>:", kb)

    def _advance_wizard(chat_id: int, message_id, data: dict, notice: str = ""):
        """Show the next wizard step on the same message and remember
        which message now holds the wizard (it changes only if Telegram
        refused the edit and a fresh message had to be sent)."""
        new_id = _wizard_prompt_step(chat_id, message_id, data, notice=notice)
        st = get_state(chat_id)
        if st and st.get("step") == "create_user_wizard":
            data["mid"] = new_id
            set_state(chat_id, "create_user_wizard", data)
        return new_id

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
                admin_obj = None
                if data.get("owner_id"):
                    admin_obj = crud.get_admin_by_id(db, int(data["owner_id"]))
                if admin_obj is None:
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
            send_long_message(bot, chat_id, cfg_txt, replace_previous=False)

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
                edit_or_send(
                    bot,
                    chat_id,
                    mid,
                    f"❌ <b>Terjadi kesalahan:</b> <code>{escape(str(err))}</code>",
                    BotKeyboard.back_home(),
                )
            except Exception:
                pass

    def _dispatch_callback(call: types.CallbackQuery, chat_id: int, mid: int, data: str):

        # Navigation & Main
        if data in ("m:home", "cancel"):
            clear_state(chat_id)
            txt, kb = render_main_menu()
            return edit_or_send(bot, chat_id, mid, txt, kb)

        # ---- USERS ----
        if data.startswith("u:list:"):
            clear_state(chat_id)
            _, _, flt, page_s = data.split(":", 3)
            txt, kb = render_user_list(chat_id, flt, int(page_s))
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if data == "u:search":
            set_state(chat_id, "user_search", {"mid": mid})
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
            return _advance_wizard(chat_id, mid, wdata)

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
                return _advance_wizard(chat_id, mid, wdata)
            if sub.startswith("ptgl:"):
                pname = sub.split(":", 1)[1]
                protos = list(wdata.get("protocols") or [])
                if pname in protos:
                    protos.remove(pname)
                else:
                    protos.append(pname)
                wdata["protocols"] = protos
                set_state(chat_id, "create_user_wizard", wdata)
                return _advance_wizard(chat_id, mid, wdata)
            if sub == "pnext":
                protos = wdata.get("protocols") or []
                if not protos:
                    return _advance_wizard(chat_id, mid, wdata, notice="❌ Pilih minimal 1 protokol Xray.")
                wdata["step"] = "trojan_pass" if "trojan" in protos else "max_ip"
                set_state(chat_id, "create_user_wizard", wdata)
                return _advance_wizard(chat_id, mid, wdata)
            if sub == "tpass_auto":
                wdata["trojan_pass"] = ""
                wdata["step"] = "max_ip"
                set_state(chat_id, "create_user_wizard", wdata)
                return _advance_wizard(chat_id, mid, wdata)
            if sub == "spass_rand":
                wdata["ssh_pass"] = _rand_str(10)
                wdata["step"] = "max_ip"
                set_state(chat_id, "create_user_wizard", wdata)
                return _advance_wizard(chat_id, mid, wdata)
            if sub.startswith("mip:"):
                wdata["max_ip"] = int(sub.split(":")[1])
                wdata["step"] = "quota"
                set_state(chat_id, "create_user_wizard", wdata)
                return _advance_wizard(chat_id, mid, wdata)
            if sub.startswith("qt:"):
                gb = int(sub.split(":")[1])
                wdata["data_limit"] = gb * 1024 * 1024 * 1024 if gb > 0 else 0
                wdata["step"] = "expire"
                set_state(chat_id, "create_user_wizard", wdata)
                return _advance_wizard(chat_id, mid, wdata)
            if sub.startswith("exp:"):
                days = int(sub.split(":")[1])
                wdata["expire"] = int(datetime.now().timestamp() + days * 86400) if days > 0 else 0
                wdata["step"] = "group"
                set_state(chat_id, "create_user_wizard", wdata)
                return _advance_wizard(chat_id, mid, wdata)
            if sub.startswith("grp:"):
                gid = int(sub.split(":")[1])
                wdata["group_id"] = gid if gid > 0 else None
                wdata["step"] = "owner"
                set_state(chat_id, "create_user_wizard", wdata)
                return _advance_wizard(chat_id, mid, wdata)
            if sub.startswith("own:"):
                wdata["owner_id"] = int(sub.split(":")[1])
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
                if dbuser.status == UserStatus.expired:
                    return edit_or_send(
                        bot, chat_id, mid,
                        "⚠️ Akun ini <b>expired</b>. Perpanjang masa aktifnya dulu lewat Edit User, baru akun bisa aktif lagi.",
                        types.InlineKeyboardMarkup().add(
                            types.InlineKeyboardButton("📅 Edit Masa Aktif", callback_data=f"u:ef:expire:{uid}"),
                            types.InlineKeyboardButton("🔙 Detail User", callback_data=f"u:v:{uid}"),
                        ),
                    )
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
            if len(cfg_txt) <= 3900:
                return edit_or_send(bot, chat_id, mid, cfg_txt, kb)
            last_id = send_long_message(bot, chat_id, cfg_txt, reply_markup=kb)
            if mid != last_id:
                delete_message_safe(bot, chat_id, mid)
            return last_id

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
            return send_menu_photo(
                bot,
                chat_id,
                buf,
                f"🖼 <b>QR Code Subscription:</b> <code>{escape(uname)}</code>\n<code>{escape(short_target)}</code>",
                kb,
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
                return edit_or_send(bot, chat_id, mid, "❌ Config tidak ditemukan.", BotKeyboard.back_home())
            target = links[idx]
            info = parse_proxy_link_info(target)
            buf = make_qr_png(target)
            short_target = target if len(target) <= 850 else (target[:847] + "...")
            return send_menu_photo(
                bot,
                chat_id,
                buf,
                f"{info['icon']} <b>QR {escape(info['label'])}:</b> <code>{escape(uname)}</code>\n<code>{escape(short_target)}</code>",
                types.InlineKeyboardMarkup().add(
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
                "expire": "📅 Ketik jumlah hari <b>perpanjangan</b> masa aktif (sisa hari sekarang <b>ditambah</b> input ini; ketik <code>0</code> untuk Selamanya):",
                "maxip": "📱 Ketik batas <b>Maks IP</b> baru (angka, atau <code>0</code> untuk Unlimited Xray):",
                "sshpass": "🔐 Ketik <b>Password SSH</b> baru:",
                "trojanpass": "🛡 Ketik <b>Password Trojan</b> baru (ketik <code>auto</code> untuk acak otomatis):",
                "note": "📝 Ketik <b>Catatan</b> baru (ketik <code>-</code> untuk hapus catatan):",
            }
            if field not in prompts:
                txt, kb = render_user_edit_menu(uid)
                return edit_or_send(bot, chat_id, mid, "❌ Pilihan edit tidak dikenal.\n\n" + txt, kb)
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
                return edit_or_send(
                    bot,
                    chat_id,
                    mid,
                    "❌ Minimal 1 protokol harus dipilih.",
                    types.InlineKeyboardMarkup().add(
                        types.InlineKeyboardButton("🔙 Pilih Protokol", callback_data=f"u:ef:proto:{uid}"),
                        types.InlineKeyboardButton("🏠 Menu", callback_data="m:home"),
                    ),
                )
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
                txt, kb = render_backups(chat_id)
                return edit_or_send(bot, chat_id, mid, f"❌ Belum ada file backup lokal.\n\n{txt}", kb)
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
            txt, kb = render_backups(chat_id)
            return edit_or_send(bot, chat_id, mid, "❌ Backup tidak ditemukan, daftar sudah berubah.\n\n" + txt, kb)

        if data.startswith("b:rsc:"):
            idx = int(data.split(":")[2])
            names = get_cache(chat_id, "backups", [])
            if 0 <= idx < len(names):
                return edit_or_send(bot, chat_id, mid, f"⚠️ Restore panel dari <code>{escape(names[idx])}</code>?", BotKeyboard.confirm_action(f"b:rs:{idx}", "b:home", "♻️ Ya, Restore"))
            txt, kb = render_backups(chat_id)
            return edit_or_send(bot, chat_id, mid, "❌ Backup tidak ditemukan, daftar sudah berubah.\n\n" + txt, kb)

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
            txt, kb = render_backups(chat_id)
            return edit_or_send(bot, chat_id, mid, "❌ Backup tidak ditemukan, daftar sudah berubah.\n\n" + txt, kb)

        if data.startswith("b:rmc:"):
            idx = int(data.split(":")[2])
            names = get_cache(chat_id, "backups", [])
            if 0 <= idx < len(names):
                return edit_or_send(bot, chat_id, mid, f"⚠️ Hapus file backup <code>{escape(names[idx])}</code>?", BotKeyboard.confirm_action(f"b:rm:{idx}", "b:home", "🗑 Ya, Hapus"))
            txt, kb = render_backups(chat_id)
            return edit_or_send(bot, chat_id, mid, "❌ Backup tidak ditemukan, daftar sudah berubah.\n\n" + txt, kb)

        if data.startswith("b:rm:"):
            idx = int(data.split(":")[2])
            names = get_cache(chat_id, "backups", [])
            deleted = False
            if 0 <= idx < len(names):
                delete_local_backup(names[idx])
                deleted = True
            txt, kb = render_backups(chat_id)
            if not deleted:
                txt = "❌ Backup tidak ditemukan, daftar sudah berubah.\n\n" + txt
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
        # The typed answer has served its purpose; remove it so the
        # chat keeps only the bot's current screen.
        delete_message_safe(bot, chat_id, message.message_id)
        try:
            return _dispatch_text_input(message, chat_id, text, st)
        except Exception as err:
            logger.exception("Telegram bot text input error (%s): %s", st.get("step"), err)
            try:
                edit_or_send(
                    bot,
                    chat_id,
                    (st.get("data") or {}).get("mid"),
                    f"❌ <b>Terjadi kesalahan:</b> <code>{escape(str(err))}</code>",
                    BotKeyboard.back_home(),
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
            return edit_or_send(bot, chat_id, mid, txt, kb)

        if step == "create_user_wizard":
            wstep = sdata.get("step")
            if wstep == "username":
                if not re.fullmatch(r"[A-Za-z0-9_]{3,32}", text):
                    return _advance_wizard(chat_id, mid, sdata, notice="❌ Format username tidak valid: 3–32 karakter, hanya huruf, angka, dan garis bawah.")
                with GetDB() as db:
                    if crud.get_user(db, text):
                        return _advance_wizard(chat_id, mid, sdata, notice="❌ Username sudah dipakai, ketik username lain:")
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
                return _advance_wizard(chat_id, mid, sdata)

            if wstep == "trojan_pass":
                sdata["trojan_pass"] = text
                sdata["step"] = "max_ip"
                set_state(chat_id, "create_user_wizard", sdata)
                return _advance_wizard(chat_id, mid, sdata)

            if wstep == "ssh_pass":
                if not text:
                    return _advance_wizard(chat_id, mid, sdata, notice="❌ Password SSH tidak boleh kosong.")
                sdata["ssh_pass"] = text
                sdata["step"] = "max_ip"
                set_state(chat_id, "create_user_wizard", sdata)
                return _advance_wizard(chat_id, mid, sdata)

            if wstep == "max_ip":
                try:
                    n = int(text)
                    if n < 0 or (sdata.get("mode") == "ssh" and n < 1):
                        raise ValueError
                except ValueError:
                    if sdata.get("mode") == "ssh":
                        return _advance_wizard(chat_id, mid, sdata, notice="❌ Maks IP SSH minimal 1.")
                    return _advance_wizard(chat_id, mid, sdata, notice="❌ Masukkan angka bulat >= 0.")
                sdata["max_ip"] = n
                sdata["step"] = "quota"
                set_state(chat_id, "create_user_wizard", sdata)
                return _advance_wizard(chat_id, mid, sdata)

            if wstep == "quota":
                try:
                    b = parse_gb_bytes(text)
                except ValueError:
                    return _advance_wizard(chat_id, mid, sdata, notice="❌ Masukkan angka GB yang valid (misal `50` atau `0`).")
                sdata["data_limit"] = b
                sdata["step"] = "expire"
                set_state(chat_id, "create_user_wizard", sdata)
                return _advance_wizard(chat_id, mid, sdata)

            if wstep == "expire":
                try:
                    exp = parse_days_expire(text)
                except ValueError:
                    return _advance_wizard(chat_id, mid, sdata, notice="❌ Masukkan jumlah hari yang valid (misal `30` atau `0`).")
                sdata["expire"] = exp
                sdata["step"] = "group"
                set_state(chat_id, "create_user_wizard", sdata)
                return _advance_wizard(chat_id, mid, sdata)

        if step == "edit_user_field":
            uid = int(sdata["uid"])
            field = sdata["field"]
            clear_state(chat_id)
            try:
                with GetDB() as db:
                    dbuser = crud.get_user_by_id(db, uid)
                    if not dbuser:
                        return edit_or_send(bot, chat_id, mid, "❌ User tidak ditemukan.", BotKeyboard.back_home())
                    mod = None
                    notice = None
                    if field == "quota":
                        mod = UserModify(data_limit=parse_gb_bytes(text))
                    elif field == "expire":
                        # Perpanjangan: sisa hari sekarang + input hari baru,
                        # bukan menimpa masa aktif menjadi input saja.
                        days = parse_extend_days(text)
                        if dbuser.status == UserStatus.on_hold and dbuser.on_hold_expire_duration:
                            if days == 0:
                                return edit_or_send(
                                    bot, chat_id, mid,
                                    "❌ Akun on-hold tidak bisa diubah jadi Selamanya dari sini. "
                                    "Ketik jumlah hari perpanjangan (misal <code>30</code>).",
                                    BotKeyboard.back_home(),
                                )
                            old_days = -(-int(dbuser.on_hold_expire_duration) // 86400)
                            mod = UserModify(
                                on_hold_expire_duration=int(dbuser.on_hold_expire_duration) + days * 86400
                            )
                            notice = (
                                f"✅ Masa aktif diperpanjang <b>{days} hari</b>.\n"
                                f"Durasi on-hold: {old_days} hari + {days} hari = "
                                f"<b>{old_days + days} hari</b>."
                            )
                        else:
                            new_expire, remaining = extend_expire_ts(dbuser.expire, days)
                            mod = UserModify(expire=new_expire)
                            if days == 0:
                                notice = "✅ Masa aktif diubah jadi <b>Selamanya</b>."
                            elif not dbuser.expire:
                                notice = (
                                    "✅ Akun ini sudah <b>Selamanya</b>, masa aktif tetap "
                                    "Selamanya (tidak diturunkan jadi tanggal)."
                                )
                            else:
                                sisa = f"{remaining:.1f}".rstrip("0").rstrip(".")
                                total = f"{remaining + days:.1f}".rstrip("0").rstrip(".")
                                sampai = datetime.fromtimestamp(new_expire).strftime("%Y-%m-%d")
                                expired_note = (
                                    " Akun sudah expired, perpanjangan dihitung dari sekarang."
                                    if remaining == 0 else ""
                                )
                                notice = (
                                    f"✅ Masa aktif diperpanjang <b>{days} hari</b>.\n"
                                    f"Sisa sebelumnya ±{sisa} hari + {days} hari = "
                                    f"<b>±{total} hari</b>.\n"
                                    f"Berlaku sampai: <code>{sampai}</code>.{expired_note}"
                                )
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

                    if mod is None:
                        return edit_or_send(
                            bot, chat_id, mid,
                            "❌ Pilihan edit ini tidak tersedia untuk user tersebut.",
                            BotKeyboard.back_home(),
                        )
                    dbuser = crud.update_user(db, dbuser, mod)
                    if dbuser.status == UserStatus.active:
                        xray_update_user(dbuser)
                txt, kb = render_user_detail(chat_id, uid)
                return edit_or_send(bot, chat_id, mid, f"{notice or '✅ Data user diperbarui.'}\n\n{txt}", kb)
            except Exception as err:
                return edit_or_send(bot, chat_id, mid, f"❌ Gagal update: <code>{escape(str(err))}</code>", BotKeyboard.back_home())
