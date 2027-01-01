"""add xray_max_ip to users

Revision ID: b7a41c9d5e02
Revises: 2b231de97dc3
Create Date: 2026-12-07 18:30:00.000000

"""
import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = 'b7a41c9d5e02'
down_revision = '2b231de97dc3'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('users', sa.Column('xray_max_ip', sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column('users', 'xray_max_ip')
