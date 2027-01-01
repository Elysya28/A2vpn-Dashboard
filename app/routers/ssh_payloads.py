from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.db import GetDB
from app.db.models import SSHPayloadPreset
from app.models.admin import Admin
from app.utils import responses

router = APIRouter(
    tags=["SSH Payloads"],
    prefix="/api/ssh-payloads",
    responses={401: responses._401},
)


class SSHPayloadCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    mode: str = Field(default="WS TLS", max_length=32)
    bug_host: Optional[str] = Field(default=None, max_length=255)
    proxy: Optional[str] = Field(default=None, max_length=255)
    port: Optional[int] = Field(default=None, ge=1, le=65535)
    sni: Optional[str] = Field(default=None, max_length=255)
    payload: str = Field(..., min_length=1, max_length=2048)
    is_disabled: bool = False


class SSHPayloadUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    mode: Optional[str] = Field(default=None, max_length=32)
    bug_host: Optional[str] = Field(default=None, max_length=255)
    proxy: Optional[str] = Field(default=None, max_length=255)
    port: Optional[int] = Field(default=None, ge=0, le=65535)
    sni: Optional[str] = Field(default=None, max_length=255)
    payload: Optional[str] = Field(default=None, min_length=1, max_length=2048)
    is_disabled: Optional[bool] = None


def _serialize(row: SSHPayloadPreset) -> Dict[str, Any]:
    return {
        "id": row.id,
        "name": row.name,
        "mode": row.mode or "WS TLS",
        "bug_host": row.bug_host or "",
        "proxy": row.proxy or "",
        "port": row.port,
        "sni": row.sni or "",
        "payload": row.payload,
        "is_disabled": bool(row.is_disabled),
        "created_at": row.created_at.isoformat() + "Z" if row.created_at else None,
    }


@router.get("")
def list_ssh_payloads(admin: Admin = Depends(Admin.check_sudo_admin)):
    with GetDB() as db:
        rows = (
            db.query(SSHPayloadPreset)
            .order_by(SSHPayloadPreset.created_at.asc(), SSHPayloadPreset.id.asc())
            .all()
        )
        return {"presets": [_serialize(r) for r in rows]}


@router.post("")
def create_ssh_payload(
    body: SSHPayloadCreate,
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    name = body.name.strip()
    payload = body.payload.strip()
    if not name or not payload:
        raise HTTPException(status_code=400, detail="Nama dan Payload wajib diisi.")

    with GetDB() as db:
        row = SSHPayloadPreset(
            name=name,
            mode=(body.mode or "WS TLS").strip() or "WS TLS",
            bug_host=(body.bug_host or "").strip() or None,
            proxy=(body.proxy or "").strip() or None,
            port=body.port if body.port else None,
            sni=(body.sni or "").strip() or None,
            payload=payload,
            is_disabled=bool(body.is_disabled),
        )
        db.add(row)
        db.commit()
        db.refresh(row)
        return {"preset": _serialize(row)}


@router.put("/{preset_id}")
def update_ssh_payload(
    preset_id: int,
    body: SSHPayloadUpdate,
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    with GetDB() as db:
        row = (
            db.query(SSHPayloadPreset)
            .filter(SSHPayloadPreset.id == preset_id)
            .first()
        )
        if not row:
            raise HTTPException(status_code=404, detail="Preset payload tidak ditemukan.")

        if body.name is not None:
            cleaned = body.name.strip()
            if not cleaned:
                raise HTTPException(status_code=400, detail="Nama tidak boleh kosong.")
            row.name = cleaned
        if body.mode is not None:
            row.mode = body.mode.strip() or "WS TLS"
        if body.bug_host is not None:
            row.bug_host = body.bug_host.strip() or None
        if body.proxy is not None:
            row.proxy = body.proxy.strip() or None
        if body.port is not None:
            row.port = body.port if body.port > 0 else None
        if body.sni is not None:
            row.sni = body.sni.strip() or None
        if body.payload is not None:
            cleaned_p = body.payload.strip()
            if not cleaned_p:
                raise HTTPException(status_code=400, detail="Payload tidak boleh kosong.")
            row.payload = cleaned_p
        if body.is_disabled is not None:
            row.is_disabled = bool(body.is_disabled)

        db.commit()
        db.refresh(row)
        return {"preset": _serialize(row)}


@router.delete("/{preset_id}")
def delete_ssh_payload(
    preset_id: int,
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    with GetDB() as db:
        row = (
            db.query(SSHPayloadPreset)
            .filter(SSHPayloadPreset.id == preset_id)
            .first()
        )
        if not row:
            raise HTTPException(status_code=404, detail="Preset payload tidak ditemukan.")
        db.delete(row)
        db.commit()
        return {"deleted": True, "id": preset_id}
