import gzip
import importlib.util
import io
import unittest
import zipfile
from fractions import Fraction
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.sax.saxutils import escape

from app.services import nutrition_data, unit_catalog
from app.services.ingredient_parser import name_key
from tests.kitchen_support import SHAKSHUKA
from tests.support import GroupSetupMixin

CASES = Path(__file__).parent / "data" / "nutrition_names.tsv"
BUILD = Path(__file__).resolve().parents[2] / "tools" / "bls" / "build.py"


class TableTests(unittest.TestCase):
    def test_the_extract_is_the_whole_table_with_eight_values(self):
        foods = nutrition_data.foods()
        self.assertEqual(len(foods), 7140)
        self.assertTrue(all(len(food.values) == len(nutrition_data.FIELDS) for food in foods.values()))
        self.assertTrue(all(food.de and food.en for food in foods.values()))
        tomato = foods["G561100"]
        self.assertEqual((tomato.de, tomato.en), ("Tomate roh", "Tomato raw"))
        self.assertEqual(tomato.values, (22, 0.95, 0.11, 0.02, 3.25, 3.25, 1.3, 0.01))
        # Values a label would show: nothing negative, no more than the food weighs
        for food in foods.values():
            self.assertTrue(0 <= food.values[0] <= 900, food)
            self.assertTrue(all(0 <= value <= 100 for value in food.values[1:]), food)

    def test_the_energy_carries_the_publishers_correction(self):
        # Errata BLS 4.0, section 3: oligosaccharides were counted twice (51 and 413 kcal in the table)
        foods = nutrition_data.foods()
        self.assertEqual(foods["G650132"].values[0], 46)
        self.assertEqual(foods["S151000"].values[0], 318)

    def test_a_search_puts_what_the_kitchen_means_first(self):
        def found(query, language="de"):
            return [food.name(language) for food in nutrition_data.search(query, language, 5)]

        self.assertEqual(found("zwiebel")[0], "Speisezwiebel roh")
        self.assertEqual(found("hafer flocken")[0], "Hafer Flocken")
        self.assertEqual(found("olive oil", "en"), ["Olive oil"])
        # A product is named in the plural, the food in the singular
        self.assertEqual(found("Champignons")[0], "Champignon roh")
        self.assertEqual(found("Pfifferlinge")[0], "Pfifferling roh")
        self.assertEqual(found("Linsen rot")[0], "Linse rot reif")
        self.assertEqual(found("  "), [])
        self.assertEqual(found("qqqq"), [])
        # Dishes are found, after the plain foods
        names = found("gulasch")
        self.assertTrue(names)


class NameListTests(unittest.TestCase):
    def test_every_entry_names_a_food_of_the_table(self):
        foods = nutrition_data.foods()
        units = {unit.key for unit in unit_catalog.CATALOG}
        seen: dict[str, str] = {}
        for spelled, table_name, entry in nutrition_data.read_names():
            if entry.code == nutrition_data.NOTHING:
                self.assertEqual((table_name, entry.weights, entry.density), ("", {}, None), spelled)
            else:
                self.assertIn(entry.code, foods, spelled)
                self.assertEqual(foods[entry.code].de, table_name, spelled)
            self.assertLessEqual(set(entry.weights), units, spelled)
            self.assertTrue(all(0 < grams <= 2000 for grams in entry.weights.values()), spelled)
            if entry.density is not None:
                self.assertTrue(0.1 <= entry.density <= 1.5, spelled)
            for name in spelled:
                self.assertEqual(name, name.strip(), spelled)
                self.assertNotIn(name_key(name), seen, f"{name} is also a name of {seen.get(name_key(name))}")
                seen[name_key(name)] = spelled[0]
        self.assertGreater(len(seen), 800)

    def test_every_name_is_matched_as_the_list_says(self):
        wrong = []
        for line in CASES.read_text(encoding="utf-8").splitlines():
            if not line or line.startswith("#"):
                continue
            name, expected = line.split("\t")
            entry = nutrition_data.known(name)
            got = entry.name if entry else "none"
            if got != expected:
                wrong.append(f"{name}: {got}, not {expected}")
        self.assertEqual(wrong, [])


def _sheet(rows: list[list[str]]) -> bytes:
    """A minimal .xlsx with one sheet of inline strings and numbers."""

    def cell(column: int, row: int, value: str) -> str:
        ref = f"{chr(65 + column)}{row}"
        try:
            float(value)
        except ValueError:
            return f'<c r="{ref}" t="inlineStr"><is><t>{escape(value)}</t></is></c>'
        return f'<c r="{ref}"><v>{value}</v></c>'

    def cells(number: int, row: list[str]) -> str:
        return "".join(cell(index, number, value) for index, value in enumerate(row) if value != "")

    body = "".join(f'<row r="{number}">{cells(number, row)}</row>' for number, row in enumerate(rows, start=1))
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f"<sheetData>{body}</sheetData></worksheet>"
    )
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        archive.writestr("xl/worksheets/sheet1.xml", xml)
    return out.getvalue()


class BuildToolTests(unittest.TestCase):
    """tools/bls/build.py, against a small table of the same shape."""

    def setUp(self):
        spec = importlib.util.spec_from_file_location("bls_build", BUILD)
        self.build = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.build)
        self.build.EXPECTED_AT_LEAST = 1

    def table(self, foods: list[list[str]]) -> list[list[str]]:
        codes = ("ENERCC", "PROT625", "FAT", "FASAT", "CHO", "SUGAR", "FIBT", "NACL", "OLSAC")
        head = ["BLS Code", "Lebensmittelbezeichnung", "Food name"] + [f"{code} Name [x/100g]" for code in codes]
        return [head, *foods]

    def run_build(self, rows: list[list[str]]) -> list[list[str]]:
        with TemporaryDirectory() as folder:
            source, target = Path(folder) / "in.xlsx", Path(folder) / "out.tsv.gz"
            source.write_bytes(_sheet(rows))
            self.build.build(source, target)
            # The same table gives the same file: no name and no time in the archive
            first = target.read_bytes()
            self.build.build(source, target)
            self.assertEqual(target.read_bytes(), first)
            with gzip.open(target, "rt", encoding="utf-8") as lines:
                return [line.rstrip("\n").split("\t") for line in lines]

    def test_values_are_rounded_and_marks_are_read(self):
        rows = self.table(
            [
                ["B2", "Zwei  Wörter", "Two words", "348.6", "10.4567", "TR", "<LOD", "71.7", "-", "", "0.004", "0"],
                ["A1", "Sirup", "Syrup", "413", "0", "0", "0", "80", "30", "0", "0", "47.7"],
            ]
        )
        self.assertEqual(
            self.run_build(rows),
            [
                # Sorted by code; 2 kcal per gram of oligosaccharides taken off again
                ["A1", "Sirup", "Syrup", "318", "0", "0", "0", "80", "30", "0", "0"],
                # Traces are 0, a missing value is empty, names keep single spaces
                ["B2", "Zwei Wörter", "Two words", "349", "10.46", "0", "0", "71.7", "", "", "0"],
            ],
        )

    def test_another_file_is_refused(self):
        with self.assertRaises(SystemExit):
            self.run_build([["Code", "Name", "Name"], ["A1", "x", "y"]])


class RecipeNutritionTests(GroupSetupMixin, unittest.TestCase):
    def recipe(self, lines: list[str], servings: int = 4, title: str = "Probe") -> int:
        answer = self.alex.post(
            f"{self.base}/recipes",
            json={"title": title, "servings": servings, "ingredients": [{"text": line} for line in lines]},
        )
        self.assertEqual(answer.status_code, 201, answer.text)
        return answer.json()["id"]

    def nutrition(self, recipe_id: int) -> dict:
        answer = self.alex.get(f"{self.base}/recipes/{recipe_id}/nutrition")
        self.assertEqual(answer.status_code, 200, answer.text)
        return answer.json()

    def product(self, name: str) -> dict:
        return next(p for p in self.alex.get(f"{self.base}/products").json() if p["name"] == name)

    def unit(self, name: str) -> dict:
        return next(u for u in self.alex.get(f"{self.base}/units").json() if u["name"] == name)

    def states(self, result: dict) -> dict[str, str]:
        return {line["product"]: line["state"] for line in result["lines"]}

    def test_a_recipe_adds_up_as_calculated_by_hand(self):
        recipe = self.alex.post(f"{self.base}/recipes", json=SHAKSHUKA).json()
        result = self.nutrition(recipe["id"])
        # Per 100 g in the table:        kcal  protein  fat    sat.   carbs  sugar  fibre  salt
        #   olive oil  2 tbsp = 27.6 g    899   0        99.9   12     0      0      0      0
        #   onion      1 piece = 100 g     34   1.16     0.15   0.03   6.01   6.01   1.4    0.02
        #   tomatoes   800 g               22   0.95     0.11   0.02   3.25   3.25   1.3    0.01
        #   eggs       4 x 55 g = 220 g   135   13.18    9      2.44   0.34   0.34   0      0.39
        # Sum: 755.12 kcal, 37.76 g protein, 48.40 g fat, 8.87 g saturated, 32.76 g carbohydrate,
        # 11.8 g fibre, 0.96 g salt; a quarter of it is one portion. Cumin counts as nothing.
        portion = result["per_serving"]
        fibre = portion.pop("fibre")
        self.assertAlmostEqual(fibre, 2.95, delta=0.051)
        self.assertEqual(
            portion,
            {"kcal": 189, "protein": 9.4, "fat": 12.1, "saturated": 2.2, "carbs": 8.2, "sugar": 8.2, "salt": 0.2},
        )
        self.assertEqual((result["servings"], result["counted"], result["of"]), (4, 5, 5))
        self.assertEqual(
            self.states(result),
            {
                "Olivenöl": "counted",
                "Zwiebel": "counted",
                "Tomaten": "counted",
                "Kreuzkümmel": "nothing",
                "Eier": "counted",
                # Without an amount: to taste, neither counted nor missed
                "Salz": "to_taste",
            },
        )
        lines = {line["product"]: line for line in result["lines"]}
        self.assertEqual((lines["Olivenöl"]["grams"], lines["Olivenöl"]["kcal"]), (27.6, 248))
        self.assertEqual((lines["Eier"]["food"], lines["Eier"]["grams"]), ("Hühnerei roh", 220))
        # Foods from the names and typical weights: an estimate, and it says so
        self.assertTrue(result["estimated"])
        self.assertTrue(lines["Tomaten"]["estimated"])

    def test_what_cannot_be_counted_is_left_out_and_named(self):
        recipe_id = self.recipe(["500 g Mehl", "1 Becher Mehl", "Zucker", "2 Rehrücken", "1 Prise Zucker", "3 EL Tofu"])
        result = self.nutrition(recipe_id)
        states = [(line["product"], line["state"]) for line in result["lines"]]
        self.assertEqual(
            states,
            [
                ("Mehl", "counted"),
                # Nobody said what a tub of flour weighs
                ("Mehl", "no_weight"),
                ("Zucker", "no_amount"),
                ("Rehrücken", "no_food"),
                # A pinch of anything is 0.4 g
                ("Zucker", "counted"),
                # No density for tofu
                ("Tofu", "no_weight"),
            ],
        )
        self.assertEqual((result["counted"], result["of"]), (2, 6))
        self.assertEqual(result["per_serving"]["kcal"], round((500 * 3.48 + 0.4 * 4.0) / 4))

    def test_nothing_to_count_gives_no_values(self):
        result = self.nutrition(self.recipe(["2 Rehrücken", "Wasser"]))
        self.assertIsNone(result["per_serving"])
        self.assertEqual((result["counted"], result["of"]), (1, 2))
        self.assertFalse(result["estimated"])

    def test_what_the_household_says_about_a_product_comes_before_typical_weights(self):
        recipe_id = self.recipe(["2 Zwiebeln", "1 Packung Butter", "250 ml Milch"], servings=1)
        before = {line["product"]: line for line in self.nutrition(recipe_id)["lines"]}
        self.assertEqual((before["Zwiebeln"]["grams"], before["Zwiebeln"]["estimated"]), (200, True))
        self.assertEqual(before["Butter"]["grams"], 250)
        self.assertEqual(before["Milch"]["grams"], 257.5)
        # This household's onions are small: 1 piece = 60 g, said as a conversion of the product
        onions = self.product("Zwiebeln")["id"]
        self.alex.patch(f"{self.base}/products/{onions}", json={"stock_unit_id": self.unit("g")["id"]})
        put = self.alex.put(
            f"{self.base}/products/{onions}/units",
            json={"units": [{"unit_id": self.unit("Stück")["id"], "amount": "60"}]},
        )
        self.assertEqual(put.status_code, 200, put.text)
        after = {line["product"]: line for line in self.nutrition(recipe_id)["lines"]}
        self.assertEqual(after["Zwiebeln"]["grams"], 120)
        # The weight is the household's own now; the food still comes from the name
        self.assertTrue(after["Zwiebeln"]["estimated"])
        self.alex.put(f"{self.base}/products/{onions}/nutrition", json={"choice": "food", "code": "G480100"})
        self.assertFalse(self.nutrition(recipe_id)["lines"][0]["estimated"])

    def test_the_household_chooses_the_food_of_a_product(self):
        recipe_id = self.recipe(["200 g Rehrücken", "100 g Mehl", "10 g Zucker"], servings=1)
        venison = self.product("Rehrücken")
        self.assertEqual(
            venison["nutrition"], {"code": None, "name": None, "kcal": None, "nothing": False, "set": False}
        )
        flour = self.product("Mehl")
        self.assertEqual(
            flour["nutrition"],
            {"code": "C214100", "name": "Weizen Mehl, Type 405", "kcal": 348, "nothing": False, "set": False},
        )
        found = self.alex.get(f"{self.base}/nutrition/foods", params={"q": "reh rücken"}).json()
        self.assertEqual(found[0]["name"], "Reh Rücken, roh")
        self.assertEqual(set(found[0]) - {"code", "name"}, set(nutrition_data.FIELDS))
        chosen = self.alex.put(
            f"{self.base}/products/{venison['id']}/nutrition", json={"choice": "food", "code": found[0]["code"]}
        )
        self.assertEqual(chosen.status_code, 200, chosen.text)
        self.assertEqual((chosen.json()["name"], chosen.json()["set"]), ("Reh Rücken, roh", True))
        self.assertEqual(self.product("Rehrücken")["nutrition"], chosen.json())
        result = self.nutrition(recipe_id)
        self.assertEqual((result["counted"], result["of"]), (3, 3))
        full = result["per_serving"]["kcal"]

        # Another flour: its values count, and it is no longer an estimate
        self.alex.put(f"{self.base}/products/{flour['id']}/nutrition", json={"choice": "food", "code": "C213200"})
        line = self.nutrition(recipe_id)["lines"][1]
        self.assertEqual((line["food"], line["kcal"], line["estimated"]), ("Weizen Mehl, Type 1050", 352, False))
        # Counts as nothing, has no values, and back to what the name says
        sugar = self.product("Zucker")["id"]
        self.alex.put(f"{self.base}/products/{sugar}/nutrition", json={"choice": "nothing"})
        result = self.nutrition(recipe_id)
        self.assertEqual((self.states(result)["Zucker"], result["counted"]), ("nothing", 3))
        self.assertEqual(result["per_serving"]["kcal"], full - 40 + 4)
        self.alex.put(f"{self.base}/products/{sugar}/nutrition", json={"choice": "none"})
        result = self.nutrition(recipe_id)
        self.assertEqual((self.states(result)["Zucker"], result["counted"], result["of"]), ("no_food", 2, 3))
        self.assertEqual(self.product("Zucker")["nutrition"]["set"], True)
        back = self.alex.put(f"{self.base}/products/{sugar}/nutrition", json={"choice": "auto"}).json()
        self.assertEqual((back["code"], back["set"]), ("S111000", False))

    def test_wrong_choices_and_other_households(self):
        self.recipe(["100 g Mehl"])
        flour = self.product("Mehl")["id"]
        url = f"{self.base}/products/{flour}/nutrition"
        unknown = self.alex.put(url, json={"choice": "food", "code": "ZZZ"})
        self.assertEqual((unknown.status_code, unknown.json()["detail"]["code"]), (422, "food_unknown"))
        self.assertEqual(self.alex.put(url, json={"choice": "food"}).status_code, 422)
        self.assertEqual(self.alex.put(url, json={"choice": "maybe"}).status_code, 422)
        self.assertEqual(self.alex.get(f"{self.base}/nutrition/foods", params={"q": "m"}).status_code, 422)
        # Sam may, as a member; someone outside the household may not
        self.assertEqual(self.sam.put(url, json={"choice": "nothing"}).status_code, 200)
        self.env.create_user("kim")
        kim = self.env.client("kim")
        self.assertEqual(kim.put(url, json={"choice": "nothing"}).status_code, 404)
        self.assertEqual(kim.get(f"{self.base}/nutrition/foods", params={"q": "mehl"}).status_code, 404)

    def test_the_food_names_follow_the_language_of_the_household(self):
        group = self.alex.post("/v1/groups", json={"name": "Flat", "language": "en"}).json()
        base = f"/v1/groups/{group['id']}"
        recipe = self.alex.post(
            f"{base}/recipes", json={"title": "Eggs", "servings": 2, "ingredients": [{"text": "4 large eggs"}]}
        ).json()
        result = self.alex.get(f"{base}/recipes/{recipe['id']}/nutrition").json()
        self.assertEqual(result["lines"][0]["food"], "Chicken egg raw")
        self.assertEqual(result["per_serving"]["kcal"], round(220 * 1.35 / 2))
        found = self.alex.get(f"{base}/nutrition/foods", params={"q": "wheat flour 405"}).json()
        self.assertEqual(found[0]["name"], "Wheat flour, Type 405")

    def test_amounts_are_exact_before_they_are_weighed(self):
        recipe_id = self.recipe(["1/3 kg Mehl"], servings=1)
        line = self.nutrition(recipe_id)["lines"][0]
        self.assertEqual(line["grams"], round(float(Fraction(1000, 3)), 1))
