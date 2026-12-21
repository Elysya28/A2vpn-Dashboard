from typing import Dict, List, Optional

from pydantic import BaseModel, Field


class SSHSession(BaseModel):
    id: int
    username: str
    remote_addr: str = ""
    connected_at: Optional[str] = None
    max_ip: int = 1


class SSHUserSessions(BaseModel):
    username: str
    total: int
    pending_bytes: int = 0
    sessions: List[SSHSession] = []


class SSHBlockedIP(BaseModel):
    ip: str
    blocked_until: Optional[str] = None
    remaining_seconds: int = 0


class SSHAuthStatus(BaseModel):
    max_failed_per_minute: int = 5
    window_seconds: int = 60
    block_seconds: int = 600
    blocked: List[SSHBlockedIP] = []


class SSHSessionsStatus(BaseModel):
    total: int = 0
    users: List[SSHUserSessions] = []


class SSHCooldownUser(BaseModel):
    username: str
    ips: List[str] = []
    cooldown_until: Optional[str] = None
    remaining_seconds: int = 0


class SSHCooldownStatus(BaseModel):
    cooldown_seconds: int = 120
    count: int = 0
    users: List[SSHCooldownUser] = []


class SSHServerStatus(BaseModel):
    online: bool
    status: str
    started_at: Optional[str] = None
    uptime_seconds: int = 0
    listeners: Dict[str, str] = {}
    auth: SSHAuthStatus = Field(default_factory=SSHAuthStatus)
    banner: str = ""
    sessions: SSHSessionsStatus = Field(default_factory=SSHSessionsStatus)
    cooldown: SSHCooldownStatus = Field(default_factory=SSHCooldownStatus)
    error: Optional[str] = None


class SSHBannerUpdate(BaseModel):
    banner: str = Field(default="", max_length=4096)


class SSHKickRequest(BaseModel):
    username: str = Field(min_length=1, max_length=128)


class SSHUnblockRequest(BaseModel):
    username: Optional[str] = Field(default=None, min_length=1, max_length=128)
    ip: Optional[str] = Field(default=None, min_length=1, max_length=128)


class XrayUnblockRequest(BaseModel):
    user_id: Optional[int] = None
    username: Optional[str] = Field(default=None, min_length=1, max_length=128)


class XrayHostSummary(BaseModel):
    remark: str
    address: str
    port: Optional[int] = None
    security: str = "inbound_default"
    path: Optional[str] = None
    sni: Optional[str] = None
    is_disabled: bool = False


class XrayInboundStatus(BaseModel):
    tag: str
    protocol: str
    listen: str = ""
    port: Optional[int] = None
    network: str = "tcp"
    tls: str = "none"
    path: str = ""
    reachable: bool = False
    latency_ms: Optional[int] = None
    error: Optional[str] = None
    hosts: List[XrayHostSummary] = []


class XrayOnlineIPSession(BaseModel):
    ip: str
    last_seen: Optional[str] = None


class XrayOnlineUser(BaseModel):
    user_id: int
    username: str = ""
    ips: List[str] = []
    ip_sessions: List[XrayOnlineIPSession] = []
    ip_count: int = 0
    max_ip: Optional[int] = None
    cooldown_remaining_seconds: int = 0


class XrayNodeSummary(BaseModel):
    id: int
    name: str
    address: str
    port: int
    status: str
    xray_version: Optional[str] = None
    message: Optional[str] = None


class XrayServerStatus(BaseModel):
    online: bool
    version: Optional[str] = None
    restarting: bool = False
    inbounds: List[XrayInboundStatus] = []
    online_users: List[XrayOnlineUser] = []
    online_user_count: int = 0
    online_ip_count: int = 0
    cooldown_user_count: int = 0
    dns_servers: List[str] = []
    routing_domain_strategy: Optional[str] = None
    routing_rule_count: int = 0
    outbounds: List[Dict[str, str]] = []
    nodes: List[XrayNodeSummary] = []


class DomainCertificateStatus(BaseModel):
    domain: str
    roles: List[str] = []
    sources: List[str] = []
    dns_addresses: List[str] = []
    certificate_status: str = "error"
    issuer: Optional[str] = None
    not_before: Optional[str] = None
    not_after: Optional[str] = None
    days_remaining: Optional[int] = None
    certificate_domains: List[str] = []
    renewal_due: bool = True
    error: Optional[str] = None


class CertificateManagerStatus(BaseModel):
    available: bool = False
    provider: str = "Nginx + Certbot"
    error: Optional[str] = None


class DomainCertificatesStatus(BaseModel):
    domains: List[DomainCertificateStatus] = []
    auto_renew: bool = True
    renew_before_days: int = 35
    last_check_at: Optional[str] = None
    last_renew_at: Optional[str] = None
    last_result: Optional[str] = None
    next_auto_check_at: Optional[str] = None
    certificate_manager: CertificateManagerStatus = Field(
        default_factory=CertificateManagerStatus
    )


class DomainRenewRequest(BaseModel):
    domain: Optional[str] = Field(default=None, min_length=1, max_length=253)


class DomainRenewResult(BaseModel):
    domain: str
    status: str
    message: str
    not_after: Optional[str] = None


class DomainRenewResponse(BaseModel):
    results: List[DomainRenewResult] = []
    checked_at: Optional[str] = None
    auto_renew: bool = True


class DomainAutoRenewUpdate(BaseModel):
    enabled: bool


class DomainManagerInbound(BaseModel):
    tag: str
    protocol: str
    network: str = "tcp"
    tls: str = "none"
    path: str = ""
    port: Optional[int] = None
    listen: str = ""
    upstream: str = ""
    domain: str = ""
    host_domain: Optional[str] = None
    core_domain: Optional[str] = None
    nginx_managed: bool = False


class DomainManagerStatus(BaseModel):
    panel_domain: str = ""
    panel_alias_domain: Optional[str] = None
    ssh_domain: str = ""
    inbounds: List[DomainManagerInbound] = []
    dns_addresses: Dict[str, List[str]] = {}
    nginx_available: bool = False
    warnings: List[str] = []
    updated_at: Optional[str] = None
    last_result: Optional[str] = None


class DomainManagerUpdate(BaseModel):
    panel_domain: str = Field(min_length=1, max_length=253)
    ssh_domain: str = Field(min_length=1, max_length=253)
    inbound_domains: Dict[str, str] = {}
    keep_panel_alias: bool = True


class DomainManagerPreview(BaseModel):
    panel_domain: str = ""
    panel_alias_domain: Optional[str] = None
    ssh_domain: str = ""
    inbound_domains: Dict[str, Optional[str]] = {}
    changes: List[str] = []
    warnings: List[str] = []
    errors: List[str] = []
    dns_addresses: Dict[str, List[str]] = {}
    can_apply: bool = False


class DomainManagerApplyResponse(BaseModel):
    panel_domain: str
    panel_alias_domain: Optional[str] = None
    ssh_domain: str
    inbound_domains: Dict[str, str] = {}
    changes: List[str] = []
    warnings: List[str] = []
    new_panel_url: str
    applied_at: str
