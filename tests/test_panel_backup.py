import importlib.util
import json
import sqlite3
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch


def load_panel_backup():
    config = types.ModuleType("config")
    config.BACKUP_DIR = ""
    config.BACKUP_RETENTION = 3
    config.GOOGLE_DRIVE_CLIENT_ID = ""
    config.GOOGLE_DRIVE_CLIENT_SECRET = ""
    config.GOOGLE_DRIVE_REDIRECT_URI = ""
    config.SQLALCHEMY_DATABASE_URL = "sqlite:////tmp/db.sqlite3"
    config.XRAY_JSON = "/tmp/xray_config.json"
    sys.modules["config"] = config
    sys.modules.setdefault("requests", types.ModuleType("requests"))
    path = (
        Path(__file__).resolve().parents[1]
        / "app"
        / "utils"
        / "panel_backup.py"
    )
    spec = importlib.util.spec_from_file_location("a2vpn_panel_backup", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


panel_backup = load_panel_backup()


class PanelBackupTests(unittest.TestCase):
    def test_create_and_extract_backup(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            db_path = root / "db.sqlite3"
            conn = sqlite3.connect(db_path)
            conn.execute("CREATE TABLE users (id INTEGER PRIMARY KEY)")
            conn.execute("CREATE TABLE admins (id INTEGER PRIMARY KEY)")
            conn.commit()
            conn.close()
            (root / "xray_config.json").write_text(
                json.dumps({"inbounds": [], "outbounds": []}), encoding="utf-8"
            )

            with patch.object(panel_backup, "BACKUP_DIR", str(root / "backups")), patch.object(
                panel_backup,
                "SQLALCHEMY_DATABASE_URL",
                f"sqlite:///{db_path}",
            ), patch.object(
                panel_backup, "XRAY_JSON", str(root / "xray_config.json")
            ):
                backup = panel_backup.create_backup()
                path = panel_backup.local_backup_path(backup["name"])
                extracted = root / "extracted"
                extracted.mkdir()
                manifest = panel_backup.extract_backup(path, extracted)

            self.assertEqual(manifest["app"], "A2vpn")
            self.assertTrue((extracted / "db.sqlite3").is_file())
            self.assertTrue((extracted / "xray_config.json").is_file())

    def test_prune_keeps_three_newest(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            names = [
                f"a2vpn-backup-202612{day:02d}-030000.zip" for day in range(24, 31)
            ]
            for name in names:
                (root / name).write_bytes(b"x")
            with patch.object(panel_backup, "BACKUP_DIR", str(root)), patch.object(
                panel_backup, "BACKUP_RETENTION", 3
            ):
                panel_backup._prune_local_backups()
                remaining = [b["name"] for b in panel_backup.list_local_backups()]
            self.assertEqual(remaining, names[-3:][::-1])

    def test_prune_keeps_all_when_at_or_below_retention(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            names = [
                f"a2vpn-backup-202612{day:02d}-030000.zip" for day in (28, 29, 30)
            ]
            for name in names:
                (root / name).write_bytes(b"x")
            with patch.object(panel_backup, "BACKUP_DIR", str(root)), patch.object(
                panel_backup, "BACKUP_RETENTION", 3
            ):
                panel_backup._prune_local_backups()
                remaining = [b["name"] for b in panel_backup.list_local_backups()]
            self.assertEqual(remaining, names[::-1])


if __name__ == "__main__":
    unittest.main()
