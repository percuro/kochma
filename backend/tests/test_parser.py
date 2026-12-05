"""Amounts as exact fractions, and how a line of a recipe is taken apart."""

import unittest
from fractions import Fraction as F

from app.services.ingredient_parser import parse_line
from app.services.quantity import parse_amount
from app.services.unit_catalog import BY_ALIAS, BY_KEY, CATALOG


def parse(text: str):
    line = parse_line(text, BY_ALIAS.__contains__)
    return line.amount, line.unit, line.name, line.note


class AmountTests(unittest.TestCase):
    def test_ways_to_write_an_amount(self):
        cases = {"200": F(200), "1,5": F(3, 2), "1.5": F(3, 2), "1/3": F(1, 3), "1 1/2": F(3, 2), " 0.125 ": F(1, 8)}
        for text, expected in cases.items():
            with self.subTest(text=text):
                self.assertEqual(parse_amount(text), expected)

    def test_what_is_not_an_amount(self):
        for text in ("", "0", "abc", "1/0", "-2", "1e3", "2000000", "1.5.2", "1/2/3"):
            with self.subTest(text=text):
                self.assertIsNone(parse_amount(text))

    def test_thirds_add_up_exactly(self):
        self.assertEqual(sum([parse_amount("1/3")] * 3), 1)
        self.assertEqual(parse_amount("1/3") * F(6, 4), F(1, 2))


class LineTests(unittest.TestCase):
    def test_lines(self):
        cases = {
            "200 g Mehl": (F(200), "g", "Mehl", None),
            "200g Mehl": (F(200), "g", "Mehl", None),
            "1 1/2 cups flour, sifted": (F(3, 2), "cups", "flour", "sifted"),
            "½ Bund Petersilie, fein gehackt": (F(1, 2), "bund", "Petersilie", "fein gehackt"),
            "1½ TL Salz": (F(3, 2), "tl", "Salz", None),
            "2 Eier": (F(2), None, "Eier", None),
            "Salz und Pfeffer": (None, None, "Salz und Pfeffer", None),
            "1-2 Knoblauchzehen": (F(1), None, "Knoblauchzehen", None),
            "2 bis 3 EL Öl": (F(2), "el", "Öl", None),
            "1 Dose (400 g) gehackte Tomaten": (F(1), "dose", "gehackte Tomaten", "400 g"),
            "eine Prise Zucker": (F(1), "prise", "Zucker", None),
            "a pinch of salt": (F(1), "pinch", "salt", None),
            "half a lemon": (F(1, 2), None, "lemon", None),
            "2 fl oz rum": (F(2), "floz", "rum", None),
            "- 3 EL Olivenöl": (F(3), "el", "Olivenöl", None),
            "ca. 500 ml Gemüsebrühe": (F(500), "ml", "Gemüsebrühe", None),
            "1,5 kg Kartoffeln (mehlig)": (F(3, 2), "kg", "Kartoffeln", "mehlig"),
            "3 Msp. Zimt": (F(3), "msp", "Zimt", None),
            "400 g Tomaten, stückig (aus der Dose)": (F(400), "g", "Tomaten", "stückig, aus der Dose"),
            # "One or more" as recipe sites write it
            "1 Zwiebel(n)": (F(1), None, "Zwiebel", None),
            "1 Zehe/n Knoblauch": (F(1), "zehe", "Knoblauch", None),
            "3 Zweig(e) Oregano": (F(3), "zweig", "Oregano", None),
            "4 Scheibe/n Bauchspeck (geräuchert, à ca. 120 g)": (
                F(4),
                "scheibe",
                "Bauchspeck",
                "geräuchert, à ca. 120 g",
            ),
            "2 clove(s) garlic": (F(2), "clove", "garlic", None),
            # No amount to count with: the word is a note, the product stays findable
            "a few thyme sprigs": (None, None, "thyme sprigs", "a few"),
            "etwas Öl, zum Braten": (None, None, "Öl", "etwas, zum Braten"),
            # What it is for is a note, so the product is the one bought ("Öl", not "Öl zum Braten")
            "2 EL Öl zum Braten": (F(2), "el", "Öl", "zum Braten"),
            "etwas Öl zum Braten": (None, None, "Öl", "etwas, zum Braten"),
            "Puderzucker zum Bestäuben (optional)": (None, None, "Puderzucker", "zum Bestäuben, optional"),
            "Butter zur Zubereitung, kalt": (None, None, "Butter", "zur Zubereitung, kalt"),
            "salt to taste": (None, None, "salt", "to taste"),
            "2 tbsp oil for frying": (F(2), "tbsp", "oil", "for frying"),
            "parsley, to serve": (None, None, "parsley", "to serve"),
            # Something else to take instead, with its own amount, is a note; without one it stays a name
            "150 g feines Sojagranulat oder 500 g veganes frisches Hack": (
                F(150),
                "g",
                "feines Sojagranulat",
                "oder 500 g veganes frisches Hack",
            ),
            "1 Zwiebel oder 2 Schalotten, fein gewürfelt": (F(1), None, "Zwiebel", "oder 2 Schalotten, fein gewürfelt"),
            "2 tbsp butter or 30 ml oil": (F(2), "tbsp", "butter", "or 30 ml oil"),
            "2 EL Butter oder Margarine": (F(2), "el", "Butter oder Margarine", None),
            # Only at the end, and never the whole name
            "Zum Wohl": (None, None, "Zum Wohl", None),
            "sauce for pasta": (None, None, "sauce for pasta", None),
            "ein paar Blätter Basilikum": (None, None, "Blätter Basilikum", "ein paar"),
            # A word that only looks like a unit stays in the name
            "1 Lauch": (F(1), None, "Lauch", None),
            "2 große Zwiebeln, gewürfelt": (F(2), None, "große Zwiebeln", "gewürfelt"),
            # Nothing to name: the line stays as it was written
            "200 g": (None, None, "200 g", None),
        }
        for text, expected in cases.items():
            with self.subTest(text=text):
                self.assertEqual(parse(text), expected)

    def test_every_alias_means_one_unit(self):
        seen: dict[str, str] = {}
        for unit in CATALOG:
            for alias in unit.aliases:
                self.assertNotIn(alias, seen, f"{alias!r} is an alias of {seen.get(alias)} and {unit.key}")
                seen[alias] = unit.key
                self.assertEqual(alias, alias.casefold().rstrip("."))
        self.assertEqual(BY_KEY["kg"].factor / BY_KEY["g"].factor, 1000)


if __name__ == "__main__":
    unittest.main()
