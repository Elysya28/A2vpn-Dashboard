"""add user_groups table and users.group_id

Revision ID: f1a9c3d2e840
Revises: e8f2a9c4b710
Create Date: 2026-12-15 23:40:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = 'f1a9c3d2e840'
down_revision = 'e8f2a9c4b710'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'user_groups',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(length=64), nullable=False),
        sa.Column('color', sa.String(length=24), nullable=False, server_default='#5865F2'),
        sa.Column('description', sa.String(length=256), nullable=True),
        sa.Column('default_data_limit', sa.BigInteger(), nullable=True),
        sa.Column('default_expire_days', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('name'),
    )
    op.create_index('ix_user_groups_id', 'user_groups', ['id'], unique=False)
    op.create_index('ix_user_groups_name', 'user_groups', ['name'], unique=True)
    with op.batch_alter_table('users') as batch_op:
        batch_op.add_column(sa.Column('group_id', sa.Integer(), nullable=True))
        batch_op.create_index('ix_users_group_id', ['group_id'], unique=False)


def downgrade() -> None:
    with op.batch_alter_table('users') as batch_op:
        batch_op.drop_index('ix_users_group_id')
        batch_op.drop_column('group_id')
    op.drop_index('ix_user_groups_name', table_name='user_groups')
    op.drop_index('ix_user_groups_id', table_name='user_groups')
    op.drop_table('user_groups')
