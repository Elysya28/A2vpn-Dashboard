"""add health analytics tables

Revision ID: c9d2e7f4a1b8
Revises: b7a41c9d5e02
Create Date: 2026-12-09 11:40:00.000000

"""
import sqlalchemy as sa
from alembic import op

revision = 'c9d2e7f4a1b8'
down_revision = 'b7a41c9d5e02'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'traffic_analytics_hourly',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('bucket_at', sa.DateTime(), nullable=False),
        sa.Column('protocol', sa.String(length=32), nullable=False),
        sa.Column('inbound_tag', sa.String(length=256), nullable=False, server_default=''),
        sa.Column('user_id', sa.Integer(), nullable=True),
        sa.Column('bytes', sa.BigInteger(), nullable=False, server_default='0'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint(
            'bucket_at', 'protocol', 'inbound_tag', 'user_id',
            name='uq_traffic_analytics_hourly_bucket',
        ),
    )
    op.create_index('ix_traffic_analytics_hourly_bucket_at', 'traffic_analytics_hourly', ['bucket_at'])
    op.create_index('ix_traffic_analytics_hourly_protocol', 'traffic_analytics_hourly', ['protocol'])
    op.create_table(
        'online_analytics_hourly',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('bucket_at', sa.DateTime(), nullable=False),
        sa.Column('peak_online_users', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('peak_ssh_sessions', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('peak_xray_ips', sa.Integer(), nullable=False, server_default='0'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('bucket_at'),
    )
    op.create_index('ix_online_analytics_hourly_bucket_at', 'online_analytics_hourly', ['bucket_at'])
    op.create_table(
        'network_analytics_hourly',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('bucket_at', sa.DateTime(), nullable=False),
        sa.Column('received_bytes', sa.BigInteger(), nullable=False, server_default='0'),
        sa.Column('sent_bytes', sa.BigInteger(), nullable=False, server_default='0'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('bucket_at'),
    )
    op.create_index('ix_network_analytics_hourly_bucket_at', 'network_analytics_hourly', ['bucket_at'])
    op.create_table(
        'analytics_state',
        sa.Column('key', sa.String(length=128), nullable=False),
        sa.Column('value', sa.String(length=1024), nullable=False, server_default=''),
        sa.PrimaryKeyConstraint('key'),
    )


def downgrade() -> None:
    op.drop_table('analytics_state')
    op.drop_index('ix_network_analytics_hourly_bucket_at', table_name='network_analytics_hourly')
    op.drop_table('network_analytics_hourly')
    op.drop_index('ix_online_analytics_hourly_bucket_at', table_name='online_analytics_hourly')
    op.drop_table('online_analytics_hourly')
    op.drop_index('ix_traffic_analytics_hourly_protocol', table_name='traffic_analytics_hourly')
    op.drop_index('ix_traffic_analytics_hourly_bucket_at', table_name='traffic_analytics_hourly')
    op.drop_table('traffic_analytics_hourly')
