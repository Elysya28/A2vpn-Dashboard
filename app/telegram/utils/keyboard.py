from itertools import islice
from telebot import types


def chunk_list(items, size: int = 2):
    it = iter(items)
    while True:
        chunk = list(islice(it, size))
        if not chunk:
            break
        yield chunk


def chunk_dict(data: dict, size: int = 2):
    it = iter(data)
    for _ in range(0, len(data), size):
        yield {k: data[k] for k in islice(it, size)}


class BotKeyboard:
    @staticmethod
    def main_menu():
        kb = types.InlineKeyboardMarkup(row_width=2)
        kb.add(
            types.InlineKeyboardButton("👥 Kelola User", callback_data="u:list:all:1"),
            types.InlineKeyboardButton("➕ Buat User", callback_data="u:new"),
        )
        kb.add(
            types.InlineKeyboardButton("📁 Grup User", callback_data="g:list"),
            types.InlineKeyboardButton("✏️ Aksi Massal", callback_data="u:bulk"),
        )
        kb.add(
            types.InlineKeyboardButton("🖥 SSH Server", callback_data="s:home"),
            types.InlineKeyboardButton("⚡ Xray Server", callback_data="x:home"),
        )
        kb.add(
            types.InlineKeyboardButton("📊 Monitor VPS", callback_data="m:vps"),
            types.InlineKeyboardButton("🌐 Domain & SSL", callback_data="d:home"),
        )
        kb.add(
            types.InlineKeyboardButton("🔗 Host & Payload", callback_data="h:home"),
            types.InlineKeyboardButton("🧩 Nodes & CF", callback_data="n:home"),
        )
        kb.add(
            types.InlineKeyboardButton("💾 Backup & Restore", callback_data="b:home"),
            types.InlineKeyboardButton("👨‍💼 Admin & Bot", callback_data="a:home"),
        )
        kb.add(
            types.InlineKeyboardButton("🔄 Refresh", callback_data="m:home"),
        )
        return kb

    @staticmethod
    def back_home(extra_rows=None):
        kb = types.InlineKeyboardMarkup(row_width=2)
        if extra_rows:
            for row in extra_rows:
                kb.row(*row)
        kb.row(types.InlineKeyboardButton("🏠 Menu Utama", callback_data="m:home"))
        return kb

    @staticmethod
    def cancel_flow(back_cb: str = "m:home"):
        kb = types.InlineKeyboardMarkup(row_width=2)
        kb.add(
            types.InlineKeyboardButton("❌ Batal", callback_data=back_cb),
            types.InlineKeyboardButton("🏠 Menu Utama", callback_data="m:home"),
        )
        return kb

    @staticmethod
    def user_menu(user_info, with_back: bool = True, page: int = 1, back_cb: str = None):
        """Compatible with both report.py (username-based) and panel_bot (id-based)."""
        kb = types.InlineKeyboardMarkup(row_width=2)
        username = user_info["username"]
        uid = user_info.get("id")
        status = str(getattr(user_info.get("status"), "value", user_info.get("status") or "active"))

        if uid is not None:
            kb.add(
                types.InlineKeyboardButton(
                    "⏸ Nonaktifkan" if status == "active" else "✅ Aktifkan",
                    callback_data=f"u:tgl:{uid}",
                ),
                types.InlineKeyboardButton("🗑 Hapus", callback_data=f"u:delc:{uid}"),
            )
            kb.add(
                types.InlineKeyboardButton("📡 Config & Link", callback_data=f"u:lnk:{uid}"),
                types.InlineKeyboardButton("🖼 QR Code", callback_data=f"u:qr:{uid}"),
            )
            kb.add(
                types.InlineKeyboardButton("✏️ Edit User", callback_data=f"u:ed:{uid}"),
                types.InlineKeyboardButton("🔁 Reset Kuota", callback_data=f"u:rstc:{uid}"),
            )
            kb.add(
                types.InlineKeyboardButton("🚫 Cabut Sub", callback_data=f"u:rvkc:{uid}"),
                types.InlineKeyboardButton("🔄 Refresh", callback_data=f"u:v:{uid}"),
            )
            if with_back:
                kb.add(
                    types.InlineKeyboardButton(
                        "🔙 Daftar User",
                        callback_data=back_cb or f"u:list:all:{page}",
                    ),
                    types.InlineKeyboardButton("🏠 Menu", callback_data="m:home"),
                )
            return kb

        # Fallback for report.py notifications (username only)
        kb.add(
            types.InlineKeyboardButton(
                "❌ Disable" if status == "active" else "✅ Activate",
                callback_data=f"{'suspend' if status == 'active' else 'activate'}:{username}",
            ),
            types.InlineKeyboardButton("🗑 Delete", callback_data=f"delete:{username}"),
        )
        kb.add(
            types.InlineKeyboardButton("📡 Links", callback_data=f"links:{username}"),
            types.InlineKeyboardButton("🔁 Reset Usage", callback_data=f"reset_usage:{username}"),
        )
        kb.add(
            types.InlineKeyboardButton("🚫 Revoke Sub", callback_data=f"revoke_sub:{username}"),
            types.InlineKeyboardButton("👤 Detail", callback_data=f"user:{username}"),
        )
        if with_back:
            kb.add(types.InlineKeyboardButton("🏠 Menu Utama", callback_data="m:home"))
        return kb

    @staticmethod
    def confirm_action(yes_cb: str, no_cb: str = "m:home", yes_text: str = "✅ Ya, Lanjutkan", no_text: str = "❌ Batal"):
        kb = types.InlineKeyboardMarkup(row_width=2)
        kb.add(
            types.InlineKeyboardButton(yes_text, callback_data=yes_cb),
            types.InlineKeyboardButton(no_text, callback_data=no_cb),
        )
        return kb
