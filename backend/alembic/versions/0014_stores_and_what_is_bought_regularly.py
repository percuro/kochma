"""stores and what is bought regularly

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-06 00:54:32.276263

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0014'
down_revision: Union[str, Sequence[str], None] = '0013'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # A shop: an order of its own for the household's aisles, and which of them it has
    op.create_table('stores',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('group_id', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(length=60), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['group_id'], ['groups.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('stores', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_stores_group_id'), ['group_id'], unique=False)

    op.create_table('store_aisles',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('group_id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('aisle_id', sa.Integer(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('hidden', sa.Boolean(), nullable=False),
    sa.ForeignKeyConstraint(['aisle_id'], ['aisles.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['group_id'], ['groups.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('store_id', 'aisle_id', name='uq_store_aisles_store_aisle')
    )
    with op.batch_alter_table('store_aisles', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_store_aisles_group_id'), ['group_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_store_aisles_store_id'), ['store_id'], unique=False)

    # What goes on the shopping list by itself, every so many days
    op.create_table('shopping_staples',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('group_id', sa.Integer(), nullable=False),
    sa.Column('product_id', sa.Integer(), nullable=False),
    sa.Column('amount', sa.String(length=40), nullable=True),
    sa.Column('unit_id', sa.Integer(), nullable=True),
    sa.Column('note', sa.String(length=200), nullable=True),
    sa.Column('every_days', sa.Integer(), nullable=False),
    sa.Column('next_on', sa.Date(), nullable=False),
    sa.Column('paused', sa.Boolean(), nullable=False),
    sa.Column('created_by', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['created_by'], ['users.id'], ),
    sa.ForeignKeyConstraint(['group_id'], ['groups.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['product_id'], ['products.id'], ),
    sa.ForeignKeyConstraint(['unit_id'], ['units.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('group_id', 'product_id', name='uq_shopping_staples_group_product')
    )
    with op.batch_alter_table('shopping_staples', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_shopping_staples_group_id'), ['group_id'], unique=False)



def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('shopping_staples', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_shopping_staples_group_id'))

    op.drop_table('shopping_staples')
    with op.batch_alter_table('store_aisles', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_store_aisles_store_id'))
        batch_op.drop_index(batch_op.f('ix_store_aisles_group_id'))

    op.drop_table('store_aisles')
    with op.batch_alter_table('stores', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_stores_group_id'))

    op.drop_table('stores')
