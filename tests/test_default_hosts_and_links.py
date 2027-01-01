import base64
import importlib.util
import json
import sys
import types
import unittest
from enum import Enum
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]


def _load_crud_with_stubs():
    class ProxyHostSecurity(str, Enum):
        inbound_default = "inbound_default"
        none = "none"
        tls = "tls"

    class FakeProxyInbound:
        def __init__(self, tag: str):
            self.tag = tag

    class _ExprCol:
        def __init__(self, name: str):
            self.name = name

        def __eq__(self, other):
            return (self.name, other)

    class FakeProxyHost:
        inbound_tag = _ExprCol("inbound_tag")

        def __init__(self, **kwargs):
            self.remark = kwargs.get("remark", "")
            self.address = kwargs.get("address", "")
            self.port = kwargs.get("port")
            self.path = kwargs.get("path")
            self.sni = kwargs.get("sni")
            self.host = kwargs.get("host")
            self.security = kwargs.get("security", ProxyHostSecurity.inbound_default)
            self.inbound = kwargs.get("inbound")
            self.inbound_tag = kwargs.get("inbound_tag") or (
                self.inbound.tag if self.inbound else None
            )

    def _make_stub_mod(name: str):
        mod = types.ModuleType(name)
        return mod

    saved = dict(sys.modules)
    try:
        sqlalchemy_mod = _make_stub_mod("sqlalchemy")
        sqlalchemy_mod.and_ = sqlalchemy_mod.delete = sqlalchemy_mod.func = sqlalchemy_mod.or_ = lambda *a, **kw: None
        sqlalchemy_orm = _make_stub_mod("sqlalchemy.orm")
        sqlalchemy_orm.Query = sqlalchemy_orm.Session = sqlalchemy_orm.joinedload = object
        sqlalchemy_sql = _make_stub_mod("sqlalchemy.sql")
        sqlalchemy_sql_funcs = _make_stub_mod("sqlalchemy.sql.functions")
        sqlalchemy_sql_funcs.coalesce = lambda *a, **kw: None

        config_mod = _make_stub_mod("config")
        config_mod.DOMAIN_EXTRA_DOMAINS = ""
        config_mod.DOMAIN_MANAGER_STATE_FILE = "/nonexistent-domain-manager.json"
        config_mod.DOMAIN_PANEL_DOMAIN = "vpn.example.com"
        config_mod.XRAY_SUBSCRIPTION_URL_PREFIX = ""
        config_mod.NOTIFY_DAYS_LEFT = [3]
        config_mod.NOTIFY_REACHED_USAGE_PERCENT = [90]
        config_mod.USERS_AUTODELETE_DAYS = -1

        app_pkg = _make_stub_mod("app")
        app_pkg.__path__ = []
        app_db_pkg = _make_stub_mod("app.db")
        class _DummyCol:
            def __getattr__(self, _):
                return self

            def __call__(self, *a, **kw):
                return self

            def __neg__(self):
                return self

        class _DummyModel:
            def __getattr__(self, _):
                return _DummyCol()

        app_db_models = _make_stub_mod("app.db.models")
        for attr in [
            "JWT",
            "TLS",
            "Admin",
            "AdminUsageLogs",
            "NextPlan",
            "Node",
            "NodeUsage",
            "NodeUserUsage",
            "NotificationReminder",
            "Proxy",
            "ProxyTypes",
            "System",
            "User",
            "UserTemplate",
            "UserUsageResetLogs",
        ]:
            setattr(app_db_models, attr, _DummyModel())
        app_db_models.ProxyHost = FakeProxyHost
        app_db_models.ProxyInbound = FakeProxyInbound

        app_models = _make_stub_mod("app.models")
        app_models_admin = _make_stub_mod("app.models.admin")
        app_models_admin.AdminCreate = app_models_admin.AdminModify = app_models_admin.AdminPartialModify = object
        app_models_node = _make_stub_mod("app.models.node")
        app_models_node.NodeCreate = app_models_node.NodeModify = app_models_node.NodeStatus = app_models_node.NodeUsageResponse = object
        app_models_proxy = _make_stub_mod("app.models.proxy")
        app_models_proxy.SSH_INBOUND_TAG = "SSH"
        app_models_proxy.ProxyHost = object
        app_models_proxy.ProxyHostSecurity = ProxyHostSecurity
        app_models_user = _make_stub_mod("app.models.user")
        for attr in [
            "ReminderType",
            "UserCreate",
            "UserDataLimitResetStrategy",
            "UserModify",
            "UserResponse",
            "UserStatus",
            "UserUsageResponse",
        ]:
            setattr(app_models_user, attr, object)
        app_models_tpl = _make_stub_mod("app.models.user_template")
        app_models_tpl.UserTemplateCreate = app_models_tpl.UserTemplateModify = object

        app_utils = _make_stub_mod("app.utils")
        app_utils_helpers = _make_stub_mod("app.utils.helpers")
        app_utils_helpers.calculate_expiration_days = lambda *a, **kw: 0
        app_utils_helpers.calculate_usage_percent = lambda *a, **kw: 0
        app_utils_ssh = _make_stub_mod("app.utils.ssh_service")
        app_utils_ssh.has_ssh_proxy = lambda *a, **kw: False
        app_utils_ssh.kick_ssh_user = lambda *a, **kw: None
        app_utils_ssh.prepare_ssh_settings = lambda *a, **kw: {}

        sys.modules.update({
            "sqlalchemy": sqlalchemy_mod,
            "sqlalchemy.orm": sqlalchemy_orm,
            "sqlalchemy.sql": sqlalchemy_sql,
            "sqlalchemy.sql.functions": sqlalchemy_sql_funcs,
            "config": config_mod,
            "app": app_pkg,
            "app.db": app_db_pkg,
            "app.db.models": app_db_models,
            "app.models": app_models,
            "app.models.admin": app_models_admin,
            "app.models.node": app_models_node,
            "app.models.proxy": app_models_proxy,
            "app.models.user": app_models_user,
            "app.models.user_template": app_models_tpl,
            "app.utils": app_utils,
            "app.utils.helpers": app_utils_helpers,
            "app.utils.ssh_service": app_utils_ssh,
        })

        spec = importlib.util.spec_from_file_location("test_crud_mod", ROOT / "app" / "db" / "crud.py")
        crud_mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(crud_mod)
        return crud_mod, FakeProxyInbound, FakeProxyHost, ProxyHostSecurity
    finally:
        sys.modules.clear()
        sys.modules.update(saved)


def _load_bot_helpers_parse_fn():
    saved = dict(sys.modules)
    try:
        dummy_names = [
            "qrcode",
            "telebot",
            "telebot.types",
            "telebot.apihelper",
            "app",
            "app.db",
            "app.db.models",
            "app.models",
            "app.models.user",
            "app.telegram",
            "app.telegram.utils",
            "app.telegram.utils.keyboard",
            "app.telegram.utils.shared",
            "app.utils",
            "app.utils.core_config",
            "app.utils.domain_certificates",
            "app.utils.domain_manager",
            "app.utils.panel_backup",
            "app.utils.ssh_service",
            "app.utils.system",
            "app.utils.telegram_settings",
        ]
        for name in dummy_names:
            mod = types.ModuleType(name)
            sys.modules[name] = mod
        sys.modules["telebot"].types = sys.modules["telebot.types"]
        sys.modules["telebot.types"].InlineKeyboardMarkup = object
        sys.modules["telebot.types"].InlineKeyboardButton = object
        sys.modules["telebot.apihelper"].ApiTelegramException = Exception
        sys.modules["app"].xray = object()
        sys.modules["app.db"].GetDB = object
        sys.modules["app.db"].crud = object
        for attr in ["Admin", "CFWorkerAccount", "SSHPayloadPreset", "UserGroup", "UserStatus"]:
            setattr(sys.modules["app.db.models"], attr, object)
        sys.modules["app.models.user"].UserResponse = object
        sys.modules["app.telegram.utils.keyboard"].BotKeyboard = object
        sys.modules["app.telegram.utils.keyboard"].chunk_list = lambda x, n: [x]
        for attr in ["format_uptime", "full_subscription_url", "get_user_info_text", "statuses", "user_presence"]:
            setattr(sys.modules["app.telegram.utils.shared"], attr, object)
        sys.modules["app.utils.core_config"].list_core_config_backups = object
        sys.modules["app.utils.core_config"].read_core_config = object
        sys.modules["app.utils.domain_certificates"].domain_status = object
        sys.modules["app.utils.domain_manager"].manager_status = object
        sys.modules["app.utils.panel_backup"].list_local_backups = object
        sys.modules["app.utils.ssh_service"].fetch_ssh_server_status = object
        sys.modules["app.utils.system"].readable_size = object
        sys.modules["app.utils.telegram_settings"].telegram_status = object

        spec = importlib.util.spec_from_file_location(
            "test_bot_helpers_mod", ROOT / "app" / "telegram" / "handlers" / "bot_helpers.py"
        )
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod.parse_proxy_link_info
    finally:
        sys.modules.clear()
        sys.modules.update(saved)


class _FakeQuery:
    def __init__(self, rows):
        self._rows = list(rows)

    def filter(self, *args, **kwargs):
        filtered = self._rows
        for arg in args:
            if isinstance(arg, tuple) and len(arg) == 2:
                attr, val = arg
                filtered = [r for r in filtered if getattr(r, attr, None) == val]
        return _FakeQuery(filtered)

    def all(self):
        return list(self._rows)


class _FakeDB:
    def __init__(self, inbounds, hosts_by_tag):
        self.inbounds = inbounds
        self.hosts_by_tag = hosts_by_tag
        self.committed = False

    def add(self, obj):
        self.hosts_by_tag.setdefault(obj.inbound_tag, []).append(obj)

    def add_all(self, objs):
        for obj in objs:
            self.add(obj)

    def delete(self, obj):
        lst = self.hosts_by_tag.get(obj.inbound_tag, [])
        if obj in lst:
            lst.remove(obj)

    def flush(self):
        pass

    def commit(self):
        self.committed = True

    def query(self, model):
        if model.__name__ == "FakeProxyInbound":
            return _FakeQuery(self.inbounds)
        all_hosts = []
        for items in self.hosts_by_tag.values():
            all_hosts.extend(items)
        return _FakeQuery(all_hosts)


crud_mod, FakeProxyInbound, FakeProxyHost, ProxyHostSecurity = _load_crud_with_stubs()
parse_proxy_link_info = _load_bot_helpers_parse_fn()


class DefaultHostsAndLinksTests(unittest.TestCase):
    def test_add_default_host_creates_tls_443_and_ntls_80_for_domain(self):
        inbound = FakeProxyInbound("TROJAN-WS")
        db = _FakeDB([inbound], {})
        with patch.object(crud_mod, "resolve_default_inbound_domain", return_value="tes.josipr.my.id"):
            crud_mod.add_default_host(db, inbound)

        hosts = db.hosts_by_tag["TROJAN-WS"]
        self.assertEqual(len(hosts), 2)
        by_port = {h.port: h for h in hosts}
        self.assertEqual(by_port[443].address, "tes.josipr.my.id")
        self.assertEqual(by_port[443].security, ProxyHostSecurity.tls)
        self.assertEqual(by_port[443].sni, "tes.josipr.my.id")
        self.assertEqual(by_port[443].host, "tes.josipr.my.id")
        self.assertEqual(by_port[443].path, "/trojanws")
        self.assertEqual(by_port[80].path, "/trojanws")

        self.assertEqual(by_port[80].address, "tes.josipr.my.id")
        self.assertEqual(by_port[80].security, ProxyHostSecurity.none)
        self.assertEqual(by_port[80].host, "tes.josipr.my.id")

    def test_sync_legacy_default_hosts_upgrades_marz_server_ip(self):
        tr = FakeProxyInbound("TROJAN-WS")
        legacy = FakeProxyHost(
            remark="🚀 Marz ({USERNAME}) [{PROTOCOL} - {TRANSPORT}]",
            address="{SERVER_IP}",
            inbound=tr,
        )
        db = _FakeDB([tr], {"TROJAN-WS": [legacy]})

        with patch.object(crud_mod, "resolve_default_inbound_domain", return_value="tes.josipr.my.id"):
            changed = crud_mod.sync_legacy_default_hosts(db)

        self.assertTrue(changed)
        tr_hosts = sorted(db.hosts_by_tag["TROJAN-WS"], key=lambda h: h.port or 0)
        self.assertEqual(
            [(h.port, h.address, h.security) for h in tr_hosts],
            [
                (80, "tes.josipr.my.id", ProxyHostSecurity.none),
                (443, "tes.josipr.my.id", ProxyHostSecurity.tls),
            ],
        )

    def test_migrate_legacy_trojan_host_paths(self):
        tr = FakeProxyInbound("TROJAN-WS")
        legacy = FakeProxyHost(address="tes.josipr.my.id", port=443, path="/trojan", inbound=tr)
        empty = FakeProxyHost(address="tes.josipr.my.id", port=80, path=None, inbound=tr)
        custom = FakeProxyHost(address="tes.josipr.my.id", port=8443, path="/custom", inbound=tr)
        db = _FakeDB([tr], {"TROJAN-WS": [legacy, empty, custom]})
        self.assertTrue(crud_mod.migrate_legacy_trojan_host_paths(db))
        self.assertEqual(legacy.path, "/trojanws")
        self.assertIsNone(empty.path)
        self.assertEqual(custom.path, "/custom")
        self.assertFalse(crud_mod.migrate_legacy_trojan_host_paths(db))

    def test_parse_proxy_link_info_identifies_tls_443_and_ntls_80(self):
        tls_link = "trojan://pass@tes.josipr.my.id:443?security=tls&type=ws&path=%2Ftrojanws&host=tes.josipr.my.id&sni=tes.josipr.my.id#aretha"
        ntls_link = "trojan://pass@tes.josipr.my.id:80?security=none&type=ws&path=%2Ftrojanws&host=tes.josipr.my.id#aretha"
        vmess_payload = base64.b64encode(
            json.dumps({
                "add": "tes.josipr.my.id",
                "port": 80,
                "net": "ws",
                "tls": "none",
                "ps": "aretha NTLS",
            }).encode("utf-8")
        ).decode()
        vmess_ntls = f"vmess://{vmess_payload}"

        self.assertEqual(parse_proxy_link_info(tls_link)["mode"], "TLS")
        self.assertEqual(parse_proxy_link_info(tls_link)["port"], "443")
        self.assertEqual(parse_proxy_link_info(ntls_link)["mode"], "NTLS")
        self.assertEqual(parse_proxy_link_info(ntls_link)["port"], "80")
        self.assertEqual(parse_proxy_link_info(vmess_ntls)["mode"], "NTLS")
        self.assertEqual(parse_proxy_link_info(vmess_ntls)["port"], "80")


if __name__ == "__main__":
    unittest.main()
