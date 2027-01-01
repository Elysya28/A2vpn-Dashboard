import json
import logging
import os
import sqlite3
import tempfile
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app import xray
from app.db import GetDB, crud
from app.db.base import engine
from app.models.admin import Admin
from app.utils import responses
from app.utils.domain_manager import ensure_nginx_routes
from app.utils.panel_backup import (
    BackupError,
    create_backup,
    data_dir,
    database_path,
    delete_local_backup,
    extract_backup,
    list_local_backups,
    local_backup_path,
)
from app.utils.ssh_service import update_ssh_banner
from app.utils.xray_tuning import apply_xray_tuning_defaults
from app.xray import XRayConfig
from config import BACKUP_AUTO, BACKUP_RETENTION, XRAY_JSON

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Backup"], prefix="/api", responses={401: responses._401})


class CreateBackupRequest(BaseModel):
    pass


def _error(err: Exception) -> HTTPException:
    return HTTPException(status_code=400, detail=str(err))


def _restore_sqlite_inplace(source: Path, destination: Path) -> None:
    """Copy SQLite contents into destination without changing its inode so
    external readers like a2vpn-ssh immediately see restored users."""
    if not destination.exists():
        os.replace(source, destination)
        return
    src_conn = sqlite3.connect(f"file:{source}?mode=ro", uri=True)
    dst_conn = sqlite3.connect(str(destination))
    try:
        src_conn.backup(dst_conn)
        dst_conn.commit()
    finally:
        dst_conn.close()
        src_conn.close()


def _restore_archive(path: Path) -> dict:
    pre_restore = create_backup()
    with tempfile.TemporaryDirectory(dir=data_dir()) as temp:
        extracted = Path(temp)
        manifest = extract_backup(path, extracted)

        xray_payload = None
        xray_path = extracted / "xray_config.json"
        if xray_path.is_file():
            xray_payload = apply_xray_tuning_defaults(
                json.loads(xray_path.read_text(encoding="utf-8"))
            )
            try:
                new_xray_config = XRayConfig(
                    xray_payload, api_port=xray.config.api_port
                )
            except ValueError as err:
                raise BackupError(f"Invalid Xray configuration: {err}") from err
        else:
            new_xray_config = xray.config

        engine.dispose()
        _restore_sqlite_inplace(extracted / "db.sqlite3", database_path())
        # Backup lama bisa membawa host Trojan path /trojan; samakan
        # dengan path bawaan sekarang supaya config akun hasil restore
        # memakai /trojanws seperti Xray dan Nginx.
        with GetDB() as db:
            crud.migrate_legacy_trojan_host_paths(db)
        for name in ("domain-manager.json", "domain-certificates.json"):
            source = extracted / name
            if source.is_file():
                os.replace(source, data_dir() / name)
        if xray_payload is not None:
            Path(XRAY_JSON).write_text(
                json.dumps(xray_payload, indent=4), encoding="utf-8"
            )
            xray.config = new_xray_config

        banner_path = extracted / "ssh" / "banner.txt"
        if banner_path.is_file():
            update_ssh_banner(banner_path.read_text(encoding="utf-8"))

    startup_config = xray.config.include_db_users()
    xray.core.restart(startup_config)
    for node_id, node in list(xray.nodes.items()):
        if node.connected:
            xray.operations.restart_node(node_id, startup_config)
    xray.hosts.update()
    nginx_synced = False
    try:
        with GetDB() as db:
            nginx_synced = ensure_nginx_routes(db, xray)
    except Exception as err:
        logger.warning("Auto-sync Nginx after backup restore skipped/failed: %s", err)
    return {
        "restored": True,
        "nginx_synced": nginx_synced,
        "pre_restore_backup": pre_restore,
        "manifest": manifest,
    }


@router.get("/backup", responses={403: responses._403})
def get_backup_status(admin: Admin = Depends(Admin.check_sudo_admin)):
    return {
        "local": list_local_backups(),
        "auto_backup": BACKUP_AUTO,
        "retention": BACKUP_RETENTION,
    }


@router.post("/backup/create", responses={403: responses._403})
def create_panel_backup(
    payload: CreateBackupRequest,
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    try:
        return {"backup": create_backup()}
    except BackupError as err:
        raise _error(err) from err


@router.get("/backup/download/{name}", responses={403: responses._403})
def download_panel_backup(
    name: str, admin: Admin = Depends(Admin.check_sudo_admin)
):
    try:
        path = local_backup_path(name)
    except BackupError as err:
        raise HTTPException(status_code=404, detail=str(err)) from err
    return FileResponse(path, filename=path.name, media_type="application/zip")


@router.delete("/backup/{name}", responses={403: responses._403})
def delete_panel_backup(name: str, admin: Admin = Depends(Admin.check_sudo_admin)):
    try:
        delete_local_backup(name)
    except BackupError as err:
        raise HTTPException(status_code=404, detail=str(err)) from err
    return {"deleted": True}


@router.post("/backup/restore/{name}", responses={403: responses._403})
def restore_panel_backup(name: str, admin: Admin = Depends(Admin.check_sudo_admin)):
    try:
        return _restore_archive(local_backup_path(name))
    except BackupError as err:
        raise _error(err) from err


@router.post("/backup/upload-restore", responses={403: responses._403})
async def upload_restore_panel_backup(
    file: UploadFile = File(...),
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    content = await file.read()
    if len(content) > 100 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Backup file is too large")
    with tempfile.TemporaryDirectory(dir=data_dir()) as temp:
        path = Path(temp) / "uploaded-backup.zip"
        path.write_bytes(content)
        try:
            return _restore_archive(path)
        except BackupError as err:
            raise _error(err) from err
