"""the recipe catalogue is gone

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-05 09:10:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0012'
down_revision: Union[str, Sequence[str], None] = '0011'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # What households did not want suggested from the catalogue. Recipes saved from it keep their
    # source, licence and catalog_id (recipes.catalog_id, source_license, source_credit, source_note).
    with op.batch_alter_table('catalog_dismissals', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_catalog_dismissals_group_id'))

    op.drop_table('catalog_dismissals')


def downgrade() -> None:
    """Downgrade schema."""
    op.create_table('catalog_dismissals',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('group_id', sa.Integer(), nullable=False),
    sa.Column('catalog_id', sa.String(length=40), nullable=False),
    sa.Column('created_at', sa.DateTime(), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['group_id'], ['groups.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('group_id', 'catalog_id', name='uq_catalog_dismissal')
    )
    with op.batch_alter_table('catalog_dismissals', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_catalog_dismissals_group_id'), ['group_id'], unique=False)
