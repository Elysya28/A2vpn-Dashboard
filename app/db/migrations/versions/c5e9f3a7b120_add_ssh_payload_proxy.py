"""add proxy column to ssh_payload_presets

Revision ID: c5e9f3a7b120
Revises: b4d8e2f6a910
Create Date: 2026-12-17 20:10:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = 'c5e9f3a7b120'
down_revision = 'b4d8e2f6a910'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('ssh_payload_presets') as batch_op:
        batch_op.add_column(sa.Column('proxy', sa.String(length=255), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('ssh_payload_presets') as batch_op:
        batch_op.drop_column('proxy')
