"""what a household uses, and how often a product was bought

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-29 15:20:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0019'
down_revision: Union[str, Sequence[str], None] = '0018'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Added directly, without a new copy of the table: both are what most other tables refer to.
    # A household that exists keeps everything it has on screen
    for name in ('uses_pantry', 'uses_costs', 'uses_nutrition'):
        op.add_column('groups', sa.Column(name, sa.Boolean(), server_default='1', nullable=False))
    op.add_column('products', sa.Column('times_bought', sa.Integer(), server_default='0', nullable=False))
    # What was put away from the shopping list tells what the household has bought so far
    op.execute(
        "UPDATE products SET times_bought = (SELECT COUNT(DISTINCT stock_log.batch) FROM stock_log "
        "WHERE stock_log.product_id = products.id AND stock_log.kind = 'purchase' AND stock_log.undone_at IS NULL)"
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('products', 'times_bought')
    for name in ('uses_nutrition', 'uses_costs', 'uses_pantry'):
        op.drop_column('groups', name)
