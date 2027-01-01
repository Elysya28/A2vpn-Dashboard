"""Default tuning Xray A2vpn.

Nilai yang sama dengan tuning yang terpasang permanen di VPS AWS sejak
2026-12-30 dan dinilai lebih responsif/stabil untuk client seluler:
handshake lebih longgar, buffer per koneksi, DNS cepat, dan keepalive
lebih rapat. Semua memakai setdefault, jadi nilai eksplisit yang diatur
admin lewat Core Config tidak ditimpa.
"""

_LOOPBACK_LISTENS = ("127.0.0.1", "::1", "localhost")
TROJAN_WS_TAG = "TROJAN-WS"
TROJAN_WS_PATH = "/trojanws"
LEGACY_TROJAN_WS_PATH = "/trojan"
_TUNNEL_NETWORKS = ("ws", "xhttp", "httpupgrade", "grpc", "http")


def apply_xray_tuning_defaults(config: dict) -> dict:
    """Isi default tuning Xray yang belum ada; kembalikan config yang sama."""
    if not isinstance(config, dict):
        return config

    policy = config.setdefault("policy", {})
    if isinstance(policy, dict):
        levels = policy.setdefault("levels", {})
        if isinstance(levels, dict):
            level0 = levels.setdefault("0", {})
            if isinstance(level0, dict):
                level0.setdefault("handshake", 8)
                level0.setdefault("connIdle", 300)
                level0.setdefault("uplinkOnly", 2)
                level0.setdefault("downlinkOnly", 5)
                level0.setdefault("bufferSize", 512)

    config.setdefault(
        "dns",
        {"servers": ["1.1.1.1", "8.8.8.8"], "queryStrategy": "UseIP"},
    )

    for inbound in config.get("inbounds") or []:
        if not isinstance(inbound, dict):
            continue
        stream = inbound.get("streamSettings")
        if not isinstance(stream, dict):
            continue
        # Path bawaan Trojan berubah /trojan -> /trojanws. Migrasi hanya
        # nilai lama persis pada inbound bawaan; path kustom admin lain
        # tidak disentuh. Ini membuat restore backup lama, edit Core
        # Config, dan perubahan domain tidak mengembalikan path lama.
        if (
            inbound.get("tag") == TROJAN_WS_TAG
            and inbound.get("protocol") in (None, "trojan")
            and stream.get("network") == "ws"
        ):
            ws_settings = stream.get("wsSettings")
            if isinstance(ws_settings, dict) and (
                ws_settings.get("path") == LEGACY_TROJAN_WS_PATH
            ):
                ws_settings["path"] = TROJAN_WS_PATH
        if inbound.get("listen") not in _LOOPBACK_LISTENS:
            continue
        if stream.get("network") not in _TUNNEL_NETWORKS:
            continue
        sockopt = stream.setdefault("sockopt", {})
        if isinstance(sockopt, dict):
            sockopt.setdefault("tcpNoDelay", True)
            sockopt.setdefault("tcpKeepAliveInterval", 15)

    for outbound in config.get("outbounds") or []:
        if not isinstance(outbound, dict):
            continue
        if outbound.get("protocol") != "freedom":
            continue
        stream = outbound.setdefault("streamSettings", {})
        if isinstance(stream, dict):
            sockopt = stream.setdefault("sockopt", {})
            if isinstance(sockopt, dict):
                sockopt.setdefault("tcpNoDelay", True)
                sockopt.setdefault("tcpKeepAliveInterval", 15)

    return config
