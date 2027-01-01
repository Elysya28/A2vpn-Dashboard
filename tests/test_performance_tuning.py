import importlib.util
import json
import sqlite3
import sys
import types
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def _load_db_base_module():
    saved = dict(sys.modules)
    try:
        listeners = []

        def fake_create_engine(url, **kwargs):
            return types.SimpleNamespace(url=url, kwargs=kwargs)

        def fake_listens_for(target, identifier):
            def decorator(fn):
                listeners.append((target, identifier, fn))
                return fn

            return decorator

        sqlalchemy_mod = types.ModuleType("sqlalchemy")
        sqlalchemy_mod.create_engine = fake_create_engine
        sqlalchemy_mod.event = types.SimpleNamespace(listens_for=fake_listens_for)

        sqlalchemy_orm = types.ModuleType("sqlalchemy.orm")
        sqlalchemy_orm.sessionmaker = lambda **kwargs: kwargs
        sqlalchemy_orm.DeclarativeBase = type("DeclarativeBase", (), {})

        config_mod = types.ModuleType("config")
        config_mod.SQLALCHEMY_DATABASE_URL = "sqlite:///:memory:"
        config_mod.SQLALCHEMY_POOL_SIZE = 5
        config_mod.SQLIALCHEMY_MAX_OVERFLOW = 10

        sys.modules.update(
            {
                "sqlalchemy": sqlalchemy_mod,
                "sqlalchemy.orm": sqlalchemy_orm,
                "config": config_mod,
            }
        )
        spec = importlib.util.spec_from_file_location("test_db_base_mod", ROOT / "app" / "db" / "base.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod, listeners
    finally:
        sys.modules.clear()
        sys.modules.update(saved)


def _load_xray_config_cls():
    saved = dict(sys.modules)
    try:
        commentjson_mod = types.ModuleType("commentjson")
        commentjson_mod.loads = json.loads

        sqlalchemy_mod = types.ModuleType("sqlalchemy")
        sqlalchemy_mod.func = object()

        app_pkg = types.ModuleType("app")
        app_pkg.__path__ = []
        app_db = types.ModuleType("app.db")
        app_db.GetDB = object
        app_db_models = types.ModuleType("app.db.models")

        class _ProxyTypes:
            _value2member_map_ = {"vless": "vless", "vmess": "vmess", "trojan": "trojan"}
            SSH = types.SimpleNamespace(value="ssh")

        app_models = types.ModuleType("app.models")
        app_models_proxy = types.ModuleType("app.models.proxy")
        app_models_proxy.ProxyTypes = _ProxyTypes
        app_models_proxy.SSH_INBOUND_TAG = "SSH"
        app_models_user = types.ModuleType("app.models.user")
        app_models_user.UserStatus = object

        app_utils = types.ModuleType("app.utils")
        app_utils.__path__ = []
        tuning_spec = importlib.util.spec_from_file_location(
            "app.utils.xray_tuning", ROOT / "app" / "utils" / "xray_tuning.py"
        )
        app_utils_tuning = importlib.util.module_from_spec(tuning_spec)
        tuning_spec.loader.exec_module(app_utils_tuning)
        app_utils_crypto = types.ModuleType("app.utils.crypto")
        app_utils_crypto.get_cert_SANs = lambda cert: []

        config_mod = types.ModuleType("config")
        config_mod.DEBUG = False
        config_mod.XRAY_EXCLUDE_INBOUND_TAGS = []
        config_mod.XRAY_FALLBACKS_INBOUND_TAG = ""

        sys.modules.update(
            {
                "commentjson": commentjson_mod,
                "sqlalchemy": sqlalchemy_mod,
                "app": app_pkg,
                "app.db": app_db,
                "app.db.models": app_db_models,
                "app.models": app_models,
                "app.models.proxy": app_models_proxy,
                "app.models.user": app_models_user,
                "app.utils": app_utils,
                "app.utils.crypto": app_utils_crypto,
                "app.utils.xray_tuning": app_utils_tuning,
                "config": config_mod,
            }
        )
        spec = importlib.util.spec_from_file_location("test_xray_config_mod", ROOT / "app" / "xray" / "config.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod.XRayConfig
    finally:
        sys.modules.clear()
        sys.modules.update(saved)


class PerformanceTuningTests(unittest.TestCase):
    def test_sqlite_connect_hook_applies_wal_and_cache_pragmas(self):
        db_base, listeners = _load_db_base_module()
        self.assertTrue(db_base.IS_SQLITE)
        self.assertEqual(db_base.engine.kwargs["connect_args"]["timeout"], 30)
        self.assertEqual(len(listeners), 1)
        _, event_name, fn = listeners[0]
        self.assertEqual(event_name, "connect")

        conn = sqlite3.connect(":memory:")
        try:
            fn(conn, None)
            busy = conn.execute("PRAGMA busy_timeout;").fetchone()[0]
            cache_size = conn.execute("PRAGMA cache_size;").fetchone()[0]
            temp_store = conn.execute("PRAGMA temp_store;").fetchone()[0]
            self.assertEqual(busy, 5000)
            self.assertEqual(cache_size, -16000)
            self.assertEqual(temp_store, 2)
        finally:
            conn.close()

    def test_xray_config_injects_low_latency_defaults_without_overriding(self):
        XRayConfig = _load_xray_config_cls()
        raw = {
            "policy": {"levels": {"0": {"connIdle": 600}}},
            "inbounds": [
                {
                    "tag": "VLESS-WS",
                    "listen": "127.0.0.1",
                    "port": 10001,
                    "protocol": "vless",
                    "settings": {"clients": []},
                    "streamSettings": {
                        "network": "ws",
                        "wsSettings": {"path": "/vless"},
                        "sockopt": {"tcpKeepAliveInterval": 45},
                    },
                }
            ],
            "outbounds": [
                {"protocol": "freedom", "tag": "DIRECT"},
                {"protocol": "blackhole", "tag": "BLOCK"},
            ],
        }
        cfg = XRayConfig(raw)
        ws_sockopt = cfg.get_inbound("VLESS-WS")["streamSettings"]["sockopt"]
        self.assertTrue(ws_sockopt["tcpNoDelay"])
        self.assertEqual(ws_sockopt["tcpKeepAliveInterval"], 45)
        self.assertEqual(ws_sockopt["trustedXForwardedFor"], ["X-Forwarded-For"])

        direct = next(o for o in cfg["outbounds"] if o["tag"] == "DIRECT")
        self.assertTrue(direct["streamSettings"]["sockopt"]["tcpNoDelay"])
        self.assertEqual(direct["streamSettings"]["sockopt"]["tcpKeepAliveInterval"], 15)

        # Path bawaan lama Trojan dimigrasi, path kustom dibiarkan.
        trojan_cfg = XRayConfig(
            {
                "inbounds": [
                    {
                        "tag": "TROJAN-WS",
                        "listen": "127.0.0.1",
                        "port": 10003,
                        "protocol": "trojan",
                        "settings": {"clients": []},
                        "streamSettings": {
                            "network": "ws",
                            "wsSettings": {"path": "/trojan"},
                        },
                    },
                    {
                        "tag": "TROJAN-CUSTOM",
                        "listen": "127.0.0.1",
                        "port": 10004,
                        "protocol": "trojan",
                        "settings": {"clients": []},
                        "streamSettings": {
                            "network": "ws",
                            "wsSettings": {"path": "/custom"},
                        },
                    },
                ],
                "outbounds": [{"protocol": "freedom", "tag": "DIRECT"}],
            }
        )
        self.assertEqual(
            trojan_cfg.get_inbound("TROJAN-WS")["streamSettings"]["wsSettings"]["path"],
            "/trojanws",
        )
        self.assertEqual(
            trojan_cfg.get_inbound("TROJAN-CUSTOM")["streamSettings"]["wsSettings"]["path"],
            "/custom",
        )

        level0 = cfg["policy"]["levels"]["0"]
        self.assertEqual(level0["connIdle"], 600)
        self.assertEqual(level0["handshake"], 8)
        self.assertEqual(level0["bufferSize"], 512)
        self.assertEqual(
            cfg["dns"],
            {"servers": ["1.1.1.1", "8.8.8.8"], "queryStrategy": "UseIP"},
        )


if __name__ == "__main__":
    unittest.main()
