from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.models.admin import Admin
from app.utils import responses
from app.utils.panel_backup import list_local_backups, local_backup_path
from app.utils.telegram_settings import (
    TelegramSettingsError,
    save_telegram_settings,
    send_telegram_document,
    telegram_status,
    telegram_test,
)

router = APIRouter(tags=["Telegram"], prefix="/api")


class TelegramSettingsRequest(BaseModel):
    enabled: bool = False
    bot_token: str = ""
    clear_token: bool = False
    admin_ids: list[int] = []
    logger_channel_id: int = 0
    notify_backup: bool = True
    send_backup_file: bool = True
    notify_service: bool = True
    notify_users: bool = True


def _error(err: TelegramSettingsError) -> HTTPException:
    return HTTPException(status_code=400, detail=str(err))


@router.get("/telegram", responses={403: responses._403})
def get_telegram_settings(admin: Admin = Depends(Admin.check_sudo_admin)):
    return telegram_status()


@router.put("/telegram", responses={403: responses._403})
def update_telegram_settings(
    payload: TelegramSettingsRequest,
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    try:
        return save_telegram_settings(payload.dict())
    except TelegramSettingsError as err:
        raise _error(err) from err


@router.post("/telegram/test", responses={403: responses._403})
def test_telegram(admin: Admin = Depends(Admin.check_sudo_admin)):
    try:
        return telegram_test()
    except TelegramSettingsError as err:
        raise _error(err) from err


@router.post("/telegram/send-latest-backup", responses={403: responses._403})
def send_latest_backup(admin: Admin = Depends(Admin.check_sudo_admin)):
    backups = list_local_backups()
    if not backups:
        raise HTTPException(status_code=404, detail="No local backup found")
    path = local_backup_path(backups[0]["name"])
    try:
        send_telegram_document(path, f"📦 A2vpn backup\n{path.name}")
    except TelegramSettingsError as err:
        raise _error(err) from err
    return {"sent": path.name}
