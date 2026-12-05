"""One apple, three apples: which names are one product, and what a household's lines make of it."""

import json
import unittest
from pathlib import Path

from app.services import word_forms
from app.services.ingredient_parser import name_key
from tests.support import GroupSetupMixin

CASES = Path(__file__).parent / "data" / "word_forms.tsv"


def cases() -> list[tuple[str, str, bool]]:
    found = []
    for line in CASES.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        a, b, verdict = line.split("\t")
        assert verdict in ("same", "two"), line
        found.append((a, b, verdict == "same"))
    return found


class WordFormListTests(unittest.TestCase):
    def test_every_pair_is_judged_as_the_list_says(self):
        wrong = [
            f"{a} / {b}: {'two' if same else 'same'}"
            for a, b, same in cases()
            if word_forms.same(name_key(a), name_key(b)) != same or word_forms.same(name_key(b), name_key(a)) != same
        ]
        self.assertEqual(wrong, [])

    def test_the_list_is_long_enough_and_names_every_exception(self):
        listed = cases()
        self.assertGreaterEqual(len(listed), 50)
        two = {tuple(sorted((name_key(a), name_key(b)))) for a, b, same in listed if not same}
        self.assertLessEqual(word_forms._TWO_THINGS, two)

    def test_which_of_two_is_the_plural(self):
        self.assertTrue(word_forms.is_plural_of("äpfel", "apfel"))
        self.assertFalse(word_forms.is_plural_of("apfel", "äpfel"))
        self.assertTrue(word_forms.is_plural_of("rote zwiebeln", "rote zwiebel"))


class ProductFormTests(GroupSetupMixin, unittest.TestCase):
    def products(self) -> dict[str, dict]:
        return {product["name"]: product for product in self.alex.get(f"{self.base}/products").json()}

    def recipe(self, title: str, *lines: str) -> dict:
        body = {"title": title, "servings": 4, "ingredients": [{"text": line} for line in lines], "steps": []}
        response = self.alex.post(f"{self.base}/recipes", json=body)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_the_plural_of_a_product_means_that_product(self):
        self.alex.post(f"{self.base}/pantry/purchase", json={"text": "6 Äpfel"})
        strudel = self.recipe("Strudel", "1 Apfel", "3 Äpfel", "2 Eier", "1 Ei")
        products = self.products()
        self.assertEqual(sorted(products), ["Eier", "Äpfel"])
        # The product stays written as it was first; it knows both forms from then on
        self.assertEqual((products["Äpfel"]["singular"], products["Äpfel"]["plural"]), ("Apfel", "Äpfel"))
        self.assertEqual((products["Eier"]["singular"], products["Eier"]["plural"]), ("Ei", "Eier"))
        first = strudel["ingredients"][0]
        self.assertEqual(
            first["product"], {"id": products["Äpfel"]["id"], "name": "Äpfel", "singular": "Apfel", "plural": "Äpfel"}
        )
        # The pantry's apples cover the recipe's
        self.assertTrue(first["stock"]["present"])
        self.assertEqual({line["product"]["id"] for line in strudel["ingredients"][:2]}, {products["Äpfel"]["id"]})

    def test_the_shopping_list_adds_both_forms_up(self):
        self.alex.post(f"{self.base}/shopping", json={"text": "2 Zwiebeln"})
        self.alex.post(f"{self.base}/shopping", json={"text": "1 Zwiebel"})
        items = self.alex.get(f"{self.base}/shopping").json()["items"]
        self.assertEqual([(item["amount"], item["product"]["name"]) for item in items], [("3", "Zwiebeln")])
        self.assertEqual((items[0]["product"]["singular"], items[0]["product"]["plural"]), ("Zwiebel", "Zwiebeln"))

    def test_two_new_names_in_one_recipe_are_one_product(self):
        recipe = self.recipe("Salat", "1 Tomate", "3 Tomaten", "1 Kohl", "1 kg Kohle")
        ids = [line["product"]["id"] for line in recipe["ingredients"]]
        self.assertEqual(ids[0], ids[1])
        # Cabbage is not charcoal
        self.assertNotEqual(ids[2], ids[3])
        self.assertEqual(sorted(self.products()), ["Kohl", "Kohle", "Tomate"])

    def test_the_preview_of_a_line_knows_the_product_in_the_other_number(self):
        self.recipe("Strudel", "1 Apfel")
        preview = self.alex.post(f"{self.base}/recipes/parse", json={"lines": ["3 Äpfel", "2 Birnen"]}).json()
        self.assertEqual([line["known"] for line in preview], [True, False])
        # Asking changes nothing
        self.assertIsNone(self.products()["Apfel"]["plural"])

    def test_products_from_before_name_each_other_and_keep_both_forms_when_merged(self):
        # Two products that are one thing, as an import or an earlier version left them
        with self.env.SessionLocal() as db:
            from app.models.product import Product

            for name in ("Zitrone", "Zitronen", "Reis"):
                db.add(Product(group_id=self.gid, name=name, name_key=name.casefold()))
            db.commit()
        products = self.products()
        self.assertEqual(products["Zitrone"]["same_as"], products["Zitronen"]["id"])
        self.assertEqual(products["Zitronen"]["same_as"], products["Zitrone"]["id"])
        self.assertIsNone(products["Reis"]["same_as"])
        # A line still finds the product that is written exactly so
        recipe = self.recipe("Limonade", "1 Zitrone", "2 Zitronen")
        self.assertEqual(
            [line["product"]["id"] for line in recipe["ingredients"]],
            [products["Zitrone"]["id"], products["Zitronen"]["id"]],
        )
        merged = self.alex.post(
            f"{self.base}/products/{products['Zitronen']['id']}/merge", json={"into": products["Zitrone"]["id"]}
        )
        self.assertEqual(merged.status_code, 200, merged.text)
        lemon = self.products()["Zitrone"]
        self.assertEqual((lemon["singular"], lemon["plural"], lemon["same_as"]), ("Zitrone", "Zitronen", None))
        # Renamed, it forgets them
        self.alex.patch(f"{self.base}/products/{lemon['id']}", json={"name": "Bio-Zitrone"})
        renamed = self.products()["Bio-Zitrone"]
        self.assertEqual((renamed["singular"], renamed["plural"]), (None, None))

    def test_both_forms_move_with_the_household(self):
        self.recipe("Strudel", "1 Apfel", "3 Äpfel")
        export = self.alex.get(f"{self.base}/export.json").json()
        apple = next(product for product in export["products"] if product["name"] == "Apfel")
        self.assertEqual((apple["singular"], apple["plural"]), ("Apfel", "Äpfel"))
        imported = self.alex.post("/v1/groups/import", content=json.dumps(export).encode())
        self.assertEqual(imported.status_code, 201, imported.text)
        products = self.alex.get(f"/v1/groups/{imported.json()['group_id']}/products").json()
        self.assertEqual([(p["singular"], p["plural"]) for p in products], [("Apfel", "Äpfel")])
