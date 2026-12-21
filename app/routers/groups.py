import re
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError

from app.db import GetDB
from app.db.models import Admin as DBAdmin, User, UserGroup, UserStatus
from app.models.admin import Admin
from app.utils import responses

router = APIRouter(
    tags=["Groups"],
    prefix="/api/groups",
    responses={401: responses._401},
)

HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def _clean_color(color: Optional[str]) -> str:
    if color and HEX_COLOR_RE.match(color.strip()):
        return color.strip()
    return "#5865F2"


class GroupCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    color: str = Field(default="#5865F2", max_length=24)
    description: Optional[str] = Field(default=None, max_length=256)
    default_data_limit: Optional[int] = Field(default=None, ge=0)
    default_expire_days: Optional[int] = Field(default=None, ge=0, le=3650)
    default_max_ip: Optional[int] = Field(default=None, ge=0, le=100)


class GroupUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=64)
    color: Optional[str] = Field(default=None, max_length=24)
    description: Optional[str] = Field(default=None, max_length=256)
    default_data_limit: Optional[int] = Field(default=None, ge=0)
    default_expire_days: Optional[int] = Field(default=None, ge=0, le=3650)
    default_max_ip: Optional[int] = Field(default=None, ge=0, le=100)


class GroupMembersRequest(BaseModel):
    usernames: List[str] = Field(default_factory=list)


def _build_group_stats(db, admin: Admin) -> List[Dict[str, Any]]:
    groups = (
        db.query(UserGroup)
        .order_by(UserGroup.created_at.asc(), UserGroup.id.asc())
        .all()
    )
    user_q = db.query(User)
    if not admin.is_sudo:
        dbadmin = db.query(DBAdmin).filter(DBAdmin.username == admin.username).first()
        if dbadmin:
            user_q = user_q.filter(User.admin_id == dbadmin.id)
        else:
            user_q = user_q.filter(False)
    all_users = user_q.all()

    by_group: Dict[int, List[User]] = {}
    for u in all_users:
        if u.group_id is not None:
            by_group.setdefault(u.group_id, []).append(u)

    result = []
    for g in groups:
        members = by_group.get(g.id, [])
        active_cnt = sum(1 for u in members if u.status == UserStatus.active)
        expired_cnt = sum(
            1
            for u in members
            if u.status in (UserStatus.expired, UserStatus.limited, UserStatus.disabled)
        )
        total_traffic = sum(int(u.used_traffic or 0) for u in members)
        result.append(
            {
                "id": g.id,
                "name": g.name,
                "color": g.color or "#5865F2",
                "description": g.description or "",
                "default_data_limit": g.default_data_limit,
                "default_expire_days": g.default_expire_days,
                "default_max_ip": g.default_max_ip,
                "created_at": g.created_at.isoformat() + "Z" if g.created_at else None,
                "total_users": len(members),
                "active_users": active_cnt,
                "inactive_users": expired_cnt,
                "used_traffic": total_traffic,
                "usernames": [u.username for u in members],
            }
        )
    return result


@router.get("")
def list_groups(admin: Admin = Depends(Admin.get_current)):
    with GetDB() as db:
        return {"groups": _build_group_stats(db, admin)}


@router.post("")
def create_group(
    payload: GroupCreateRequest,
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Nama grup wajib diisi.")

    with GetDB() as db:
        g = UserGroup(
            name=name,
            color=_clean_color(payload.color),
            description=(payload.description or "").strip() or None,
            default_data_limit=(
                payload.default_data_limit if payload.default_data_limit else None
            ),
            default_expire_days=(
                payload.default_expire_days if payload.default_expire_days else None
            ),
            default_max_ip=(
                payload.default_max_ip if payload.default_max_ip else None
            ),
        )
        db.add(g)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(status_code=409, detail="Nama grup sudah digunakan.")
        db.refresh(g)
        return {"id": g.id, "name": g.name, "color": g.color}


@router.put("/{group_id}")
def update_group(
    group_id: int,
    payload: GroupUpdateRequest,
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    with GetDB() as db:
        g = db.query(UserGroup).filter(UserGroup.id == group_id).first()
        if not g:
            raise HTTPException(status_code=404, detail="Grup tidak ditemukan.")
        if payload.name is not None:
            cleaned = payload.name.strip()
            if not cleaned:
                raise HTTPException(status_code=400, detail="Nama grup tidak boleh kosong.")
            g.name = cleaned
        if payload.color is not None:
            g.color = _clean_color(payload.color)
        if payload.description is not None:
            g.description = payload.description.strip() or None
        if payload.default_data_limit is not None:
            g.default_data_limit = (
                payload.default_data_limit if payload.default_data_limit > 0 else None
            )
        if payload.default_expire_days is not None:
            g.default_expire_days = (
                payload.default_expire_days if payload.default_expire_days > 0 else None
            )
        if payload.default_max_ip is not None:
            g.default_max_ip = (
                payload.default_max_ip if payload.default_max_ip > 0 else None
            )
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(status_code=409, detail="Nama grup sudah digunakan.")
        return {"updated": True, "id": g.id}


@router.delete("/{group_id}")
def delete_group(
    group_id: int,
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    with GetDB() as db:
        g = db.query(UserGroup).filter(UserGroup.id == group_id).first()
        if not g:
            raise HTTPException(status_code=404, detail="Grup tidak ditemukan.")
        # Unassign users cleanly before deleting group (SQLite FK safety)
        db.query(User).filter(User.group_id == group_id).update(
            {User.group_id: None}, synchronize_session=False
        )
        db.delete(g)
        db.commit()
        return {"deleted": True, "id": group_id}


@router.put("/{group_id}/members")
def set_group_members(
    group_id: int,
    payload: GroupMembersRequest,
    admin: Admin = Depends(Admin.get_current),
):
    with GetDB() as db:
        g = db.query(UserGroup).filter(UserGroup.id == group_id).first()
        if not g:
            raise HTTPException(status_code=404, detail="Grup tidak ditemukan.")

        user_q = db.query(User)
        if not admin.is_sudo:
            dbadmin = (
                db.query(DBAdmin).filter(DBAdmin.username == admin.username).first()
            )
            if not dbadmin:
                raise HTTPException(status_code=403, detail="Akses ditolak.")
            user_q = user_q.filter(User.admin_id == dbadmin.id)

        target_set = {u.strip() for u in payload.usernames if u and u.strip()}
        scoped_users = user_q.all()
        for u in scoped_users:
            if u.username in target_set:
                u.group_id = group_id
            elif u.group_id == group_id:
                u.group_id = None

        db.commit()
        return {"updated": True, "group_id": group_id, "member_count": len(target_set)}
