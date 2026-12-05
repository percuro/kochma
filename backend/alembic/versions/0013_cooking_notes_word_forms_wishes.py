"""cooking notes, singular and plural of products, kinds of model requests

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-06 00:10:31.805278

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0013'
down_revision: Union[str, Sequence[str], None] = '0012'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # What a request to the model was for: reading a recipe ("import", all so far) or a wish for the week
    with op.batch_alter_table('ai_usage', schema=None) as batch_op:
        batch_op.add_column(sa.Column('kind', sa.String(length=10), server_default='import', nullable=False))

    # What the cook noted for next time
    with op.batch_alter_table('cook_log', schema=None) as batch_op:
        batch_op.add_column(sa.Column('note', sa.String(length=300), nullable=True))

    # "Apfel" and "Äpfel" of one product, once the household wrote both
    with op.batch_alter_table('products', schema=None) as batch_op:
        batch_op.add_column(sa.Column('singular', sa.String(length=120), nullable=True))
        batch_op.add_column(sa.Column('plural', sa.String(length=120), nullable=True))



def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('products', schema=None) as batch_op:
        batch_op.drop_column('plural')
        batch_op.drop_column('singular')

    with op.batch_alter_table('cook_log', schema=None) as batch_op:
        batch_op.drop_column('note')

    with op.batch_alter_table('ai_usage', schema=None) as batch_op:
        batch_op.drop_column('kind')

