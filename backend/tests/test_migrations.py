"""The migrations build the schema the models describe, on an empty database and back, and keep
the data of a household that was created with the first release."""

import sqlite3
import tempfile
import unittest
from pathlib import Path

from app.db.database import Base
from tests.migration_support import alembic

# A household as 0.1 kept it: two people, a unit of its own, an aisle, products, a recipe with a
# section, a step, a tag and a photo, a cooked day and a shopping list with a ticked line
HOUSEHOLD_0_1 = """
INSERT INTO users (id, username, display_name, password_hash, is_active, role)
    VALUES (1, 'uli', 'Uli', 'x', 1, 'admin'), (2, 'sam', 'Sam', 'x', 1, 'user');
INSERT INTO groups (id, name, timezone, language) VALUES (1, 'Familie', 'Europe/Vienna', 'de'),
    (2, 'Home', NULL, 'en');
INSERT INTO memberships (group_id, user_id, role, active) VALUES (1, 1, 'admin', 1), (1, 2, 'member', 1),
    (2, 2, 'admin', 1);
INSERT INTO units (id, group_id, name, plural, name_key, "key", kind, factor)
    VALUES (1, 1, 'g', NULL, 'g', 'g', 'mass', '1'), (2, 1, 'Becher', 'Becher', 'becher', NULL, 'count', NULL);
INSERT INTO aisles (id, group_id, name, position) VALUES (1, 1, 'Kühlregal', 0);
INSERT INTO products (id, group_id, name, name_key, aisle_id) VALUES (1, 1, 'Mehl', 'mehl', NULL),
    (2, 1, 'Joghurt', 'joghurt', 1);
INSERT INTO recipes (id, group_id, title, servings, version, created_by) VALUES (1, 1, 'Fladen', 4, 3, 1);
INSERT INTO ingredients (group_id, recipe_id, position, section, amount, unit_id, product_id, note)
    VALUES (1, 1, 0, 'Teig', '500', 1, 1, 'gesiebt'), (1, 1, 1, 'Teig', '3/2', 2, 2, NULL);
INSERT INTO steps (group_id, recipe_id, position, text) VALUES (1, 1, 0, 'Alles verkneten.');
INSERT INTO recipe_tags (group_id, recipe_id, name, name_key) VALUES (1, 1, 'Brot', 'brot');
INSERT INTO recipe_photos (group_id, recipe_id, position, file, bytes, width, height, created_by)
    VALUES (1, 1, 0, 'abc.webp', 1234, 800, 600, 1);
INSERT INTO cook_log (group_id, recipe_id, user_id, cooked_on, servings) VALUES (1, 1, 2, '2026-11-20', 2);
INSERT INTO shopping_items (group_id, product_id, amount, unit_id, checked, version, created_by)
    VALUES (1, 2, '2', 2, 0, 1, 1), (1, 1, NULL, NULL, 1, 2, 2);
"""


class MigrationTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = Path(self.directory.name) / "app.db"

    def query(self, sql: str) -> list[tuple]:
        connection = sqlite3.connect(self.path)
        try:
            return connection.execute(sql).fetchall()
        finally:
            connection.close()

    def tables(self) -> set[str]:
        rows = self.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        return {name for (name,) in rows}

    def snapshot(self, tables: dict[str, list[str]]) -> dict[str, list[tuple]]:
        return {
            table: self.query(f"SELECT {', '.join(columns)} FROM {table} ORDER BY rowid")
            for table, columns in tables.items()
        }

    def columns(self) -> dict[str, list[str]]:
        return {
            table: [f'"{name}"' for (_, name, *_rest) in self.query(f"PRAGMA table_info({table})")]
            for table in sorted(self.tables() - {"alembic_version"})
        }

    def test_upgrade_creates_every_table_of_the_models(self):
        alembic(self.path, "upgrade", "head")
        self.assertEqual(self.tables() - {"alembic_version"}, set(Base.metadata.tables))

    def test_downgrade_removes_everything(self):
        alembic(self.path, "upgrade", "head")
        alembic(self.path, "downgrade", "base")
        self.assertEqual(self.tables(), {"alembic_version"})

    def test_a_household_of_0_1_survives_the_upgrade_and_the_way_back(self):
        alembic(self.path, "upgrade", "0001")
        connection = sqlite3.connect(self.path)
        connection.executescript(HOUSEHOLD_0_1)
        connection.close()
        columns = self.columns()
        before = self.snapshot(columns)

        alembic(self.path, "upgrade", "head")
        self.assertEqual(self.snapshot(columns), before)

        alembic(self.path, "downgrade", "0001")
        self.assertEqual(self.snapshot(columns), before)

    def test_households_of_0_1_get_the_places_and_meals_a_new_one_starts_with(self):
        alembic(self.path, "upgrade", "0001")
        connection = sqlite3.connect(self.path)
        connection.executescript(HOUSEHOLD_0_1)
        connection.close()

        alembic(self.path, "upgrade", "head")

        self.assertEqual(
            self.query("SELECT group_id, name, position, frozen FROM locations ORDER BY group_id, position"),
            [
                (1, "Kühlschrank", 0, 0),
                (1, "Tiefkühler", 1, 1),
                (1, "Speis", 2, 0),
                (2, "Fridge", 0, 0),
                (2, "Freezer", 1, 1),
                (2, "Cupboard", 2, 0),
            ],
        )
        self.assertEqual(
            self.query("SELECT group_id, name, position, kind FROM meal_slots ORDER BY group_id, position"),
            [
                (1, "Frühstück", 0, "breakfast"),
                (1, "Vormittagssnack", 1, "snack"),
                (1, "Mittagessen", 2, "main"),
                (1, "Nachmittagssnack", 3, "snack"),
                (1, "Abendessen", 4, "main"),
                (2, "Breakfast", 0, "breakfast"),
                (2, "Morning snack", 1, "snack"),
                (2, "Lunch", 2, "main"),
                (2, "Afternoon snack", 3, "snack"),
                (2, "Dinner", 4, "main"),
            ],
        )
        self.assertEqual(self.query("SELECT meals FROM recipes"), [(None,)])
        # New columns of old rows: nothing invented
        self.assertEqual(
            self.query("SELECT location_id, stock_unit_id, shelf_days, leftover_recipe_id FROM products"),
            [(None, None, None, None), (None, None, None, None)],
        )
        self.assertEqual(self.query("SELECT prep_ahead FROM recipes"), [(None,)])
        # Every member eats with their household, in the order they joined
        self.assertEqual(
            self.query("SELECT group_id, user_id, name, position FROM eaters ORDER BY group_id, position"),
            [(1, 1, None, 0), (1, 2, None, 1), (2, 2, None, 0)],
        )
        self.assertEqual(self.query("SELECT food_groups_set FROM products"), [(0,), (0,)])

    def test_a_household_of_1_8_keeps_its_parts_and_what_it_bought(self):
        alembic(self.path, "upgrade", "0018")
        connection = sqlite3.connect(self.path)
        connection.executescript(HOUSEHOLD_0_1)
        connection.executescript(
            """
            INSERT INTO stock_log (group_id, batch, kind, product_id, user_id, undone_at) VALUES
                (1, 1, 'purchase', 1, 1, NULL), (1, 1, 'purchase', 1, 1, NULL), (1, 3, 'purchase', 1, 1, NULL),
                (1, 4, 'purchase', 1, 1, '2026-12-01'), (1, 5, 'consume', 2, 1, NULL);
            """
        )
        connection.close()

        alembic(self.path, "upgrade", "head")

        self.assertEqual(self.query("SELECT uses_pantry, uses_costs, uses_nutrition FROM groups"), [(1, 1, 1)] * 2)
        self.assertEqual(
            self.query("SELECT name, times_bought FROM products ORDER BY id"), [("Mehl", 2), ("Joghurt", 0)]
        )

    def test_meals_a_household_named_itself_keep_their_place(self):
        alembic(self.path, "upgrade", "0009")
        connection = sqlite3.connect(self.path)
        connection.executescript(HOUSEHOLD_0_1)
        connection.executescript(
            """
            DELETE FROM meal_slots;
            INSERT INTO meal_slots (id, group_id, name, position) VALUES
                (11, 1, 'Frühstück', 0), (12, 1, 'Jause', 1), (13, 1, 'Abendessen', 2),
                (21, 2, 'Brunch', 0), (22, 2, 'Tea', 1);
            INSERT INTO plan_entries (group_id, day, slot_id, position, kind, note, version, created_by)
                VALUES (1, '2026-12-01', 12, 0, 'note', 'Obst', 1, 1);
            """
        )
        connection.close()

        alembic(self.path, "upgrade", "head")

        self.assertEqual(
            self.query("SELECT group_id, name, position, kind FROM meal_slots ORDER BY group_id, position"),
            [
                # It has breakfast and a snack: nothing added
                (1, "Frühstück", 0, "breakfast"),
                (1, "Jause", 1, "snack"),
                (1, "Abendessen", 2, "main"),
                # Brunch counts as breakfast; no main meal: the afternoon snack goes last
                (2, "Brunch", 0, "breakfast"),
                (2, "Morning snack", 1, "snack"),
                (2, "Tea", 2, None),
                (2, "Afternoon snack", 3, "snack"),
            ],
        )
        self.assertEqual(self.query("SELECT slot_id, note FROM plan_entries"), [(12, "Obst")])


if __name__ == "__main__":
    unittest.main()
