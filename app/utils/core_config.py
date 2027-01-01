import copy
import json
import os
import re
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import commentjson

from app.utils.xray_tuning import apply_xray_tuning_defaults
from config import XRAY_JSON

_BACKUP_NAME_RE = re.compile(r"^xray-config-\d{8}-\d{6}(?:-\d+)?\.json$")
_MAX_BACKUPS = 20


def _config_path() -> Path:
    return Path(XRAY_JSON)


def _backup_dir() -> Path:
    return _config_path().parent / "backups" / "xray-config"


def read_core_config() -> dict:
    with _config_path().open("r", encoding="utf-8") as file:
        return commentjson.loads(file.read())


def _atomic_write(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            json.dump(payload, file, indent=4)
            file.write("\n")
        os.replace(temp_name, path)
    except Exception:
        try:
            os.unlink(temp_name)
        except OSError:
            pass
        raise


def create_core_config_backup() -> dict:
    current = read_core_config()
    backup_dir = _backup_dir()
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    path = backup_dir / f"xray-config-{stamp}.json"
    counter = 1
    while path.exists():
        counter += 1
        path = backup_dir / f"xray-config-{stamp}-{counter}.json"
    _atomic_write(path, current)
    _prune_backups()
    return _backup_info(path)


def _prune_backups() -> None:
    backups = sorted(_backup_dir().glob("xray-config-*.json"), reverse=True)
    for path in backups[_MAX_BACKUPS:]:
        try:
            path.unlink()
        except OSError:
            pass


def _backup_info(path: Path) -> dict:
    stat = path.stat()
    return {
        "name": path.name,
        "created_at": datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat(),
        "size": stat.st_size,
    }


def list_core_config_backups() -> list[dict]:
    backup_dir = _backup_dir()
    if not backup_dir.is_dir():
        return []
    paths = [
        path
        for path in backup_dir.glob("xray-config-*.json")
        if _BACKUP_NAME_RE.match(path.name)
    ]
    return [_backup_info(path) for path in sorted(paths, reverse=True)]


def read_core_config_backup(name: str) -> dict:
    if not _BACKUP_NAME_RE.match(name):
        raise ValueError("Invalid backup name")
    path = _backup_dir() / name
    if not path.is_file():
        raise FileNotFoundError(name)
    with path.open("r", encoding="utf-8") as file:
        return commentjson.loads(file.read())


def write_core_config(payload: dict) -> None:
    payload = apply_xray_tuning_defaults(copy.deepcopy(payload))
    _atomic_write(_config_path(), payload)
