"""add default_max_ip to user_groups

Revision ID: a3c7e5b9d210
Revises: f1a9c3d2e840
Create Date: 2026-12-16 00:38:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = 'a3c7e5b9d210'
down_revision = 'f1a9c3d2e840'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('user_groups') as batch_op:
        batch_op.add_column(sa.Column('default_max_ip', sa.Integer(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('user_groups') as batch_op:
        batch_op.drop_column('default_max_ip')
