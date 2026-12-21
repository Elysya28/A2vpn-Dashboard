import hashlib
import json
import os
import re
import sqlite3
import tempfile
import threading
import zipfile
from datetime import datetime, timezone
from pathlib import Path


from config import (
    BACKUP_DIR,
    BACKUP_RETENTION,
    SQLALCHEMY_DATABASE_URL,
    XRAY_JSON,
)

BACKUP_NAME_RE = re.compile(r"^(?:a2vpn|bvpn)-backup-\d{8}-\d{6}(?:-\d+)?\.zip$")
_ALLOWED_MEMBERS = {
    "manifest.json",
    "db.sqlite3",
    "xray_config.json",
    "domain-manager.json",
    "domain-certificates.json",
    "ssh/banner.txt",
}
_lock = threading.Lock()


class BackupError(RuntimeError):
    pass


def data_dir() -> Path:
    return Path(XRAY_JSON).resolve().parent


def backup_dir() -> Path:
    path = Path(BACKUP_DIR) if BACKUP_DIR else data_dir() / "backups" / "panel"
    path.mkdir(parents=True, exist_ok=True)
    return path


def database_path() -> Path:
    url = SQLALCHEMY_DATABASE_URL
    if not url.startswith("sqlite:///"):
        raise BackupError("Panel backup currently supports SQLite only")
    return Path(url.removeprefix("sqlite:///"))


def _info(path: Path) -> dict:
    stat = path.stat()
    return {
        "name": path.name,
        "created_at": datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat(),
        "size": stat.st_size,
    }


def list_local_backups() -> list[dict]:
    paths = [
        path
        for path in backup_dir().glob("*-backup-*.zip")
        if BACKUP_NAME_RE.match(path.name)
    ]
    return [_info(path) for path in sorted(paths, reverse=True)]


def _prune_local_backups() -> None:
    retention = max(1, BACKUP_RETENTION)
    paths = sorted(
        (
            path
            for path in backup_dir().glob("*-backup-*.zip")
            if BACKUP_NAME_RE.match(path.name)
        ),
        reverse=True,
    )
    for path in paths[retention:]:
        try:
            path.unlink()
        except OSError:
            pass


def _sqlite_snapshot(source: Path, destination: Path) -> None:
    source_conn = sqlite3.connect(f"file:{source}?mode=ro", uri=True)
    destination_conn = sqlite3.connect(destination)
    try:
        source_conn.backup(destination_conn)
    finally:
        destination_conn.close()
        source_conn.close()


def create_backup() -> dict:
    with _lock:
        directory = backup_dir()
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        path = directory / f"a2vpn-backup-{stamp}.zip"
        counter = 1
        while path.exists():
            counter += 1
            path = directory / f"a2vpn-backup-{stamp}-{counter}.zip"

        with tempfile.TemporaryDirectory(dir=directory) as temp:
            temp_dir = Path(temp)
            db_snapshot = temp_dir / "db.sqlite3"
            _sqlite_snapshot(database_path(), db_snapshot)

            members: dict[str, Path] = {"db.sqlite3": db_snapshot}
            optional = {
                "xray_config.json": Path(XRAY_JSON),
                "domain-manager.json": data_dir() / "domain-manager.json",
                "domain-certificates.json": data_dir() / "domain-certificates.json",
                "ssh/banner.txt": data_dir() / "ssh" / "banner.txt",
            }
            for name, source in optional.items():
                if source.is_file():
                    members[name] = source

            manifest = {
                "app": "A2vpn",
                "format": 1,
                "created_at": datetime.now(timezone.utc).isoformat(),
                "files": {},
            }
            for name, source in members.items():
                manifest["files"][name] = hashlib.sha256(source.read_bytes()).hexdigest()

            temp_zip = temp_dir / "backup.zip"
            with zipfile.ZipFile(temp_zip, "w", compression=zipfile.ZIP_DEFLATED) as archive:
                archive.writestr("manifest.json", json.dumps(manifest, indent=2))
                for name, source in members.items():
                    archive.write(source, name)
            os.replace(temp_zip, path)
            os.chmod(path, 0o600)

        _prune_local_backups()
        return _info(path)


def local_backup_path(name: str) -> Path:
    if not BACKUP_NAME_RE.match(name):
        raise BackupError("Invalid backup name")
    path = backup_dir() / name
    if not path.is_file():
        raise BackupError("Backup not found")
    return path


def delete_local_backup(name: str) -> None:
    local_backup_path(name).unlink()


def extract_backup(path: Path, destination: Path) -> dict:
    try:
        with zipfile.ZipFile(path) as archive:
            names = set(archive.namelist())
            if not names.issubset(_ALLOWED_MEMBERS):
                raise BackupError("Backup contains unsupported files")
            if "manifest.json" not in names or "db.sqlite3" not in names:
                raise BackupError("Backup is incomplete")
            manifest = json.loads(archive.read("manifest.json"))
            if manifest.get("app") not in ("A2vpn", "Bvpn") or manifest.get("format") != 1:
                raise BackupError("Unsupported backup format")
            for name in names:
                target = destination / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(archive.read(name))
    except (zipfile.BadZipFile, json.JSONDecodeError, KeyError) as err:
        raise BackupError("Invalid backup file") from err

    for name, expected in (manifest.get("files") or {}).items():
        target = destination / name
        if not target.is_file():
            raise BackupError(f"Backup file missing: {name}")
        actual = hashlib.sha256(target.read_bytes()).hexdigest()
        if actual != expected:
            raise BackupError(f"Backup checksum mismatch: {name}")

    conn = sqlite3.connect(f"file:{destination / 'db.sqlite3'}?mode=ro", uri=True)
    try:
        integrity = conn.execute("PRAGMA integrity_check").fetchone()[0]
        tables = {
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            )
        }
    finally:
        conn.close()
    if integrity != "ok" or not {"users", "admins"}.issubset(tables):
        raise BackupError("Backup database is invalid")
    return manifest


