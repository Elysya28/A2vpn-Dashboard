"""Pull per-user SSH byte deltas from the Go SSH service and fold them
into users.used_traffic, System.downlink, Master NodeUsage, and NodeUserUsage.

The Go sidecar counts bytes per SSH session and exposes them via
GET /stats as {"username": delta_bytes}; the counters reset on read,
so each delta is added exactly once. Users that do not exist (any
more) are skipped. online_at is touched so the dashboard shows the
user as recently online.
"""

from datetime import datetime

from app import logger, scheduler
from app.db import GetDB
from app.db.models import NodeUsage, NodeUserUsage, System, User
from app.utils.ssh_service import fetch_ssh_usage_stats
from config import DISABLE_RECORDING_NODE_USAGE, JOB_RECORD_SSH_USAGES_INTERVAL


def record_ssh_usages():
    stats = fetch_ssh_usage_stats()  # {"username": delta_bytes}
    if not stats:
        return
    try:
        with GetDB() as db:
            users = (
                db.query(User)
                .filter(User.username.in_(list(stats)))
                .all()
            )
            now = datetime.utcnow()
            created_at = now.replace(minute=0, second=0, microsecond=0)
            updated = 0
            total_delta = 0
            user_deltas = []
            for user in users:
                value = stats.get(user.username, 0)
                if value <= 0:
                    continue
                user.used_traffic = (user.used_traffic or 0) + value
                user.online_at = now
                total_delta += value
                user_deltas.append((user.id, value))
                updated += 1
            if updated:
                system = db.query(System).first()
                if system:
                    system.downlink = (system.downlink or 0) + total_delta
                if total_delta > 0 and not DISABLE_RECORDING_NODE_USAGE:
                    node_usage = (
                        db.query(NodeUsage)
                        .filter(
                            NodeUsage.node_id.is_(None),
                            NodeUsage.created_at == created_at,
                        )
                        .first()
                    )
                    if node_usage is None:
                        db.add(
                            NodeUsage(
                                created_at=created_at,
                                node_id=None,
                                uplink=0,
                                downlink=total_delta,
                            )
                        )
                    else:
                        node_usage.downlink = (node_usage.downlink or 0) + total_delta

                    for uid, delta in user_deltas:
                        user_usage = (
                            db.query(NodeUserUsage)
                            .filter(
                                NodeUserUsage.user_id == uid,
                                NodeUserUsage.node_id.is_(None),
                                NodeUserUsage.created_at == created_at,
                            )
                            .first()
                        )
                        if user_usage is None:
                            db.add(
                                NodeUserUsage(
                                    created_at=created_at,
                                    user_id=uid,
                                    node_id=None,
                                    used_traffic=delta,
                                )
                            )
                        else:
                            user_usage.used_traffic = (user_usage.used_traffic or 0) + delta
                db.commit()
    except Exception:
        logger.exception("Failed to record SSH usages")


scheduler.add_job(
    record_ssh_usages,
    "interval",
    seconds=JOB_RECORD_SSH_USAGES_INTERVAL,
    coalesce=True,
    max_instances=1,
)
