"""Who eats with a household, what they avoid, and which recipes that touches."""

import unittest

from app.services.food_groups import CATALOG, covers, suggest
from tests.support import PASSWORD, GroupSetupMixin, accept


class FoodGroupTests(unittest.TestCase):
    def test_names_suggest_their_groups(self):
        cases = {
            "Champignons": ["mushrooms"],
            "Räucherlachs": ["fish"],
            "Weizenmehl": ["gluten"],
            "Mandelmehl": ["nuts"],
            "Butter": ["milk"],
            "Erdnussbutter": ["peanuts"],
            "Hühnereier": ["eggs"],
            "Reis": [],
            "Muskatnuss": [],
            "Kokosmilch": [],
            "Schweinefleisch": ["meat", "pork"],
            "Hähnchenbrustfilet": ["meat", "poultry"],
            "Knoblauch": ["garlic"],
            "Olivenöl": [],
            "Mandeln, gehackt": ["nuts"],
            "Rotwein": ["sulphites", "alcohol"],
            "Weintrauben": [],
            "chicken breast": ["meat", "poultry"],
            "eggs": ["eggs"],
            # What looked like a group and was not
            "Öl zum Braten": [],
            "Rapsöl zum Anbraten": [],
            "Schweinebraten": ["meat", "pork"],
            "Butterschmalz": ["milk"],
            "Schweineschmalz": ["meat", "pork"],
            "Gänseschmalz": ["meat", "poultry"],
            "Gerstenmalz": ["gluten"],
        }
        for name, groups in cases.items():
            with self.subTest(name=name):
                self.assertEqual(suggest(name), groups)

    def test_meat_covers_its_parts(self):
        self.assertTrue(covers("meat", {"pork"}))
        self.assertTrue(covers("meat", {"meat"}))
        self.assertFalse(covers("pork", {"meat", "beef"}))
        self.assertFalse(covers("meat", {"fish"}))

    def test_the_fourteen_allergens_are_there(self):
        self.assertEqual(sum(1 for group in CATALOG if group.allergen), 14)


class TasteTests(GroupSetupMixin, unittest.TestCase):
    def recipe(self, title: str, lines: list[str]) -> dict:
        response = self.alex.post(
            f"{self.base}/recipes", json={"title": title, "ingredients": [{"text": line} for line in lines]}
        )
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def eaters(self, client=None) -> list[dict]:
        return (client or self.alex).get(f"{self.base}/eaters").json()

    def eater(self, name: str) -> dict:
        return next(eater for eater in self.eaters() if eater["name"] == name)

    def avoid(self, name: str, *items: dict) -> dict:
        response = self.alex.put(f"{self.base}/eaters/{self.eater(name)['id']}/dislikes", json={"items": list(items)})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_members_eat_with_the_household_and_others_can_be_added(self):
        self.assertEqual(
            [(e["name"], e["member"], e["me"]) for e in self.eaters()], [("Alex", True, True), ("Sam", True, False)]
        )
        child = self.sam.post(f"{self.base}/eaters", json={"name": "  Emma "})
        self.assertEqual((child.status_code, child.json()["name"], child.json()["member"]), (201, "Emma", False))
        renamed = self.alex.patch(f"{self.base}/eaters/{child.json()['id']}", json={"name": "Emmi"})
        self.assertEqual(renamed.json()["name"], "Emmi")
        # A member is named after their account and leaves with it
        sam = self.eater("Sam")
        for method, body in (("PATCH", {"name": "Samuel"}), ("DELETE", None)):
            refused = self.alex.request(method, f"{self.base}/eaters/{sam['id']}", json=body)
            self.assertEqual((refused.status_code, refused.json()["detail"]["code"]), (422, "eater_member"))
        self.assertEqual(self.alex.delete(f"{self.base}/eaters/{child.json()['id']}").status_code, 204)
        self.assertEqual([e["name"] for e in self.eaters()], ["Alex", "Sam"])

    def test_a_member_who_leaves_no_longer_counts_and_comes_back_with_their_dislikes(self):
        self.avoid("Sam", {"food_group": "mushrooms"})
        self.recipe("Pilzrisotto", ["300 g Champignons", "200 g Reis"])
        self.alex.patch(f"{self.base}/members/{self.sam_id}", json={"active": False})
        self.assertEqual([e["name"] for e in self.eaters()], ["Alex"])
        self.assertEqual(self.alex.get(f"{self.base}/recipes").json()[0]["tastes"], [])
        self.alex.patch(f"{self.base}/members/{self.sam_id}", json={"active": True})
        self.assertEqual(self.eater("Sam")["dislikes"][0]["food_group"], "mushrooms")
        self.assertEqual(len(self.alex.get(f"{self.base}/recipes").json()[0]["tastes"]), 1)

    def test_recipes_say_whom_they_do_not_suit(self):
        child = self.alex.post(f"{self.base}/eaters", json={"name": "Emma"}).json()
        self.avoid("Emma", {"food_group": "mushrooms"}, {"food_group": "nuts", "level": "allergy"})
        self.avoid("Sam", {"food_group": "meat"})
        risotto = self.recipe("Pilzrisotto", ["300 g Champignons", "200 g Reis", "1 Steinpilz"])
        pesto = self.recipe("Pesto", ["50 g Pinienkerne", "30 g Walnüsse", "1 Bund Basilikum"])
        gulasch = self.recipe("Gulasch", ["1 kg Rindfleisch", "500 g Zwiebeln"])
        bread = self.recipe("Brot", ["500 g Mehl"])
        # The list says whom a recipe does not suit; the recipe's page also which lines
        listed = {r["title"]: r["tastes"] for r in self.alex.get(f"{self.base}/recipes").json()}
        self.assertEqual(
            listed["Pilzrisotto"],
            [{"eater_id": child["id"], "name": "Emma", "level": "dislike", "items": [], "details": []}],
        )
        self.assertEqual([(e["name"], e["level"]) for e in listed["Pesto"]], [("Emma", "allergy")])
        self.assertEqual([e["name"] for e in listed["Gulasch"]], ["Sam"])
        self.assertEqual(listed["Brot"], [])

        def page(recipe: dict) -> list[tuple]:
            tastes = self.sam.get(f"{self.base}/recipes/{recipe['id']}").json()["tastes"]
            return [(e["name"], e["level"], e["items"]) for e in tastes]

        self.assertEqual(page(risotto), [("Emma", "dislike", ["Champignons", "Steinpilz"])])
        self.assertEqual(page(pesto), [("Emma", "allergy", ["Walnüsse"])])
        self.assertEqual(page(gulasch), [("Sam", "dislike", ["Rindfleisch"])])
        self.assertEqual(page(bread), [])
        # "What can I cook?" puts what suits everyone first, an allergy last
        order = [s["recipe"]["title"] for s in self.alex.get(f"{self.base}/plan/suggestions").json()]
        self.assertEqual(order[0], "Brot")
        self.assertEqual(order[-1], "Pesto")
        self.assertEqual(set(order[1:3]), {"Gulasch", "Pilzrisotto"})

    def test_what_stands_in_for_meat_is_not_avoided_as_meat(self):
        """As reported: "Vegane Buletten" were marked for people who eat no meat."""
        self.avoid("Sam", {"food_group": "meat"})
        vegan = self.recipe(
            "Vegane Buletten",
            ["150 g feines Sojagranulat oder 500 g veganes frisches Hack", "1 Dose Kidneybohnen", "2 Zwiebeln"],
        )
        other = self.recipe("Veganes Chili", ["300 g veganes Hack", "200 g vegetarische Würstchen"])
        real = self.recipe("Buletten", ["500 g Rinderhack", "1 Ei"])
        listed = {r["title"]: r["tastes"] for r in self.alex.get(f"{self.base}/recipes").json()}
        self.assertEqual((listed["Vegane Buletten"], listed["Veganes Chili"]), ([], []))
        self.assertEqual([e["name"] for e in listed["Buletten"]], ["Sam"])
        for recipe in (vegan, other):
            self.assertEqual(self.sam.get(f"{self.base}/recipes/{recipe['id']}").json()["tastes"], [])
        # The alternative with its own amount is a note of the line, not part of the product
        line = self.sam.get(f"{self.base}/recipes/{vegan['id']}").json()["ingredients"][0]
        self.assertEqual(
            (line["product"]["name"], line["note"]), ("feines Sojagranulat", "oder 500 g veganes frisches Hack")
        )
        # Why the real ones are marked: the product counts as meat
        (taste,) = self.sam.get(f"{self.base}/recipes/{real['id']}").json()["tastes"]
        (detail,) = taste["details"]
        self.assertEqual((detail["name"], detail["groups"], detail["products"]), ("Rinderhack", ["meat"], []))

    def test_a_disliked_product_is_not_its_substitute(self):
        self.recipe("Bolognese", ["500 g Hackfleisch"])
        products = {p["name"]: p["id"] for p in self.alex.get(f"{self.base}/products").json()}
        self.avoid("Sam", {"product_id": products["Hackfleisch"]})
        vegan = self.recipe("Vegane Bolognese", ["300 g veganes Hackfleisch"])
        mixed = self.recipe("Lasagne", ["400 g gemischtes Hackfleisch"])
        self.assertEqual(self.sam.get(f"{self.base}/recipes/{vegan['id']}").json()["tastes"], [])
        (taste,) = self.sam.get(f"{self.base}/recipes/{mixed['id']}").json()["tastes"]
        self.assertEqual(taste["details"][0]["products"], ["Hackfleisch"])
        self.assertEqual(taste["details"][0]["groups"], [])
        # Someone who avoids the substitute itself still finds it
        products = {p["name"]: p["id"] for p in self.alex.get(f"{self.base}/products").json()}
        self.avoid("Alex", {"product_id": products["veganes Hackfleisch"]})
        tastes = self.sam.get(f"{self.base}/recipes/{vegan['id']}").json()["tastes"]
        self.assertEqual([taste["name"] for taste in tastes], ["Alex"])

    def test_a_product_can_be_told_its_groups(self):
        self.avoid("Sam", {"food_group": "milk", "level": "allergy"})
        self.recipe("Kokoscurry", ["400 ml Kokosmilch", "1 Soja-Kochsahne"])
        products = {p["name"]: p for p in self.alex.get(f"{self.base}/products").json()}
        oat = products["Soja-Kochsahne"]
        self.assertEqual((oat["food_groups"], oat["food_groups_set"]), (["soy", "milk"], False))
        self.assertEqual(len(self.alex.get(f"{self.base}/recipes").json()[0]["tastes"]), 1)
        # Said otherwise: it is not milk
        told = self.alex.put(f"{self.base}/products/{oat['id']}/food-groups", json={"food_groups": ["soy", "soy"]})
        self.assertEqual(told.json(), ["soy"])
        self.assertEqual(self.alex.get(f"{self.base}/recipes").json()[0]["tastes"], [])
        products = {p["name"]: p for p in self.alex.get(f"{self.base}/products").json()}
        self.assertEqual(
            (products["Soja-Kochsahne"]["food_groups"], products["Soja-Kochsahne"]["food_groups_set"]), (["soy"], True)
        )
        # Nothing at all is something to say too
        self.alex.put(f"{self.base}/products/{oat['id']}/food-groups", json={"food_groups": []})
        self.assertEqual(self.alex.get(f"{self.base}/products").json()[0]["food_groups"], [])
        # And back to what the name says
        back = self.alex.put(f"{self.base}/products/{oat['id']}/food-groups", json={"food_groups": None})
        self.assertEqual(back.json(), ["soy", "milk"])
        unknown = self.alex.put(f"{self.base}/products/{oat['id']}/food-groups", json={"food_groups": ["kryptonite"]})
        self.assertEqual((unknown.status_code, unknown.json()["detail"]["code"]), (422, "food_group_unknown"))

    def test_a_single_product_can_be_avoided(self):
        self.recipe("Salat", ["1 Gurke", "1 Tomate"])
        cucumber = next(p for p in self.alex.get(f"{self.base}/products").json() if p["name"] == "Gurke")
        sam = self.avoid("Sam", {"product_id": cucumber["id"]}, {"product_id": cucumber["id"], "level": "allergy"})
        self.assertEqual(
            sam["dislikes"], [{"product_id": cucumber["id"], "food_group": None, "name": "Gurke", "level": "allergy"}]
        )
        salad = self.alex.get(f"{self.base}/recipes").json()[0]
        tastes = self.alex.get(f"{self.base}/recipes/{salad['id']}").json()["tastes"]
        self.assertEqual([(t["name"], t["items"]) for t in tastes], [("Sam", ["Gurke"])])
        # Merged into another name, the dislike goes along
        self.alex.post(f"{self.base}/shopping", json={"text": "Salatgurken"})
        cucumbers = next(p for p in self.alex.get(f"{self.base}/products").json() if p["name"] == "Salatgurken")
        self.alex.post(f"{self.base}/products/{cucumber['id']}/merge", json={"into": cucumbers["id"]})
        self.assertEqual(self.eater("Sam")["dislikes"][0]["name"], "Salatgurken")
        # Wrong ways to say it
        sam_id = self.eater("Sam")["id"]
        for items, code in (
            ([{"product_id": cucumbers["id"], "food_group": "fish"}], "dislike_target"),
            ([{}], "dislike_target"),
            ([{"food_group": "kryptonite"}], "food_group_unknown"),
        ):
            with self.subTest(items=items):
                wrong = self.alex.put(f"{self.base}/eaters/{sam_id}/dislikes", json={"items": items})
                self.assertEqual((wrong.status_code, wrong.json()["detail"]["code"]), (422, code))
        level = self.alex.put(
            f"{self.base}/eaters/{sam_id}/dislikes", json={"items": [{"food_group": "fish", "level": "hate"}]}
        )
        self.assertEqual(level.status_code, 422)

    def test_a_product_can_be_avoided_by_its_name(self):
        self.recipe("Salat", ["1 Gurke"])
        cucumber = next(p for p in self.alex.get(f"{self.base}/products").json() if p["name"] == "Gurke")
        # A name the household knows is that product; a new one becomes a product
        sam = self.avoid("Sam", {"product_name": " gurke "}, {"product_name": "Rosinen", "level": "allergy"})
        raisins = next(p for p in self.alex.get(f"{self.base}/products").json() if p["name"] == "Rosinen")
        self.assertEqual(
            [(d["product_id"], d["name"], d["level"]) for d in sam["dislikes"]],
            [(cucumber["id"], "Gurke", "dislike"), (raisins["id"], "Rosinen", "allergy")],
        )
        self.assertEqual([d["name"] for d in self.eater("Sam")["dislikes"]], ["Gurke", "Rosinen"])
        sam_id = self.eater("Sam")["id"]
        for items in ([{"product_name": "  "}], [{"product_name": "Gurke", "food_group": "fish"}]):
            with self.subTest(items=items):
                wrong = self.alex.put(f"{self.base}/eaters/{sam_id}/dislikes", json={"items": items})
                self.assertEqual((wrong.status_code, wrong.json()["detail"]["code"]), (422, "dislike_target"))

    def test_a_product_counts_where_a_line_names_it(self):
        """A dislike typed as "Öl zum Braten" is a product of that name; recipes write it in many ways."""
        for title, line in (
            ("Schnitzel", "2 EL Öl zum Braten"),
            ("Puffer", "Öl (zum Braten)"),
            ("Salat", "2 EL Öl"),
            ("Shakshuka", "2 EL Olivenöl"),
            ("Palatschinken", "Öl für die Pfanne"),
        ):
            self.recipe(title, [line, "1 Ei"])

        def not_for_sam() -> list[str]:
            listed = self.alex.get(f"{self.base}/recipes").json()
            return sorted(r["title"] for r in listed if any(t["name"] == "Sam" for t in r["tastes"]))

        self.avoid("Sam", {"product_name": "Öl zum Braten"})
        self.assertEqual(not_for_sam(), ["Puffer", "Schnitzel"])
        schnitzel = next(r for r in self.alex.get(f"{self.base}/recipes").json() if r["title"] == "Schnitzel")
        tastes = self.alex.get(f"{self.base}/recipes/{schnitzel['id']}").json()["tastes"]
        # The line's product, so the recipe marks the line
        self.assertEqual([(t["name"], t["items"]) for t in tastes], [("Sam", ["Öl"])])
        # "Öl" is oil in every line that names it as a word, not in "Olivenöl"
        self.avoid("Sam", {"product_name": "Öl"})
        self.assertEqual(not_for_sam(), ["Palatschinken", "Puffer", "Salat", "Schnitzel"])

    def test_names_match_whole_words(self):
        from app.services.taste_service import names_match

        cases = (
            ("öl zum braten", "öl", "zum braten", True),
            ("öl zum braten", "öl zum braten", "", True),
            ("öl zum braten", "öl", "", False),
            ("öl zum braten", "öl", "etwas, zum braten", False),
            ("öl", "öl zum braten", "", True),
            ("öl", "olivenöl", "", False),
            ("champignons", "braune champignons", "", True),
            ("butter", "öl", "statt butter", False),
            ("", "öl", "", False),
        )
        for key, name, note, expected in cases:
            with self.subTest(key=key, name=name, note=note):
                self.assertEqual(names_match(key, name, note), expected)

    def test_a_new_member_eats_with_the_household(self):
        invite = self.alex.post(f"{self.base}/invites").json()
        accept(self.env.client(None), invite["url"], username="kim", display_name="Kim", password=PASSWORD)
        self.assertEqual([e["name"] for e in self.eaters()], ["Alex", "Sam", "Kim"])

    def test_a_deleted_account_takes_its_dislikes_along(self):
        self.avoid("Sam", {"food_group": "nuts", "level": "allergy"})
        data = self.sam.get("/v1/account/export.json").json()
        self.assertEqual(
            data["dislikes"], [{"group_id": self.gid, "product": None, "food_group": "nuts", "level": "allergy"}]
        )
        deleted = self.sam.request("DELETE", "/v1/account", json={"password": PASSWORD})
        self.assertEqual(deleted.status_code, 204, deleted.text)
        self.assertEqual([e["name"] for e in self.eaters()], ["Alex"])
        from sqlalchemy import func, select

        from app.models.taste import Dislike, Eater

        with self.env.SessionLocal() as db:
            self.assertEqual(db.scalar(select(func.count()).select_from(Dislike)), 0)
            self.assertEqual(db.scalar(select(func.count()).select_from(Eater).where(Eater.user_id == self.sam_id)), 0)


if __name__ == "__main__":
    unittest.main()
