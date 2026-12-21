from __future__ import annotations

import threading
from threading import Thread
from typing import Optional

from telebot import TeleBot, apihelper, types

from app import app, logger
from app.utils.telegram_settings import get_bot_credentials
from config import TELEGRAM_PROXY_URL

_bot_lock = threading.Lock()
bot: Optional[TeleBot] = None
_active_token: str = ""
_poll_thread: Optional[Thread] = None


def get_bot() -> Optional[TeleBot]:
    return bot


def is_bot_running() -> bool:
    return bool(bot is not None and _poll_thread is not None and _poll_thread.is_alive())


def _stop_bot_locked() -> None:
    global bot, _active_token, _poll_thread
    if bot is not None:
        try:
            bot.stop_polling()
        except Exception:
            pass
    bot = None
    _active_token = ""
    _poll_thread = None


def _run_polling(target_bot: TeleBot) -> None:
    try:
        target_bot.infinity_polling(
            timeout=20,
            long_polling_timeout=20,
        )
    except Exception as exc:
        logger.warning("Telegram bot polling stopped: %s", exc)


def _register_commands(target_bot: TeleBot) -> None:
    try:
        target_bot.set_my_commands(
            [
                types.BotCommand("start", "Buka Menu Panel A2vpn"),
                types.BotCommand("menu", "Menu Utama Admin"),
                types.BotCommand("user", "Lihat / Kelola User"),
                types.BotCommand("vps", "Monitor VPS Real-Time"),
                types.BotCommand("backup", "Backup & Restore Panel"),
                types.BotCommand("id", "Cek Telegram ID Anda"),
            ]
        )
    except Exception:
        pass


def reload_bot() -> bool:
    """Start, reload, or stop the Telegram admin bot based on saved credentials."""
    global bot, _active_token, _poll_thread
    _, token, _, _ = get_bot_credentials()

    with _bot_lock:
        if not token:
            _stop_bot_locked()
            return False

        if (
            bot is not None
            and token == _active_token
            and _poll_thread is not None
            and _poll_thread.is_alive()
        ):
            return True

        _stop_bot_locked()

        if TELEGRAM_PROXY_URL:
            apihelper.proxy = {"http": TELEGRAM_PROXY_URL, "https": TELEGRAM_PROXY_URL}

        new_bot = TeleBot(token, threaded=True)

        from app.telegram import utils as tg_utils
        from app.telegram.handlers import panel_bot

        tg_utils.setup(new_bot)
        panel_bot.register(new_bot)

        bot = new_bot
        _active_token = token

        Thread(target=_register_commands, args=(new_bot,), daemon=True).start()
        _poll_thread = Thread(target=_run_polling, args=(new_bot,), daemon=True)
        _poll_thread.start()
        logger.info("A2vpn Telegram Admin Bot started")
        return True


@app.on_event("startup")
def start_bot():
    reload_bot()


@app.on_event("shutdown")
def stop_bot():
    with _bot_lock:
        _stop_bot_locked()


from .handlers.report import (  # noqa
    report,
    report_new_user,
    report_user_modification,
    report_user_deletion,
    report_status_change,
    report_user_usage_reset,
    report_user_data_reset_by_next,
    report_user_subscription_revoked,
    report_login,
)

__all__ = [
    "bot",
    "get_bot",
    "is_bot_running",
    "reload_bot",
    "report",
    "report_new_user",
    "report_user_modification",
    "report_user_deletion",
    "report_status_change",
    "report_user_usage_reset",
    "report_user_data_reset_by_next",
    "report_user_subscription_revoked",
    "report_login",
]
