"""Units and products of a household, kept in order: own units, renaming, merging, deleting."""

import json
import unittest
from datetime import date

from tests.support import GroupSetupMixin


class UnitTests(GroupSetupMixin, unittest.TestCase):
    def units(self) -> dict[str, dict]:
        return {unit["name"]: unit for unit in self.alex.get(f"{self.base}/units").json()}

    def recipe(self, title: str, lines: list[str]) -> dict:
        response = self.alex.post(
            f"{self.base}/recipes", json={"title": title, "ingredients": [{"text": line} for line in lines]}
        )
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def line_units(self, recipe_id: int) -> list[str | None]:
        recipe = self.alex.get(f"{self.base}/recipes/{recipe_id}").json()
        return [line["unit"]["name"] if line["unit"] else None for line in recipe["ingredients"]]

    def test_the_list_says_where_a_unit_comes_from_and_how_much_it_is_used(self):
        self.recipe("Pfannkuchen", ["250 g Mehl", "500 ml Milch"])
        self.alex.post(f"{self.base}/shopping", json={"text": "1 kg Mehl"})
        units = self.units()
        self.assertEqual((units["g"]["catalog"], units["g"]["recipes"], units["g"]["uses"]), (True, 1, 1))
        self.assertEqual((units["kg"]["recipes"], units["kg"]["uses"]), (0, 1))
        self.assertEqual(units["EL"]["uses"], 0)

    def test_an_own_unit_is_found_by_its_name_and_plural(self):
        made = self.sam.post(f"{self.base}/units", json={"name": "Kugel", "plural": "Kugeln", "kind": "count"})
        self.assertEqual(made.status_code, 201, made.text)
        self.assertEqual(
            {key: made.json()[key] for key in ("name", "plural", "kind", "factor", "catalog", "uses")},
            {"name": "Kugel", "plural": "Kugeln", "kind": "count", "factor": None, "catalog": False, "uses": 0},
        )
        sundae = self.recipe("Eisbecher", ["3 Kugeln Vanilleeis", "1 Kugel Schokoeis"])
        self.assertEqual(self.line_units(sundae["id"]), ["Kugel", "Kugel"])
        # One of a fixed size converts like the catalogue's
        cup = self.alex.post(f"{self.base}/units", json={"name": "Häferl", "kind": "volume", "factor": "250"})
        self.assertEqual((cup.status_code, cup.json()["factor"]), (201, "250"))
        self.alex.post(f"{self.base}/shopping", json={"text": "1 l Milch"})
        listed = self.alex.post(f"{self.base}/shopping", json={"text": "2 Häferl Milch"}).json()
        self.assertEqual((listed["amount"], listed["unit"]["name"]), ("3/2", "l"))

    def test_names_that_lines_could_not_tell_apart_are_refused(self):
        for body in (
            {"name": "el", "kind": "count"},
            {"name": "Topf", "plural": "Tassen", "kind": "count"},
            {"name": "Tassen", "kind": "count"},
        ):
            with self.subTest(body=body):
                taken = self.alex.post(f"{self.base}/units", json=body)
                self.assertEqual((taken.status_code, taken.json()["detail"]["code"]), (409, "unit_exists"))
        for body in ({"name": "Pfund", "kind": "mass"}, {"name": "Topf", "kind": "count", "factor": "3"}):
            with self.subTest(body=body):
                wrong = self.alex.post(f"{self.base}/units", json=body)
                self.assertEqual((wrong.status_code, wrong.json()["detail"]["code"]), (422, "unit_factor"))
        zero = self.alex.post(f"{self.base}/units", json={"name": "Nix", "kind": "mass", "factor": "0"})
        self.assertEqual(zero.status_code, 422)

    def test_a_renamed_unit_of_the_catalogue_is_still_found_by_its_usual_spellings(self):
        spoon = self.units()["EL"]
        renamed = self.alex.patch(f"{self.base}/units/{spoon['id']}", json={"name": "Esslöffel", "plural": None})
        self.assertEqual((renamed.status_code, renamed.json()["name"]), (200, "Esslöffel"))
        dressing = self.recipe("Dressing", ["2 EL Öl", "1 Esslöffel Essig"])
        self.assertEqual(self.line_units(dressing["id"]), ["Esslöffel", "Esslöffel"])
        # Kind and size stay what they are
        self.alex.patch(f"{self.base}/units/{spoon['id']}", json={"kind": "count", "factor": "1"})
        self.assertEqual((self.units()["Esslöffel"]["kind"], self.units()["Esslöffel"]["factor"]), ("volume", "15"))
        clash = self.alex.patch(f"{self.base}/units/{spoon['id']}", json={"name": "TL"})
        self.assertEqual(clash.status_code, 409)
        # Its own name again, in other letters, is no clash
        self.assertEqual(
            self.alex.patch(f"{self.base}/units/{spoon['id']}", json={"name": "ESSLÖFFEL"}).status_code, 200
        )

    def test_only_an_unused_unit_can_be_deleted(self):
        tray = self.alex.post(f"{self.base}/units", json={"name": "Blech", "kind": "count"}).json()
        self.recipe("Blechkuchen", ["1 Blech Teig"])
        in_use = self.alex.delete(f"{self.base}/units/{tray['id']}")
        self.assertEqual((in_use.status_code, in_use.json()["detail"]["code"]), (409, "unit_in_use"))
        self.assertEqual(in_use.json()["detail"]["params"]["recipes"], 1)
        spare = self.alex.post(f"{self.base}/units", json={"name": "Kiste", "kind": "count"}).json()
        self.assertEqual(self.sam.delete(f"{self.base}/units/{spare['id']}").status_code, 204)
        self.assertNotIn("Kiste", self.units())
        self.assertEqual(self.sam.delete(f"{self.base}/units/{spare['id']}").status_code, 404)

    def test_two_counting_units_for_the_same_thing_are_merged(self):
        stk = self.alex.post(f"{self.base}/units", json={"name": "Stk", "kind": "count"}).json()
        eggs = self.recipe("Rührei", ["3 Stk Eier"])
        self.assertEqual(self.line_units(eggs["id"]), ["Stk"])
        self.alex.post(f"{self.base}/shopping", json={"text": "2 Stk Zitronen"})
        bought = self.alex.post(f"{self.base}/pantry/purchase", json={"text": "10 Stk Eier"}).json()
        butter = self.alex.post(f"{self.base}/pantry/purchase", json={"text": "500 g Butter"}).json()["product_id"]
        piece = self.units()["Stück"]
        self.alex.put(
            f"{self.base}/products/{butter}/units",
            json={"units": [{"unit_id": stk["id"], "amount": "250"}, {"unit_id": piece["id"], "amount": "200"}]},
        )

        merged = self.sam.post(f"{self.base}/units/{stk['id']}/merge", json={"into": piece["id"]})
        self.assertEqual(merged.status_code, 200, merged.text)
        self.assertNotIn("Stk", self.units())
        self.assertEqual(self.line_units(eggs["id"]), ["Stück"])
        item = self.alex.get(f"{self.base}/shopping").json()["items"][0]
        self.assertEqual((item["amount"], item["unit"]["name"]), ("2", "Stück"))
        egg_stock = self.alex.get(f"{self.base}/pantry/products/{bought['product_id']}").json()
        self.assertEqual((egg_stock["total"], egg_stock["unit"]["name"]), ("10", "Stück"))
        # The product said what both are: the one it was merged into stays
        butter_stock = self.alex.get(f"{self.base}/pantry/products/{butter}").json()
        self.assertEqual([(own["unit"]["name"], own["amount"]) for own in butter_stock["units"]], [("Stück", "200")])
        # A line written the old way finds the unit it went into
        again = self.recipe("Spiegelei", ["2 Stk Eier"])
        self.assertEqual(self.line_units(again["id"]), ["Stück"])
        audit = self.alex.get(f"{self.base}/audit").json()
        self.assertIn(("unit", "merge"), [(row["entity"], row["action"]) for row in audit])

    def test_an_own_unit_takes_over_the_catalogue_unit_merged_into_it(self):
        own = self.alex.post(f"{self.base}/units", json={"name": "Stückerl", "kind": "count"}).json()
        piece = self.units()["Stück"]
        self.recipe("Kekse", ["4 Stück Kekse"])
        merged = self.alex.post(f"{self.base}/units/{piece['id']}/merge", json={"into": own["id"]}).json()
        self.assertTrue(merged["catalog"])
        later = self.recipe("Kekse 2", ["2 Stück Kekse", "3 Kekse"])
        self.assertEqual(self.line_units(later["id"]), ["Stückerl", None])

    def test_units_of_mass_and_volume_are_not_merged(self):
        units = self.units()
        for source, into in (("kg", "g"), ("Stück", "g"), ("g", "Stück")):
            with self.subTest(source=source, into=into):
                refused = self.alex.post(
                    f"{self.base}/units/{units[source]['id']}/merge", json={"into": units[into]["id"]}
                )
                self.assertEqual((refused.status_code, refused.json()["detail"]["code"]), (422, "unit_merge_kind"))
        itself = self.alex.post(f"{self.base}/units/{units['Stück']['id']}/merge", json={"into": units["Stück"]["id"]})
        self.assertEqual((itself.status_code, itself.json()["detail"]["code"]), (422, "merge_same"))


class LeftoverProductTests(GroupSetupMixin, unittest.TestCase):
    def test_leftovers_are_not_renamed_merged_or_deleted_by_hand(self):
        recipe = self.alex.post(
            f"{self.base}/recipes", json={"title": "Gulasch", "ingredients": [{"text": "1 kg Rindfleisch"}]}
        ).json()
        self.alex.post(f"{self.base}/recipes/{recipe['id']}/cooked", json={"leftovers": {"servings": 2}})
        week = self.alex.get(f"{self.base}/plan", params={"day": "2026-11-23"}).json()
        leftovers = week["leftovers"][0]["product_id"]
        beef = self.alex.get(f"{self.base}/products").json()[0]["id"]
        for method, path, body in (
            ("PATCH", f"/products/{leftovers}", {"name": "Gulaschreste"}),
            ("POST", f"/products/{leftovers}/merge", {"into": beef}),
            ("POST", f"/products/{beef}/merge", {"into": leftovers}),
            ("DELETE", f"/products/{leftovers}", None),
        ):
            with self.subTest(method=method, path=path):
                refused = self.alex.request(method, f"{self.base}{path}", json=body)
                self.assertEqual((refused.status_code, refused.json()["detail"]["code"]), (422, "product_leftovers"))
        # Where they are kept can still be set
        kept = self.alex.patch(f"{self.base}/products/{leftovers}", json={"shelf_days": 2})
        self.assertEqual(kept.status_code, 200, kept.text)


if __name__ == "__main__":
    unittest.main()


class CookNoteTests(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        body = {"title": "Gulasch", "servings": 4, "ingredients": [], "steps": []}
        self.recipe = self.alex.post(f"{self.base}/recipes", json=body).json()
        self.path = f"{self.base}/recipes/{self.recipe['id']}"

    def cooked(self, client, on: date, **body) -> dict:
        today, self.env.today = self.env.today, on
        response = client.post(f"{self.path}/cooked", json=body)
        self.env.today = today
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_a_note_from_cooking_stays_with_the_recipe_the_latest_first(self):
        self.assertEqual(self.recipe["cook_notes"], [])
        self.cooked(self.alex, date(2026, 11, 1), note="  Weniger   Salz ")
        self.cooked(self.sam, date(2026, 11, 10))
        answer = self.cooked(self.sam, date(2026, 11, 20), note="10 Minuten länger schmoren")
        self.assertEqual(
            [(note["cooked_on"], note["name"], note["note"]) for note in answer["cook_notes"]],
            [("2026-11-20", "Sam", "10 Minuten länger schmoren"), ("2026-11-01", "Alex", "Weniger Salz")],
        )
        self.assertEqual(self.alex.get(self.path).json()["cook_notes"], answer["cook_notes"])
        self.assertEqual(self.alex.post(f"{self.path}/cooked", json={"note": "x" * 301}).status_code, 422)

    def test_a_note_can_be_removed_and_the_cooking_stays(self):
        note = self.cooked(self.alex, date(2026, 11, 1), note="Weniger Salz")["cook_notes"][0]
        self.assertEqual(self.sam.delete(f"{self.path}/cook-notes/{note['id']}").status_code, 204)
        recipe = self.alex.get(self.path).json()
        self.assertEqual((recipe["cook_notes"], recipe["cooked_count"]), ([], 1))
        self.assertEqual(self.sam.delete(f"{self.path}/cook-notes/{note['id']}").status_code, 404)
        self.assertEqual(self.sam.delete(f"{self.base}/recipes/99999/cook-notes/{note['id']}").status_code, 404)

    def test_notes_move_with_the_household(self):
        self.cooked(self.alex, date(2026, 11, 1), note="Weniger Salz")
        export = self.alex.get(f"{self.base}/export.json").json()
        self.assertEqual(export["cook_log"][0]["note"], "Weniger Salz")
        imported = self.alex.post("/v1/groups/import", content=json.dumps(export).encode()).json()
        recipes = self.alex.get(f"/v1/groups/{imported['group_id']}/recipes").json()
        moved = self.alex.get(f"/v1/groups/{imported['group_id']}/recipes/{recipes[0]['id']}").json()
        self.assertEqual(
            [(note["cooked_on"], note["note"]) for note in moved["cook_notes"]], [("2026-11-01", "Weniger Salz")]
        )
