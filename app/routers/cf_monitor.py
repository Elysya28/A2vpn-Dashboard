import asyncio
import base64
import hashlib
import logging
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import requests
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.db import GetDB
from app.db.models import CFWorkerAccount
from app.models.admin import Admin
from app.utils import responses
from app.utils.jwt import get_secret_key

logger = logging.getLogger(__name__)
router = APIRouter(
    tags=["CF Workers Monitor"],
    prefix="/api/cf-monitor",
    responses={401: responses._401},
)

CF_API_BASE = "https://api.cloudflare.com/client/v4"
CF_GRAPHQL_URL = f"{CF_API_BASE}/graphql"
CF_TIMEOUT = 12
CACHE_TTL_SECONDS = 60

WORKERS_DAILY_QUERY = """
query WorkersDailyUsage($accountTag: String!, $since: Time!) {
  viewer {
    accounts(filter: { accountTag: $accountTag }) {
      workersInvocationsAdaptive(
        limit: 100
        orderBy: [sum_requests_DESC]
        filter: { datetime_geq: $since }
      ) {
        sum {
          requests
          subrequests
          errors
        }
        dimensions {
          scriptName
        }
      }
    }
  }
}
"""

_usage_cache: Dict[str, Any] = {
    "ts": 0.0,
    "day_utc": "",
    "payload": None,
}


def _invalidate_cache() -> None:
    _usage_cache["ts"] = 0.0
    _usage_cache["day_utc"] = ""
    _usage_cache["payload"] = None


def _get_fernet() -> Fernet:
    secret = str(get_secret_key() or "a2vpn-cf-monitor-fallback")
    digest = hashlib.sha256(secret.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def _encrypt_token(raw_token: str) -> str:
    return _get_fernet().encrypt(raw_token.encode("utf-8")).decode("utf-8")


def _decrypt_token(enc_token: str) -> str:
    try:
        return _get_fernet().decrypt(enc_token.encode("utf-8")).decode("utf-8")
    except InvalidToken as exc:
        raise ValueError("Token tidak dapat didekripsi (silakan tambahkan ulang)") from exc


def _mask_token(token: str) -> str:
    cleaned = token.strip()
    if len(cleaned) <= 8:
        return "****"
    return f"{cleaned[:4]}****{cleaned[-4:]}"


def _serialize_account(acc: CFWorkerAccount) -> Dict[str, Any]:
    return {
        "id": acc.id,
        "label": acc.label,
        "account_id": acc.account_id,
        "account_name": acc.account_name or "",
        "token_mask": acc.token_mask,
        "daily_limit": acc.daily_limit,
        "is_active": bool(acc.is_active),
        "created_at": acc.created_at.isoformat() + "Z" if acc.created_at else None,
    }


def _verify_and_detect_account(api_token: str) -> Tuple[str, str]:
    headers = {
        "Authorization": f"Bearer {api_token}",
        "Content-Type": "application/json",
    }
    try:
        verify_res = requests.get(
            f"{CF_API_BASE}/user/tokens/verify",
            headers=headers,
            timeout=CF_TIMEOUT,
        )
    except requests.RequestException as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Gagal menghubungi Cloudflare API: {exc}",
        )

    try:
        verify_json = verify_res.json()
    except ValueError:
        verify_json = {}

    if verify_res.status_code != 200 or not verify_json.get("success"):
        err_msg = "API Token Cloudflare tidak valid atau sudah kedaluwarsa."
        errors = verify_json.get("errors") or []
        if errors and isinstance(errors, list) and errors[0].get("message"):
            err_msg = f"Token tidak valid: {errors[0]['message']}"
        raise HTTPException(status_code=400, detail=err_msg)

    token_status = (verify_json.get("result") or {}).get("status")
    if token_status and token_status != "active":
        raise HTTPException(
            status_code=400,
            detail=f"Status API Token Cloudflare tidak aktif ({token_status}).",
        )

    # 1) Primary auto-detect via /accounts
    try:
        acc_res = requests.get(
            f"{CF_API_BASE}/accounts",
            headers=headers,
            params={"per_page": 5},
            timeout=CF_TIMEOUT,
        )
        acc_json = acc_res.json() if acc_res.ok else {}
        accounts = acc_json.get("result") or []
        if accounts and isinstance(accounts, list):
            first = accounts[0]
            if first.get("id"):
                return str(first["id"]), str(first.get("name") or "")
    except Exception as exc:
        logger.warning("Cloudflare /accounts lookup failed: %s", exc)

    # 2) Fallback via /zones
    try:
        zones_res = requests.get(
            f"{CF_API_BASE}/zones",
            headers=headers,
            params={"per_page": 5},
            timeout=CF_TIMEOUT,
        )
        zones_json = zones_res.json() if zones_res.ok else {}
        zones = zones_json.get("result") or []
        if zones and isinstance(zones, list):
            acct = zones[0].get("account") or {}
            if acct.get("id"):
                return str(acct["id"]), str(acct.get("name") or zones[0].get("name") or "")
    except Exception as exc:
        logger.warning("Cloudflare /zones fallback lookup failed: %s", exc)

    raise HTTPException(
        status_code=400,
        detail=(
            "Token valid, tetapi gagal mendeteksi Account ID otomatis. "
            "Pastikan izin 'Account Settings: Read' (atau 'Zone: Read') aktif pada token."
        ),
    )


def _fetch_single_account_usage(acc_info: Dict[str, Any], since_utc: str) -> Dict[str, Any]:
    base = {
        "id": acc_info["id"],
        "label": acc_info["label"],
        "account_id": acc_info["account_id"],
        "account_name": acc_info["account_name"],
        "token_mask": acc_info["token_mask"],
        "daily_limit": acc_info["daily_limit"],
        "is_active": acc_info["is_active"],
        "status": "ok",
        "error": None,
        "requests_today": 0,
        "subrequests_today": 0,
        "errors_today": 0,
        "remaining": acc_info["daily_limit"],
        "percent": 0.0,
        "scripts": [],
    }

    if not acc_info["is_active"]:
        base["status"] = "paused"
        return base

    try:
        raw_token = _decrypt_token(acc_info["api_token_enc"])
    except ValueError as exc:
        base["status"] = "error"
        base["error"] = str(exc)
        return base

    headers = {
        "Authorization": f"Bearer {raw_token}",
        "Content-Type": "application/json",
    }
    body = {
        "query": WORKERS_DAILY_QUERY,
        "variables": {
            "accountTag": acc_info["account_id"],
            "since": since_utc,
        },
    }

    try:
        res = requests.post(
            CF_GRAPHQL_URL,
            headers=headers,
            json=body,
            timeout=CF_TIMEOUT,
        )
        data = res.json()
    except requests.RequestException as exc:
        base["status"] = "error"
        base["error"] = f"Koneksi ke Cloudflare gagal: {exc}"
        return base
    except ValueError:
        base["status"] = "error"
        base["error"] = f"Respons Cloudflare tidak valid (HTTP {res.status_code})"
        return base

    if res.status_code != 200 or data.get("errors"):
        errs = data.get("errors") or []
        msg = (
            errs[0].get("message")
            if errs and isinstance(errs, list) and isinstance(errs[0], dict)
            else f"HTTP {res.status_code}"
        )
        base["status"] = "error"
        base["error"] = f"Cloudflare GraphQL error: {msg}"
        return base

    accounts_data = (((data.get("data") or {}).get("viewer") or {}).get("accounts")) or []
    invocations = (
        accounts_data[0].get("workersInvocationsAdaptive") or []
        if accounts_data and isinstance(accounts_data, list)
        else []
    )

    script_map: Dict[str, Dict[str, int]] = {}
    total_req = 0
    total_sub = 0
    total_err = 0

    for item in invocations:
        s = item.get("sum") or {}
        d = item.get("dimensions") or {}
        req = int(s.get("requests") or 0)
        sub = int(s.get("subrequests") or 0)
        err = int(s.get("errors") or 0)
        script_name = str(d.get("scriptName") or "unknown")

        total_req += req
        total_sub += sub
        total_err += err

        if script_name not in script_map:
            script_map[script_name] = {"requests": 0, "subrequests": 0, "errors": 0}
        script_map[script_name]["requests"] += req
        script_map[script_name]["subrequests"] += sub
        script_map[script_name]["errors"] += err

    scripts = [
        {
            "script_name": name,
            "requests": vals["requests"],
            "subrequests": vals["subrequests"],
            "errors": vals["errors"],
        }
        for name, vals in sorted(
            script_map.items(),
            key=lambda kv: kv[1]["requests"],
            reverse=True,
        )
    ]

    limit = max(int(acc_info["daily_limit"] or 100000), 1)
    remaining = max(limit - total_req, 0)
    percent = round((total_req / limit) * 100.0, 2)

    base["requests_today"] = total_req
    base["subrequests_today"] = total_sub
    base["errors_today"] = total_err
    base["remaining"] = remaining
    base["percent"] = percent
    base["scripts"] = scripts
    return base


class CreateCFAccountRequest(BaseModel):
    label: str = Field(..., min_length=1, max_length=128)
    api_token: str = Field(..., min_length=10, max_length=512)
    daily_limit: int = Field(default=100000, ge=1000, le=1000000000)


class UpdateCFAccountRequest(BaseModel):
    label: Optional[str] = Field(default=None, min_length=1, max_length=128)
    daily_limit: Optional[int] = Field(default=None, ge=1000, le=1000000000)
    is_active: Optional[bool] = None


@router.get("/accounts")
def list_cf_accounts(admin: Admin = Depends(Admin.check_sudo_admin)):
    with GetDB() as db:
        rows = (
            db.query(CFWorkerAccount)
            .order_by(CFWorkerAccount.created_at.asc(), CFWorkerAccount.id.asc())
            .all()
        )
        return {"accounts": [_serialize_account(r) for r in rows]}


@router.post("/accounts")
async def create_cf_account(
    payload: CreateCFAccountRequest,
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    label = payload.label.strip()
    token = payload.api_token.strip()
    if not label:
        raise HTTPException(status_code=400, detail="Label akun wajib diisi.")

    account_id, account_name = await asyncio.to_thread(_verify_and_detect_account, token)
    enc_token = _encrypt_token(token)
    mask = _mask_token(token)

    with GetDB() as db:
        row = CFWorkerAccount(
            label=label,
            account_id=account_id,
            account_name=account_name,
            api_token_enc=enc_token,
            token_mask=mask,
            daily_limit=payload.daily_limit,
            is_active=True,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
        result = _serialize_account(row)

    _invalidate_cache()
    return {"account": result}


@router.patch("/accounts/{account_db_id}")
def update_cf_account(
    account_db_id: int,
    payload: UpdateCFAccountRequest,
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    with GetDB() as db:
        row = db.query(CFWorkerAccount).filter(CFWorkerAccount.id == account_db_id).first()
        if not row:
            raise HTTPException(status_code=404, detail="Akun Cloudflare tidak ditemukan.")

        if payload.label is not None:
            cleaned = payload.label.strip()
            if not cleaned:
                raise HTTPException(status_code=400, detail="Label tidak boleh kosong.")
            row.label = cleaned
        if payload.daily_limit is not None:
            row.daily_limit = payload.daily_limit
        if payload.is_active is not None:
            row.is_active = payload.is_active

        db.commit()
        db.refresh(row)
        result = _serialize_account(row)

    _invalidate_cache()
    return {"account": result}


@router.delete("/accounts/{account_db_id}")
def delete_cf_account(
    account_db_id: int,
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    with GetDB() as db:
        row = db.query(CFWorkerAccount).filter(CFWorkerAccount.id == account_db_id).first()
        if not row:
            raise HTTPException(status_code=404, detail="Akun Cloudflare tidak ditemukan.")
        db.delete(row)
        db.commit()

    _invalidate_cache()
    return {"deleted": True, "id": account_db_id}


@router.get("/usage")
async def get_cf_usage(
    force: int = Query(default=0, ge=0, le=1),
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    now_utc = datetime.now(timezone.utc)
    day_utc = now_utc.strftime("%Y-%m-%d")
    since_utc = f"{day_utc}T00:00:00Z"
    next_reset = (
        datetime(now_utc.year, now_utc.month, now_utc.day, tzinfo=timezone.utc)
        + timedelta(days=1)
    )
    reset_at_utc = next_reset.strftime("%Y-%m-%dT00:00:00Z")

    now_mono = time.monotonic()
    if (
        not force
        and _usage_cache["payload"] is not None
        and _usage_cache["day_utc"] == day_utc
        and (now_mono - _usage_cache["ts"]) < CACHE_TTL_SECONDS
    ):
        cached_resp = dict(_usage_cache["payload"])
        cached_resp["cached"] = True
        return cached_resp

    with GetDB() as db:
        rows = (
            db.query(CFWorkerAccount)
            .order_by(CFWorkerAccount.created_at.asc(), CFWorkerAccount.id.asc())
            .all()
        )
        acc_infos = [
            {
                "id": r.id,
                "label": r.label,
                "account_id": r.account_id,
                "account_name": r.account_name or "",
                "api_token_enc": r.api_token_enc,
                "token_mask": r.token_mask,
                "daily_limit": r.daily_limit,
                "is_active": bool(r.is_active),
            }
            for r in rows
        ]

    if acc_infos:
        results = await asyncio.gather(
            *[
                asyncio.to_thread(_fetch_single_account_usage, info, since_utc)
                for info in acc_infos
            ]
        )
    else:
        results = []

    active_results = [r for r in results if r["is_active"]]
    ok_results = [r for r in active_results if r["status"] == "ok"]
    error_results = [r for r in active_results if r["status"] == "error"]

    total_requests = sum(r["requests_today"] for r in ok_results)
    total_limit = sum(r["daily_limit"] for r in active_results)
    total_remaining = max(total_limit - total_requests, 0)
    total_percent = (
        round((total_requests / total_limit) * 100.0, 2) if total_limit > 0 else 0.0
    )

    payload = {
        "cached": False,
        "fetched_at": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "since_utc": since_utc,
        "reset_at_utc": reset_at_utc,
        "cache_ttl_seconds": CACHE_TTL_SECONDS,
        "summary": {
            "total_accounts": len(results),
            "active_accounts": len(active_results),
            "error_accounts": len(error_results),
            "total_requests": total_requests,
            "total_limit": total_limit,
            "total_remaining": total_remaining,
            "percent": total_percent,
        },
        "accounts": results,
    }

    _usage_cache["ts"] = now_mono
    _usage_cache["day_utc"] = day_utc
    _usage_cache["payload"] = payload
    return payload
