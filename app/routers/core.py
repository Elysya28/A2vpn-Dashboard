import asyncio
import json
import time

import commentjson
from fastapi import APIRouter, Depends, HTTPException, WebSocket
from starlette.websockets import WebSocketDisconnect

import logging
from app import xray
from app.db import GetDB
from app.utils.domain_manager import ensure_nginx_routes
from app.db import Session, get_db
from app.models.admin import Admin
from app.models.core import (
    CoreConfigBackups,
    CoreConfigRollbackRequest,
    CoreConfigValidation,
    CoreLogs,
    CoreLogSource,
    CoreStats,
)
from app.utils import responses
from app.utils.core_config import (
    create_core_config_backup,
    list_core_config_backups,
    read_core_config,
    read_core_config_backup,
    write_core_config,
)
from app.utils.log_buffer import panel_log_lines
from app.utils.nginx_helper import NginxHelperError, nginx_logs
from app.utils.ssh_service import fetch_ssh_logs
from app.xray import XRayConfig

router = APIRouter(tags=["Core"], prefix="/api", responses={401: responses._401})


@router.websocket("/core/logs")
async def core_logs(websocket: WebSocket, db: Session = Depends(get_db)):
    token = websocket.query_params.get("token") or websocket.headers.get(
        "Authorization", ""
    ).removeprefix("Bearer ")
    admin = Admin.get_admin(token, db)
    if not admin:
        return await websocket.close(reason="Unauthorized", code=4401)

    if not admin.is_sudo:
        return await websocket.close(reason="You're not allowed", code=4403)

    interval = websocket.query_params.get("interval")
    if interval:
        try:
            interval = float(interval)
        except ValueError:
            return await websocket.close(reason="Invalid interval value", code=4400)
        if interval > 10:
            return await websocket.close(
                reason="Interval must be more than 0 and at most 10 seconds", code=4400
            )

    await websocket.accept()

    cache = ""
    last_sent_ts = 0
    with xray.core.get_logs() as logs:
        while True:
            if interval and time.time() - last_sent_ts >= interval and cache:
                try:
                    await websocket.send_text(cache)
                except (WebSocketDisconnect, RuntimeError):
                    break
                cache = ""
                last_sent_ts = time.time()

            if not logs:
                try:
                    await asyncio.wait_for(websocket.receive(), timeout=0.2)
                    continue
                except asyncio.TimeoutError:
                    continue
                except (WebSocketDisconnect, RuntimeError):
                    break

            log = logs.popleft()

            if interval:
                cache += f"{log}\n"
                continue

            try:
                await websocket.send_text(log)
            except (WebSocketDisconnect, RuntimeError):
                break


@router.get("/core", response_model=CoreStats)
def get_core_stats(admin: Admin = Depends(Admin.get_current)):
    """Retrieve core statistics such as version and uptime."""
    return CoreStats(
        version=xray.core.version,
        started=xray.core.started,
        logs_websocket=router.url_path_for("core_logs"),
    )


@router.post("/core/restart", responses={403: responses._403})
def restart_core(admin: Admin = Depends(Admin.check_sudo_admin)):
    """Restart the core and all connected nodes."""
    startup_config = xray.config.include_db_users()
    xray.core.restart(startup_config)

    for node_id, node in list(xray.nodes.items()):
        if node.connected:
            xray.operations.restart_node(node_id, startup_config)

    return {}


@router.get("/core/config", responses={403: responses._403})
def get_core_config(admin: Admin = Depends(Admin.check_sudo_admin)) -> dict:
    """Get the current core configuration."""
    return read_core_config()


def _validate_config(payload: dict) -> XRayConfig:
    try:
        return XRayConfig(payload, api_port=xray.config.api_port)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))


def _apply_config(payload: dict) -> dict:
    config = _validate_config(payload)
    create_core_config_backup()
    xray.config = config
    write_core_config(payload)

    startup_config = xray.config.include_db_users()
    xray.core.restart(startup_config)
    for node_id, node in list(xray.nodes.items()):
        if node.connected:
            xray.operations.restart_node(node_id, startup_config)

    xray.hosts.update()
    try:
        with GetDB() as db:
            ensure_nginx_routes(db, xray)
    except Exception as err:
        logging.getLogger(__name__).warning("Auto-sync Nginx after Xray config update skipped/failed: %s", err)
    return payload


@router.post(
    "/core/config/validate",
    response_model=CoreConfigValidation,
    responses={403: responses._403},
)
def validate_core_config(
    payload: dict, admin: Admin = Depends(Admin.check_sudo_admin)
) -> CoreConfigValidation:
    """Validate a core configuration without saving or restarting Xray."""
    _validate_config(payload)
    routing = payload.get("routing") or {}
    return CoreConfigValidation(
        valid=True,
        inbound_count=len(payload.get("inbounds") or []),
        outbound_count=len(payload.get("outbounds") or []),
        routing_rule_count=len(routing.get("rules") or []),
    )


@router.get(
    "/core/config/backups",
    response_model=CoreConfigBackups,
    responses={403: responses._403},
)
def get_core_config_backups(
    admin: Admin = Depends(Admin.check_sudo_admin),
) -> CoreConfigBackups:
    """List automatic Xray configuration backups."""
    return CoreConfigBackups(backups=list_core_config_backups())


@router.post("/core/config/rollback", responses={403: responses._403})
def rollback_core_config(
    payload: CoreConfigRollbackRequest,
    admin: Admin = Depends(Admin.check_sudo_admin),
) -> dict:
    """Restore an Xray configuration backup and restart the core."""
    try:
        config = read_core_config_backup(payload.name)
    except (FileNotFoundError, ValueError) as err:
        raise HTTPException(status_code=404, detail="Backup not found") from err
    return _apply_config(config)


@router.put("/core/config", responses={403: responses._403})
def modify_core_config(
    payload: dict, admin: Admin = Depends(Admin.check_sudo_admin)
) -> dict:
    """Modify the core configuration and restart the core."""
    return _apply_config(payload)


@router.get("/core/logs/recent", response_model=CoreLogs, responses={403: responses._403})
def get_recent_core_logs(admin: Admin = Depends(Admin.check_sudo_admin)) -> CoreLogs:
    """Return recent Xray, SSH, panel, and Nginx log lines."""
    with xray.core.get_logs() as xray_logs:
        xray_lines = list(xray_logs)

    ssh_data = fetch_ssh_logs()
    ssh_source = CoreLogSource(
        lines=(ssh_data or {}).get("lines") or [],
        error=None if ssh_data is not None else "SSH service logs unavailable",
    )

    try:
        nginx_data = nginx_logs()
        nginx_source = CoreLogSource(lines=nginx_data.get("lines") or [])
    except NginxHelperError as err:
        nginx_source = CoreLogSource(error=str(err))

    return CoreLogs(
        xray=CoreLogSource(lines=xray_lines),
        ssh=ssh_source,
        panel=CoreLogSource(lines=panel_log_lines()),
        nginx=nginx_source,
    )
