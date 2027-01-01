"""Telegram alerts for user expiry and quota only."""

import time

from app import logger, scheduler
from app.db import GetDB
from app.db.models import User
from app.utils.telegram_settings import (
    TelegramSettingsError,
    load_monitor_state,
    save_monitor_state,
    send_telegram_message,
    telegram_status,
)


def _user_alerts() -> dict[str, str]:
    now = int(time.time())
    alerts = {}
    with GetDB() as db:
        for user in db.query(User).all():
            if user.expire and now < user.expire <= now + 3 * 86400:
                days = max(1, (user.expire - now + 86399) // 86400)
                alerts[f"expiry:{user.username}:{user.expire}"] = (
                    f"⏰ User {user.username} expires in {days} day(s)."
                )
            if user.data_limit and user.used_traffic >= user.data_limit * 0.9:
                percent = min(100, int(user.used_traffic * 100 / user.data_limit))
                alerts[f"quota:{user.username}:{user.data_limit}"] = (
                    f"📊 User {user.username} has used {percent}% of data quota."
                )
    return alerts


def check_telegram_notifications():
    settings = telegram_status()
    if not settings["enabled"] or not settings["configured"]:
        return
    state = load_monitor_state()
    changed = False
    try:
        if settings["notify_users"]:
            sent = set(state.get("user_alerts") or [])
            alerts = _user_alerts()
            for key, message in alerts.items():
                if key not in sent:
                    send_telegram_message(message)
                    sent.add(key)
                    changed = True
            # Drop alerts that no longer apply so a renewed user can alert again.
            sent.intersection_update(alerts)
            if sent != set(state.get("user_alerts") or []):
                state["user_alerts"] = sorted(sent)
                changed = True
    except TelegramSettingsError:
        logger.exception("Failed to send Telegram notification")
    except Exception:
        logger.exception("Telegram notification check failed")
    if changed:
        save_monitor_state(state)


scheduler.add_job(
    check_telegram_notifications,
    "interval",
    minutes=5,
    coalesce=True,
    max_instances=1,
    id="telegram_notifications",
    replace_existing=True,
)
