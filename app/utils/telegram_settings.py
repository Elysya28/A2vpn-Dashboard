"""Telegram notification settings stored beside the panel database.

The bot token is kept in a mode-0600 JSON file and is never returned by the
API. Notifications are sent through the Telegram Bot API directly, so changing
settings in the dashboard applies without restarting the panel.
"""

from __future__ import annotations

import json
import os
import tempfile
import threading
from pathlib import Path

import requests

from config import (
    TELEGRAM_ADMIN_ID,
    TELEGRAM_API_TOKEN,
    TELEGRAM_LOGGER_CHANNEL_ID,
    XRAY_JSON,
)

_lock = threading.Lock()
_DEFAULTS = {
    "enabled": False,
    "bot_token": "",
    "admin_ids": [],
    "logger_channel_id": 0,
    "notify_backup": True,
    "send_backup_file": True,
    "notify_service": True,
    "notify_users": True,
    "monitor_state": {},
}


class TelegramSettingsError(RuntimeError):
    pass


def _state_path() -> Path:
    return Path(XRAY_JSON).resolve().parent / "telegram.json"


def _load() -> dict:
    state = dict(_DEFAULTS)
    try:
        saved = json.loads(_state_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        saved = {}
    if isinstance(saved, dict):
        state.update(saved)
    if not state.get("bot_token") and TELEGRAM_API_TOKEN:
        state["bot_token"] = TELEGRAM_API_TOKEN
    if not state.get("admin_ids") and TELEGRAM_ADMIN_ID:
        state["admin_ids"] = list(TELEGRAM_ADMIN_ID)
    if not state.get("logger_channel_id") and TELEGRAM_LOGGER_CHANNEL_ID:
        state["logger_channel_id"] = TELEGRAM_LOGGER_CHANNEL_ID
    return state


def _save(state: dict) -> None:
    path = _state_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=".telegram.", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(state, handle, indent=2)
        os.chmod(temp_name, 0o600)
        os.replace(temp_name, path)
        os.chmod(path, 0o600)
    finally:
        try:
            os.unlink(temp_name)
        except FileNotFoundError:
            pass


def _recipients(state: dict) -> list[int]:
    recipients = []
    for value in [*(state.get("admin_ids") or []), state.get("logger_channel_id")]:
        try:
            chat_id = int(value or 0)
        except (TypeError, ValueError):
            continue
        if chat_id and chat_id not in recipients:
            recipients.append(chat_id)
    return recipients


def get_bot_credentials() -> tuple[bool, str, list[int], int]:
    """Return (enabled, bot_token, admin_ids, logger_channel_id)."""
    state = _load()
    admin_ids = []
    for value in state.get("admin_ids") or []:
        try:
            cid = int(value)
        except (TypeError, ValueError):
            continue
        if cid and cid not in admin_ids:
            admin_ids.append(cid)
    try:
        logger_id = int(state.get("logger_channel_id") or 0)
    except (TypeError, ValueError):
        logger_id = 0
    return (
        bool(state.get("enabled")),
        str(state.get("bot_token") or "").strip(),
        admin_ids,
        logger_id,
    )


def toggle_telegram_preference(key: str) -> dict:
    """Toggle one boolean notification flag in telegram.json."""
    allowed = {"notify_backup", "send_backup_file", "notify_service", "notify_users"}
    if key not in allowed:
        raise TelegramSettingsError(f"Unknown setting: {key}")
    with _lock:
        state = _load()
        state[key] = not bool(state.get(key))
        _save(state)
    try:
        from app.telegram import reload_bot
        reload_bot()
    except ModuleNotFoundError:
        pass
    except Exception:
        import logging
        logging.getLogger("uvicorn.error").exception("Failed to reload Telegram bot")
    return telegram_status()


def telegram_status() -> dict:
    state = _load()
    bot_active = False
    try:
        from app.telegram import is_bot_running
        bot_active = is_bot_running()
    except Exception:
        pass
    return {
        "enabled": bool(state.get("enabled")),
        "configured": bool(state.get("bot_token") and _recipients(state)),
        "token_set": bool(state.get("bot_token")),
        "bot_running": bot_active,
        "admin_ids": [int(value) for value in state.get("admin_ids") or []],
        "logger_channel_id": int(state.get("logger_channel_id") or 0),
        "notify_backup": bool(state.get("notify_backup")),
        "send_backup_file": bool(state.get("send_backup_file")),
        "notify_service": bool(state.get("notify_service")),
        "notify_users": bool(state.get("notify_users")),
    }


def save_telegram_settings(payload: dict) -> dict:
    with _lock:
        state = _load()
        token = str(payload.get("bot_token") or "").strip()
        if payload.get("clear_token"):
            state["bot_token"] = ""
        elif token:
            if ":" not in token or len(token) < 20:
                raise TelegramSettingsError("Invalid Telegram bot token")
            state["bot_token"] = token

        admin_ids = []
        for value in payload.get("admin_ids") or []:
            try:
                chat_id = int(value)
            except (TypeError, ValueError) as err:
                raise TelegramSettingsError("Admin Telegram IDs must be numbers") from err
            if chat_id and chat_id not in admin_ids:
                admin_ids.append(chat_id)
        try:
            logger_channel_id = int(payload.get("logger_channel_id") or 0)
        except (TypeError, ValueError) as err:
            raise TelegramSettingsError("Logger channel ID must be a number") from err

        state.update(
            {
                "enabled": bool(payload.get("enabled")),
                "admin_ids": admin_ids,
                "logger_channel_id": logger_channel_id,
                "notify_backup": bool(payload.get("notify_backup")),
                "send_backup_file": bool(payload.get("send_backup_file")),
                "notify_service": bool(payload.get("notify_service")),
                "notify_users": bool(payload.get("notify_users")),
            }
        )
        if state["enabled"] and not (state.get("bot_token") and _recipients(state)):
            raise TelegramSettingsError(
                "Bot token and at least one Admin ID or Logger Channel ID are required"
            )
        _save(state)
    try:
        from app.telegram import reload_bot
        reload_bot()
    except ModuleNotFoundError:
        pass
    except Exception:
        import logging
        logging.getLogger("uvicorn.error").exception("Failed to reload Telegram bot")
    return telegram_status()


def _api(state: dict, method: str, **kwargs) -> dict:
    token = state.get("bot_token") or ""
    if not token:
        raise TelegramSettingsError("Telegram bot token is not configured")
    try:
        response = requests.post(
            f"https://api.telegram.org/bot{token}/{method}",
            timeout=30,
            **kwargs,
        )
    except requests.RequestException as err:
        raise TelegramSettingsError(f"Telegram request failed: {err}") from err
    try:
        data = response.json()
    except ValueError:
        data = {}
    if response.status_code >= 400 or not data.get("ok"):
        detail = data.get("description") or f"HTTP {response.status_code}"
        raise TelegramSettingsError(f"Telegram API failed: {detail}")
    return data.get("result") or {}


def telegram_test() -> dict:
    state = _load()
    if not _recipients(state):
        raise TelegramSettingsError("Admin ID or Logger Channel ID is required")
    bot = _api(state, "getMe")
    send_telegram_message("✅ A2vpn Telegram notifications are connected.")
    return {"bot_username": bot.get("username"), "bot_name": bot.get("first_name")}


def send_telegram_message(text: str) -> None:
    state = _load()
    recipients = _recipients(state)
    if not recipients:
        raise TelegramSettingsError("Telegram recipient is not configured")
    for chat_id in recipients:
        _api(state, "sendMessage", json={"chat_id": chat_id, "text": text})


def send_telegram_document(path: Path, caption: str) -> None:
    state = _load()
    recipients = _recipients(state)
    if not recipients:
        raise TelegramSettingsError("Telegram recipient is not configured")
    for chat_id in recipients:
        with path.open("rb") as document:
            _api(
                state,
                "sendDocument",
                data={"chat_id": str(chat_id), "caption": caption},
                files={"document": (path.name, document, "application/zip")},
            )


def notify_backup_created(path: Path) -> None:
    state = _load()
    if not state.get("enabled") or not state.get("notify_backup"):
        return
    caption = f"📦 A2vpn backup created\n{path.name}"
    if state.get("send_backup_file"):
        send_telegram_document(path, caption)
    else:
        send_telegram_message(caption)


def load_monitor_state() -> dict:
    state = _load().get("monitor_state")
    return state if isinstance(state, dict) else {}


def save_monitor_state(monitor_state: dict) -> None:
    with _lock:
        state = _load()
        state["monitor_state"] = monitor_state
        _save(state)
