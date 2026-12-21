"""drop health analytics tables

Revision ID: d4e8f1a2b3c5
Revises: c9d2e7f4a1b8
Create Date: 2026-12-09 12:05:00.000000

"""
from alembic import op

revision = 'd4e8f1a2b3c5'
down_revision = 'c9d2e7f4a1b8'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_table('analytics_state')
    op.drop_index('ix_network_analytics_hourly_bucket_at', table_name='network_analytics_hourly')
    op.drop_table('network_analytics_hourly')
    op.drop_index('ix_online_analytics_hourly_bucket_at', table_name='online_analytics_hourly')
    op.drop_table('online_analytics_hourly')
    op.drop_index('ix_traffic_analytics_hourly_protocol', table_name='traffic_analytics_hourly')
    op.drop_index('ix_traffic_analytics_hourly_bucket_at', table_name='traffic_analytics_hourly')
    op.drop_table('traffic_analytics_hourly')


def downgrade() -> None:
    # Health & Activity was removed at the operator's request. Recreating
    # empty analytics tables is intentionally not supported.
    pass
