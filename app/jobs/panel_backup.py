"""Daily local panel backup."""

from app import logger, scheduler
from app.utils.panel_backup import BackupError, create_backup, local_backup_path
from app.utils.telegram_settings import TelegramSettingsError, notify_backup_created
from config import BACKUP_AUTO


def daily_panel_backup():
    if not BACKUP_AUTO:
        return
    try:
        backup = create_backup()
        logger.info("Daily panel backup created: %s", backup["name"])
        try:
            notify_backup_created(local_backup_path(backup["name"]))
        except TelegramSettingsError:
            logger.exception("Failed to send daily backup to Telegram")
    except (BackupError, OSError):
        logger.exception("Failed to create daily panel backup")


scheduler.add_job(
    daily_panel_backup,
    "cron",
    hour=3,
    minute=0,
    coalesce=True,
    max_instances=1,
    id="daily_panel_backup",
    replace_existing=True,
)
