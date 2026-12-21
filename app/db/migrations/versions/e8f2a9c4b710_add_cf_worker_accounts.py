"""add cf_worker_accounts table

Revision ID: e8f2a9c4b710
Revises: d4e8f1a2b3c5
Create Date: 2026-12-14 19:55:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'e8f2a9c4b710'
down_revision = 'd4e8f1a2b3c5'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'cf_worker_accounts',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('label', sa.String(length=128), nullable=False),
        sa.Column('account_id', sa.String(length=64), nullable=False),
        sa.Column('account_name', sa.String(length=128), nullable=True),
        sa.Column('api_token_enc', sa.String(length=1024), nullable=False),
        sa.Column('token_mask', sa.String(length=64), nullable=False),
        sa.Column('daily_limit', sa.Integer(), nullable=False, server_default='100000'),
        sa.Column('is_active', sa.Boolean(), nullable=False, server_default=sa.text('1')),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_cf_worker_accounts_id', 'cf_worker_accounts', ['id'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_cf_worker_accounts_id', table_name='cf_worker_accounts')
    op.drop_table('cf_worker_accounts')
