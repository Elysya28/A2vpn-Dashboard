"""add ssh_payload_presets table

Revision ID: b4d8e2f6a910
Revises: a3c7e5b9d210
Create Date: 2026-12-17 19:55:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = 'b4d8e2f6a910'
down_revision = 'a3c7e5b9d210'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'ssh_payload_presets',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(length=80), nullable=False),
        sa.Column('mode', sa.String(length=32), nullable=False, server_default='WS TLS'),
        sa.Column('bug_host', sa.String(length=255), nullable=True),
        sa.Column('port', sa.Integer(), nullable=True),
        sa.Column('sni', sa.String(length=255), nullable=True),
        sa.Column('payload', sa.String(length=2048), nullable=False),
        sa.Column('is_disabled', sa.Boolean(), nullable=False, server_default=sa.text('0')),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_ssh_payload_presets_id', 'ssh_payload_presets', ['id'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_ssh_payload_presets_id', table_name='ssh_payload_presets')
    op.drop_table('ssh_payload_presets')
