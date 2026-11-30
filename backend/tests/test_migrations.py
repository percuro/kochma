"""The migrations build the schema the models describe, on an empty database and back."""

import sqlite3
import tempfile
import unittest
from pathlib import Path

from app.db.database import Base
from tests.migration_support import alembic


class MigrationTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = Path(self.directory.name) / "kochma.db"

    def tables(self) -> set[str]:
        connection = sqlite3.connect(self.path)
        try:
            rows = connection.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
            )
            return {name for (name,) in rows}
        finally:
            connection.close()

    def test_upgrade_creates_every_table_of_the_models(self):
        alembic(self.path, "upgrade", "head")
        self.assertEqual(self.tables() - {"alembic_version"}, set(Base.metadata.tables))

    def test_downgrade_removes_everything(self):
        alembic(self.path, "upgrade", "head")
        alembic(self.path, "downgrade", "base")
        self.assertEqual(self.tables(), {"alembic_version"})


if __name__ == "__main__":
    unittest.main()
