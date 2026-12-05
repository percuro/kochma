"""The food groups a name suggests, against a list of names that was read through by hand."""

import unittest
from pathlib import Path

from app.services.food_groups import BY_KEY, is_substitute, suggest

CASES = Path(__file__).parent / "data" / "food_groups.tsv"


def cases() -> list[tuple[str, list[str]]]:
    found = []
    for line in CASES.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        name, _, groups = line.partition("\t")
        found.append((name, [group for group in groups.split(",") if group]))
    return found


class FoodGroupListTests(unittest.TestCase):
    def test_every_name_has_exactly_its_groups(self):
        wrong = [
            f"{name}: {sorted(suggest(name))}, not {sorted(groups)}"
            for name, groups in cases()
            if sorted(suggest(name)) != sorted(groups)
        ]
        self.assertEqual(wrong, [])

    def test_the_list_names_known_groups_and_is_long_enough(self):
        listed = cases()
        self.assertGreaterEqual(len(listed), 600)
        self.assertEqual({group for _, groups in listed for group in groups} - set(BY_KEY), set())

    def test_a_substitute_is_no_meat(self):
        for name in ("veganes Hack", "vegetarische Würstchen", "Sojaschnitzel", "vegan sausages", "Fleischersatz"):
            with self.subTest(name=name):
                self.assertTrue(is_substitute(name))
                self.assertEqual(set(suggest(name)) & {"meat", "pork", "beef", "poultry"}, set())
        for name in ("Hackfleisch", "Rinderhack", "Tofu", "Sojasauce", "Gemüsebrühe"):
            with self.subTest(name=name):
                self.assertFalse(is_substitute(name))

    def test_the_names_of_the_report(self):
        # "Vegane Buletten": marked for people who eat no meat, by "Hack" and by "Kidney"
        self.assertEqual(suggest("feines Sojagranulat oder 500 g veganes frisches Hack"), ["soy"])
        self.assertEqual(suggest("Kidneybohnen"), [])
