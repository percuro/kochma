"""The shopping list: typed lines, merging, ticking by two people, and the catalogue behind it."""

import unittest

from tests.support import ApiTestEnvironment, GroupSetupMixin


def shown(items: list[dict]) -> list[tuple]:
    return [(i["amount"], i["unit"]["name"] if i["unit"] else None, i["product"]["name"], i["note"]) for i in items]


class ShoppingTests(GroupSetupMixin, unittest.TestCase):
    def add(self, text: str, client=None, **headers) -> dict:
        response = (client or self.alex).post(f"{self.base}/shopping", json={"text": text}, headers=headers)
        self.assertIn(response.status_code, (200, 201), response.text)
        return response.json()

    def items(self, client=None) -> list[dict]:
        return (client or self.alex).get(f"{self.base}/shopping").json()["items"]

    def test_typed_lines(self):
        self.add("2 l Milch")
        self.add("Brot", self.sam)
        self.add("1 Packung Butter, gesalzen")
        self.assertEqual(
            shown(self.items(self.sam)),
            [("2", "l", "Milch", None), (None, None, "Brot", None), ("1", "Packung", "Butter", "gesalzen")],
        )

    def test_amounts_that_add_up_are_one_line(self):
        self.add("500 g Mehl")
        self.add("0,7 kg mehl", self.sam)
        self.add("2 Zitronen")
        self.add("1 Zitronen")
        self.add("Salz")
        self.add("Salz", self.sam)
        self.assertEqual(
            shown(self.items()),
            [("1200", "g", "Mehl", None), ("3", None, "Zitronen", None), (None, None, "Salz", None)],
        )

    def test_amounts_that_do_not_add_up_stay_apart(self):
        self.add("1 Dose Tomaten")
        self.add("400 g Tomaten")
        self.add("Tomaten")
        self.add("250 ml Sahne")
        self.add("200 g Sahne")
        self.assertEqual(
            shown(self.items()),
            [
                ("1", "Dose", "Tomaten", None),
                ("400", "g", "Tomaten", None),
                (None, None, "Tomaten", None),
                ("250", "ml", "Sahne", None),
                ("200", "g", "Sahne", None),
            ],
        )

    def test_a_ticked_line_is_done_and_not_added_to(self):
        milk = self.add("1 l Milch")
        ticked = self.sam.patch(f"{self.base}/shopping/{milk['id']}", json={"checked": True}).json()
        self.assertEqual((ticked["checked"], ticked["version"]), (True, 1))
        self.add("1 l Milch")
        self.assertEqual([(i["amount"], i["checked"]) for i in self.items()], [("1", True), ("1", False)])
        # Both may tick and untick at any time, whatever version they have seen
        self.assertFalse(
            self.alex.patch(f"{self.base}/shopping/{milk['id']}", json={"checked": False}).json()["checked"]
        )
        cleared = self.sam.post(f"{self.base}/shopping/clear-checked").json()
        self.assertEqual(cleared, {"removed": 0})
        self.alex.patch(f"{self.base}/shopping/{milk['id']}", json={"checked": True})
        self.assertEqual(self.sam.post(f"{self.base}/shopping/clear-checked").json(), {"removed": 1})
        self.assertEqual(len(self.items()), 1)

    def test_what_is_ticked_counts_as_bought(self):
        def bought() -> dict[str, int]:
            return {p["name"]: p["times_bought"] for p in self.alex.get(f"{self.base}/products").json()}

        milk, bread = self.add("2 l Milch"), self.add("Brot")
        for client in (self.alex, self.sam):  # both tick it: bought once
            client.patch(f"{self.base}/shopping/{milk['id']}", json={"checked": True})
        self.alex.patch(f"{self.base}/shopping/{bread['id']}", json={"checked": True})
        self.alex.patch(f"{self.base}/shopping/{bread['id']}", json={"checked": False})
        self.assertEqual(bought(), {"Milch": 1, "Brot": 0})
        # The list is emptied, the count stays; two names for one thing are counted together
        self.alex.post(f"{self.base}/shopping/clear-checked")
        cream = self.add("Vollmilch")
        self.alex.patch(f"{self.base}/shopping/{cream['id']}", json={"checked": True})
        into = f"{self.base}/products/{cream['product']['id']}/merge"
        self.assertEqual(self.alex.post(into, json={"into": milk["product"]["id"]}).status_code, 200)
        self.assertEqual(bought(), {"Milch": 2, "Brot": 0})

    def test_a_change_made_elsewhere_is_not_overwritten(self):
        milk = self.add("1 l Milch")
        url = f"{self.base}/shopping/{milk['id']}"
        changed = self.sam.patch(url, json={"text": "2 l Hafermilch", "version": milk["version"]}).json()
        self.assertEqual((changed["product"]["name"], changed["amount"], changed["version"]), ("Hafermilch", "2", 2))
        # Alex changes the line as it was before Sam's change
        stale = self.alex.patch(url, json={"text": "3 l Milch", "version": milk["version"]})
        self.assertEqual((stale.status_code, stale.json()["detail"]["code"]), (409, "changed_elsewhere"))
        self.assertEqual(stale.json()["detail"]["params"], {"version": 2})
        self.assertEqual(shown(self.items()), [("2", "l", "Hafermilch", None)])
        # Without a version nothing is changed either
        self.assertEqual(self.alex.patch(url, json={"text": "3 l Milch"}).status_code, 409)

    def test_a_line_someone_else_removed(self):
        milk = self.add("1 l Milch")
        self.assertEqual(self.sam.delete(f"{self.base}/shopping/{milk['id']}").status_code, 204)
        gone = self.alex.patch(f"{self.base}/shopping/{milk['id']}", json={"checked": True})
        self.assertEqual((gone.status_code, gone.json()["detail"]["code"]), (404, "item_not_found"))

    def test_a_line_sent_twice_is_added_once(self):
        first = self.add("500 g Mehl", **{"Idempotency-Key": "line-0001"})
        again = self.alex.post(
            f"{self.base}/shopping", json={"text": "500 g Mehl"}, headers={"Idempotency-Key": "line-0001"}
        )
        self.assertEqual((again.status_code, again.headers["Idempotent-Replayed"]), (200, "true"))
        self.assertEqual(again.json()["id"], first["id"])
        self.assertEqual(shown(self.items()), [("500", "g", "Mehl", None)])


class CatalogTests(GroupSetupMixin, unittest.TestCase):
    def test_a_household_starts_with_units_and_aisles_in_its_language(self):
        units = {u["name"]: (u["kind"], u["factor"], u["plural"]) for u in self.sam.get(f"{self.base}/units").json()}
        self.assertEqual(units["kg"], ("mass", "1000", None))
        self.assertEqual(units["EL"], ("volume", "15", None))
        self.assertEqual(units["Zehe"], ("count", None, "Zehen"))
        aisles = self.sam.get(f"{self.base}/aisles").json()
        self.assertEqual((aisles[0]["name"], aisles[0]["position"], len(aisles)), ("Obst und Gemüse", 0, 10))
        english = self.alex.post("/v1/groups", json={"name": "Flat", "language": "en"}).json()
        self.assertEqual(english["language"], "en")
        names = [u["name"] for u in self.alex.get(f"/v1/groups/{english['id']}/units").json()]
        self.assertIn("tbsp", names)
        self.assertNotIn("EL", names)
        self.assertEqual(self.alex.get(f"/v1/groups/{english['id']}/aisles").json()[0]["name"], "Fruit and vegetables")

    def test_the_language_of_the_account_is_the_default(self):
        self.alex.patch("/v1/auth/me", json={"locale": "de"})
        group = self.alex.post("/v1/groups", json={"name": "Zweitwohnung"}).json()
        self.assertEqual(group["language"], "de")

    def test_aisles_are_named_and_ordered_by_the_household(self):
        aisles = self.alex.get(f"{self.base}/aisles").json()
        added = self.sam.post(f"{self.base}/aisles", json={"name": " Drogerie "})
        self.assertEqual((added.status_code, added.json()["name"], added.json()["position"]), (201, "Drogerie", 10))
        ids = [added.json()["id"], *[a["id"] for a in aisles]]
        ordered = self.sam.put(f"{self.base}/aisles/order", json={"ids": ids}).json()
        self.assertEqual([a["name"] for a in ordered][:2], ["Drogerie", "Obst und Gemüse"])
        # An order made from an old list (an aisle is missing) is refused
        stale = self.alex.put(f"{self.base}/aisles/order", json={"ids": ids[1:]})
        self.assertEqual((stale.status_code, stale.json()["detail"]["code"]), (409, "aisles_changed"))
        renamed = self.alex.patch(f"{self.base}/aisles/{ids[0]}", json={"name": "Drogerie und Apotheke"}).json()
        self.assertEqual(renamed["name"], "Drogerie und Apotheke")

    def test_a_product_remembers_its_aisle(self):
        aisle = self.alex.get(f"{self.base}/aisles").json()[2]
        milk = self.alex.post(f"{self.base}/shopping", json={"text": "1 l Milch"}).json()
        self.assertIsNone(milk["aisle_id"])
        product = self.sam.patch(f"{self.base}/products/{milk['product']['id']}", json={"aisle_id": aisle["id"]}).json()
        self.assertEqual(product["aisle_id"], aisle["id"])
        self.alex.post(f"{self.base}/shopping/clear-checked")
        again = self.sam.post(f"{self.base}/shopping", json={"text": "Milch"}).json()
        self.assertEqual(again["aisle_id"], aisle["id"])
        # A deleted aisle leaves its products without one
        self.assertEqual(self.alex.delete(f"{self.base}/aisles/{aisle['id']}").status_code, 204)
        self.assertIsNone(self.alex.get(f"{self.base}/shopping").json()["items"][0]["aisle_id"])
        unknown = self.alex.patch(f"{self.base}/products/{milk['product']['id']}", json={"aisle_id": aisle["id"]})
        self.assertEqual(unknown.status_code, 404)

    def test_two_names_for_one_thing_are_merged(self):
        recipe = {"title": "Zwiebelkuchen", "ingredients": [{"text": "1 kg Zwiebeln"}]}
        self.alex.post(f"{self.base}/recipes", json=recipe)
        # "Zwiebel" would be taken for the same product by itself (test_word_forms); another name is not
        self.alex.post(f"{self.base}/shopping", json={"text": "2 Speisezwiebel"})
        products = {p["name"]: p for p in self.alex.get(f"{self.base}/products").json()}
        plural, singular = products["Zwiebeln"], products["Speisezwiebel"]
        # Renaming one into the other says so instead of making two of the same name
        taken = self.alex.patch(f"{self.base}/products/{singular['id']}", json={"name": "zwiebeln"})
        self.assertEqual((taken.status_code, taken.json()["detail"]["code"]), (409, "product_exists"))
        self.assertEqual(taken.json()["detail"]["params"]["other_id"], plural["id"])
        in_use = self.alex.delete(f"{self.base}/products/{plural['id']}")
        self.assertEqual((in_use.status_code, in_use.json()["detail"]["code"]), (409, "product_in_use"))

        merged = self.sam.post(f"{self.base}/products/{singular['id']}/merge", json={"into": plural["id"]})
        self.assertEqual(merged.status_code, 200, merged.text)
        self.assertEqual([p["name"] for p in self.alex.get(f"{self.base}/products").json()], ["Zwiebeln"])
        self.assertEqual(self.alex.get(f"{self.base}/shopping").json()["items"][0]["product"]["name"], "Zwiebeln")
        same = self.alex.post(f"{self.base}/products/{plural['id']}/merge", json={"into": plural["id"]})
        self.assertEqual(same.status_code, 422)

    def test_an_unused_product_can_be_renamed_and_deleted(self):
        item = self.alex.post(f"{self.base}/shopping", json={"text": "Geschenkpapier"}).json()
        pid = item["product"]["id"]
        self.assertEqual(
            self.alex.patch(f"{self.base}/products/{pid}", json={"name": "Geschenkpapier, rot"}).status_code, 200
        )
        self.alex.delete(f"{self.base}/shopping/{item['id']}")
        self.assertEqual(self.sam.delete(f"{self.base}/products/{pid}").status_code, 204)
        self.assertEqual(self.alex.get(f"{self.base}/products").json(), [])


class OwnUnitTests(unittest.TestCase):
    """A unit the household named itself wins over the catalogue."""

    def test_a_line_means_the_households_own_unit(self):
        from app.models.product import Unit

        env = ApiTestEnvironment()
        self.addCleanup(env.close)
        env.create_user("alex")
        alex = env.client("alex")
        gid = alex.post("/v1/groups", json={"name": "Kitchen", "language": "de"}).json()["id"]
        with env.SessionLocal() as db:
            db.add(
                Unit(group_id=gid, name="Becher", plural=None, name_key="becher", key=None, kind="volume", factor=200)
            )
            db.commit()
        recipe = alex.post(
            f"/v1/groups/{gid}/recipes", json={"title": "Dip", "ingredients": [{"text": "2 Becher Joghurt"}]}
        )
        unit = recipe.json()["ingredients"][0]["unit"]
        self.assertEqual((unit["name"], unit["kind"], unit["factor"]), ("Becher", "volume", "200"))
        self.assertEqual([u["name"] for u in alex.get(f"/v1/groups/{gid}/units").json()].count("Becher"), 1)


if __name__ == "__main__":
    unittest.main()
