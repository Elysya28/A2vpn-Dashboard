import re
from datetime import datetime as dt
from html import escape

from dateutil.relativedelta import relativedelta

from app.models.user import User, UserResponse, UserStatus
from app.models.user_template import UserTemplate
from app.utils.domain_manager_state import load_manager_state
from app.utils.system import readable_size
from config import DOMAIN_PANEL_DOMAIN

statuses = {
    UserStatus.active: "✅",
    UserStatus.expired: "🕰",
    UserStatus.limited: "🪫",
    UserStatus.disabled: "❌",
    UserStatus.on_hold: "🔌",
}

# Same definition the web dashboard uses (OnlineBadge/OnlineStatus):
# a user counts as online when online_at is at most 60 seconds old.
# online_at is stored in UTC: the Xray usage job touches it every
# JOB_RECORD_USER_USAGES_INTERVAL (default 10s) for users with traffic,
# and the SSH usage job every JOB_RECORD_SSH_USAGES_INTERVAL
# (default 30s) for SSH users with traffic.
ONLINE_WINDOW_SECONDS = 60


def user_presence(status, online_at, now=None):
    """Return (dot, label) marking an account's presence in the bot.

    🟢 Online  -- traffic seen within ONLINE_WINDOW_SECONDS
    ⚪ Offline -- no recent traffic (including never connected, and
                  disabled/limited/on_hold accounts that are not online)
    🔴 Expired -- expired accounts always win, even if online_at is
                  somehow still recent
    """
    status_value = getattr(status, "value", status)
    if str(status_value) == UserStatus.expired.value:
        return "🔴", "Expired"
    if online_at is not None:
        current = now or dt.utcnow()
        if (current - online_at).total_seconds() <= ONLINE_WINDOW_SECONDS:
            return "🟢", "Online"
    return "⚪", "Offline"


def time_to_string(time: dt) -> str:
    now = dt.now()
    if time < now:
        delta = now - time
        days = delta.days
        hours, remainder = divmod(delta.seconds, 3600)
        minutes, _ = divmod(remainder, 60)
        if days > 0:
            return f"<code>{days}</code> hari lalu"
        if hours > 0:
            return f"<code>{hours}</code> jam lalu"
        if minutes > 0:
            return f"<code>{minutes}</code> menit lalu"
        return "baru saja"
    delta = time - now
    days = delta.days
    hours, remainder = divmod(delta.seconds, 3600)
    minutes, _ = divmod(remainder, 60)
    if days > 0:
        return f"<code>{days}</code> hari lagi"
    if hours > 0:
        return f"<code>{hours}</code> jam lagi"
    if minutes > 0:
        return f"<code>{minutes}</code> menit lagi"
    return "segera"


def format_uptime(seconds: int) -> str:
    secs = max(0, int(seconds or 0))
    days, rem = divmod(secs, 86400)
    hours, rem = divmod(rem, 3600)
    minutes, _ = divmod(rem, 60)
    parts = []
    if days:
        parts.append(f"{days}h")
    if hours or days:
        parts.append(f"{hours}j")
    parts.append(f"{minutes}m")
    return " ".join(parts)


def full_subscription_url(raw_url: str) -> str:
    url = (raw_url or "").strip()
    if not url:
        return "-"
    if url.startswith("http://") or url.startswith("https://"):
        return url
    panel_domain = str(load_manager_state().get("panel_domain") or DOMAIN_PANEL_DOMAIN or "").strip()
    if panel_domain:
        return f"https://{panel_domain}{url if url.startswith('/') else '/' + url}"
    return url


def _is_bcrypt(val: str) -> bool:
    return bool(val and (val.startswith("$2b$") or val.startswith("$2a$")))


def get_user_info_text(db_user: User) -> str:
    user: UserResponse = UserResponse.model_validate(db_user)
    data_limit = readable_size(user.data_limit) if user.data_limit else "Unlimited"
    used_traffic = readable_size(user.used_traffic) if user.used_traffic else "0 B"
    data_left = (
        readable_size(max(0, user.data_limit - (user.used_traffic or 0)))
        if user.data_limit
        else "Unlimited"
    )
    on_hold_timeout = (
        user.on_hold_timeout.strftime("%Y-%m-%d") if user.on_hold_timeout else "-"
    )
    on_hold_duration = (
        user.on_hold_expire_duration // (24 * 60 * 60)
        if user.on_hold_expire_duration
        else None
    )
    expiry_date = dt.fromtimestamp(user.expire).strftime("%Y-%m-%d") if user.expire else "Selamanya"
    time_left = time_to_string(dt.fromtimestamp(user.expire)) if user.expire else "-"
    presence_dot, presence_label = user_presence(user.status, user.online_at)
    if user.online_at:
        # online_at is stored in UTC; convert to local naive time so the
        # relative text stays correct whatever timezone the panel runs in.
        local_online_at = user.online_at + (dt.now() - dt.utcnow())
        online_at = time_to_string(local_online_at)
    else:
        online_at = "-"

    if user.status == UserStatus.on_hold:
        expiry_text = (
            f"⏰ <b>Durasi On-Hold:</b> <code>{on_hold_duration} hari</code>"
            f" (mulai <code>{on_hold_timeout}</code>)"
        )
    else:
        expiry_text = f"📅 <b>Masa Aktif:</b> <code>{expiry_date}</code> ({time_left})"

    proto_keys = [
        k.value if hasattr(k, "value") else str(k) for k in (user.proxies or {}).keys()
    ]
    is_ssh = "ssh" in proto_keys and len(proto_keys) == 1
    mode_label = "SSH / SSH-WS" if is_ssh else f"Xray ({', '.join(p.upper() for p in proto_keys)})"

    cred_lines = []
    for pkey, pval in (user.proxies or {}).items():
        pname = pkey.value if hasattr(pkey, "value") else str(pkey)
        pdict = pval.dict() if hasattr(pval, "dict") else (pval if isinstance(pval, dict) else {})
        if pname == "ssh":
            raw_pwd = str(pdict.get("password") or "")
            pwd_display = "(hash bcrypt)" if _is_bcrypt(raw_pwd) else (raw_pwd or "-")
            max_ip = pdict.get("max_ip") or 2
            cred_lines.append(f"🔐 <b>SSH Pass:</b> <code>{escape(pwd_display)}</code> | <b>Maks IP:</b> <code>{max_ip}</code>")
        elif pname == "trojan":
            cred_lines.append(f"🛡 <b>Trojan Pass:</b> <code>{escape(str(pdict.get('password') or '-'))}</code>")
        elif pname in ("vmess", "vless"):
            cred_lines.append(f"🔑 <b>{pname.upper()} UUID:</b> <code>{escape(str(pdict.get('id') or '-'))}</code>")
        elif pname == "shadowsocks":
            cred_lines.append(f"🔒 <b>SS Pass:</b> <code>{escape(str(pdict.get('password') or '-'))}</code>")

    if not is_ssh:
        xray_max = getattr(user, "xray_max_ip", None)
        cred_lines.append(f"📱 <b>Maks IP Xray:</b> <code>{xray_max if xray_max else 'Unlimited'}</code>")

    sub_url = full_subscription_url(user.subscription_url)
    reset_val = getattr(user.data_limit_reset_strategy, "value", str(user.data_limit_reset_strategy))
    group_name = getattr(getattr(db_user, "group", None), "name", None) or "-"
    admin_name = db_user.admin.username if getattr(db_user, "admin", None) else "-"

    lines = [
        f"{statuses.get(user.status, '•')} <b>Status:</b> <code>{escape(str(user.status.value).title())}</code>",
        f"{presence_dot} <b>Koneksi:</b> <code>{presence_label}</code>",
        f"👤 <b>Username:</b> <code>{escape(user.username)}</code>",
        f"🌐 <b>Mode:</b> <code>{escape(mode_label)}</code>",
        f"📁 <b>Grup:</b> <code>{escape(group_name)}</code> | 👨‍💻 <b>Admin:</b> <code>{escape(admin_name)}</code>",
        "",
        f"🔋 <b>Kuota:</b> <code>{used_traffic}</code> / <code>{data_limit}</code> (Sisa: <code>{data_left}</code>)",
        f"♻️ <b>Reset Kuota:</b> <code>{escape(reset_val)}</code>",
        expiry_text,
        f"🔌 <b>Online Terakhir:</b> {online_at}",
        "",
        *cred_lines,
    ]
    if user.note:
        lines.append(f"📝 <b>Catatan:</b> <code>{escape(user.note)}</code>")
    if sub_url and sub_url != "-":
        lines.append(f"🚀 <b>Sub URL:</b> <code>{escape(sub_url)}</code>")
    return "\n".join(lines)


def get_template_info_text(template: UserTemplate):
    protocols = ""
    for p, inbounds in template.inbounds.items():
        protocols += f"\n├─ <b>{p.upper()}</b>\n"
        protocols += "├───" + ", ".join([f"<code>{escape(str(i))}</code>" for i in inbounds])
    data_limit = readable_size(template.data_limit) if template.data_limit else "Unlimited"
    expire = (
        (dt.now() + relativedelta(seconds=template.expire_duration)).strftime("%Y-%m-%d")
        if template.expire_duration
        else "Never"
    )
    return f"""
📊 Template Info:
ID: <b>{template.id}</b>
Data Limit: <b>{data_limit}</b>
Expire Date: <b>{expire}</b>
Username Prefix: <b>{escape(template.username_prefix) if template.username_prefix else "-"}</b>
Username Suffix: <b>{escape(template.username_suffix) if template.username_suffix else "-"}</b>
Protocols: {protocols}"""


def get_number_at_end(username: str):
    n = re.search(r"(\d+)$", username)
    if n:
        return n.group(1)
    return None
