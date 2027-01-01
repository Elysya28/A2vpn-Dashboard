import importlib.util
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch


def load_core_config():
    config = types.ModuleType("config")
    config.XRAY_JSON = "xray_config.json"
    sys.modules["config"] = config
    sys.modules["commentjson"] = json
    root = Path(__file__).resolve().parents[1]
    app_pkg = types.ModuleType("app")
    app_pkg.__path__ = []
    utils_pkg = types.ModuleType("app.utils")
    utils_pkg.__path__ = []
    tuning_spec = importlib.util.spec_from_file_location(
        "app.utils.xray_tuning", root / "app" / "utils" / "xray_tuning.py"
    )
    tuning_mod = importlib.util.module_from_spec(tuning_spec)
    tuning_spec.loader.exec_module(tuning_mod)
    sys.modules["app"] = app_pkg
    sys.modules["app.utils"] = utils_pkg
    sys.modules["app.utils.xray_tuning"] = tuning_mod
    path = (
        Path(__file__).resolve().parents[1]
        / "app"
        / "utils"
        / "core_config.py"
    )
    spec = importlib.util.spec_from_file_location("a2vpn_core_config", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


core_config = load_core_config()


class CoreConfigBackupTests(unittest.TestCase):
    def test_backup_list_and_read(self):
        with tempfile.TemporaryDirectory() as temp:
            config_path = Path(temp) / "xray_config.json"
            config_path.write_text(
                json.dumps({"inbounds": [], "outbounds": []}), encoding="utf-8"
            )
            with patch.object(core_config, "XRAY_JSON", str(config_path)):
                backup = core_config.create_core_config_backup()
                backups = core_config.list_core_config_backups()
                restored = core_config.read_core_config_backup(backup["name"])

            self.assertEqual(backups[0]["name"], backup["name"])
            self.assertEqual(restored, {"inbounds": [], "outbounds": []})

    def test_rejects_unsafe_backup_name(self):
        with self.assertRaises(ValueError):
            core_config.read_core_config_backup("../db.sqlite3")


if __name__ == "__main__":
    unittest.main()
