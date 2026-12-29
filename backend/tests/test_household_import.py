"""A household from its export: everything comes back under new IDs, nothing points elsewhere."""

import json
import unittest
import unittest.mock
from pathlib import Path

from tests.kitchen_support import SHAKSHUKA, photo
from tests.support import GroupSetupMixin

# What differs between an export and the export of its import, by design
VOLATILE = {"exported_at", "app_version"}
# A complete export of 1.0 (written once from the household of HouseholdImportTest.setUp). Every
# 1.x must import it: never change or rewrite this file.
EXPORT_1_0 = Path(__file__).parent / "fixtures" / "household-export-1.0.json"
# The same for 1.1.0, the first release (with shops, staples, prices, pictures and cook notes)
EXPORT_1_1 = Path(__file__).parent / "fixtures" / "household-export-1.1.json"


def only_known(value, like):
    """``value`` with only the keys ``like`` has: an export of a later 1.x may carry new fields."""
    if isinstance(value, dict) and isinstance(like, dict):
        return {key: only_known(item, like[key]) for key, item in value.items() if key in like}
    if isinstance(value, list) and isinstance(like, list) and like:
        return [only_known(item, like[0]) for item in value]
    return value


def comparable(export: dict) -> dict:
    """The export without IDs, times and what belongs to people, to compare two households."""
    data = {key: value for key, value in export.items() if key not in VOLATILE | {"ratings"}}
    # Members join by link and say for themselves what they avoid
    data["eaters"] = [eater for eater in data.get("eaters", []) if not eater["member"]]

    def strip(value):
        if isinstance(value, dict):
            return {
                key: strip(item)
                for key, item in value.items()
                if key
                not in {
                    "id",
                    "created_at",
                    "updated_at",
                    "user_id",
                    "created_by",
                    "my_rating",
                    "rating",
                    "rating_count",
                    "ratings",
                }
                and not key.endswith("_id")
                and key not in {"photo", "photos", "batch", "file", "version"}
            }
        if isinstance(value, list):
            return [strip(item) for item in value]
        return value

    result = strip(data)
    # Leftovers are made after the recipes they belong to: compare the products by name
    result["products"] = sorted(result["products"], key=lambda product: product["name"])
    return result


class HouseholdImportTest(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        a, base = self.alex, self.base
        self.recipe = a.post(f"{base}/recipes", json=SHAKSHUKA).json()
        rid = self.recipe["id"]
        a.put(f"{base}/recipes/{rid}", json={**SHAKSHUKA, "meals": ["breakfast", "main"]})
        a.post(f"{base}/recipes/{rid}/photos", content=photo(40, 30))
        a.put(f"{base}/recipes/{rid}/rating", json={"stars": 4})
        a.post(f"{base}/shopping", json={"text": "2 l Milch"})
        ticked = a.post(f"{base}/shopping", json={"text": "Butter"}).json()
        a.patch(f"{base}/shopping/{ticked['id']}", json={"checked": True})
        flour = a.post(f"{base}/pantry/purchase", json={"text": "1 kg Mehl", "best_before": "2026-12-20"}).json()
        undo = a.post(f"{base}/pantry/consume", json={"product_id": flour["product_id"], "amount": "100"}).json()
        a.post(f"{base}/pantry/log/{undo['batch']}/undo")
        a.post(f"{base}/pantry/consume", json={"product_id": flour["product_id"], "amount": "250"})
        slot = a.get(f"{base}/meal-slots").json()[1]
        a.post(
            f"{base}/plan/entries",
            json={"day": "2026-11-24", "slot_id": slot["id"], "kind": "recipe", "recipe_id": rid},
        )
        # Cooked ahead on Friday for Saturday and Sunday, two more into the freezer
        ahead = a.post(
            f"{base}/plan/entries",
            json={"day": "2026-11-27", "slot_id": slot["id"], "kind": "recipe", "recipe_id": rid},
        ).json()
        a.put(
            f"{base}/plan/entries/{ahead['id']}/prep",
            json={
                "meals": [
                    {"day": "2026-11-28", "slot_id": slot["id"], "servings": 2},
                    {"day": "2026-11-29", "servings": 2},
                ],
                "freeze": 2,
            },
        )
        # A child who avoids eggs; Alex does not like flour; flour is said to be gluten only
        child = a.post(f"{base}/eaters", json={"name": "Emma"}).json()
        a.put(f"{base}/eaters/{child['id']}/dislikes", json={"items": [{"food_group": "eggs", "level": "allergy"}]})
        me = next(e for e in a.get(f"{base}/eaters").json() if e["me"])
        a.put(f"{base}/eaters/{me['id']}/dislikes", json={"items": [{"product_id": flour["product_id"]}]})
        a.put(f"{base}/products/{flour['product_id']}/food-groups", json={"food_groups": ["gluten"]})
        # What the household pays in, what a week may cost and what the butter cost
        a.patch(base, json={"currency": "CHF", "weekly_budget_cents": 15000, "uses_nutrition": False})
        butter = a.post(f"{base}/pantry/purchase", json={"text": "250 g Butter", "price_cents": 329}).json()
        # Its picture in the pantry: an emoji of the household's choice and a photo of its own
        a.put(f"{base}/products/{butter['product_id']}/picture", json={"emoji": "🧊"})
        a.put(f"{base}/products/{butter['product_id']}/photo", content=photo(40, 30))
        self.butter = butter["product_id"]
        # Which flour it is, for the nutrition values
        a.put(f"{base}/products/{flour['product_id']}/nutrition", json={"choice": "food", "code": "C213200"})
        # Cooked with leftovers: a product of its own, counted in portions
        a.post(f"{base}/recipes/{rid}/cooked", json={"servings": 4, "leftovers": {"servings": 2}})
        a.put(f"{base}/barcodes/4000000000105", json={"name": "Butter", "pack": "250 g"})
        pack = next(u for u in a.get(f"{base}/units").json() if u["name"] == "Packung")
        a.put(
            f"{base}/products/{flour['product_id']}/units", json={"units": [{"unit_id": pack["id"], "amount": "1000"}]}
        )
        a.post(f"{base}/shopping", json={"text": "3 Becher Joghurt"})  # a unit of the household's own
        # A site of WEB_SOURCES the household does not want to see
        with unittest.mock.patch.dict("os.environ", {"WEB_SOURCES": "chefkoch,allrecipes"}):
            a.put(f"{base}/web/sources/allrecipes/hidden")
        # A snack from the pantry
        snack = a.get(f"{base}/meal-slots").json()[1]
        grams = next(u for u in a.get(f"{base}/units").json() if u["name"] == "g")
        a.post(
            f"{base}/plan/entries",
            json={
                "day": "2026-11-25",
                "slot_id": snack["id"],
                "kind": "product",
                "product_id": flour["product_id"],
                "amount": "100",
                "unit_id": grams["id"],
            },
        )
        # A shop of its own order, milk every week, and a note from cooking (1.1)
        shop = a.post(f"{base}/stores", json={"name": "Bauernmarkt"}).json()
        aisles = [aisle["id"] for aisle in a.get(f"{base}/aisles").json()]
        a.put(
            f"{base}/stores/{shop['id']}/aisles",
            json={"aisles": [{"aisle_id": aisle, "hidden": i == 0} for i, aisle in enumerate(reversed(aisles))]},
        )
        a.post(f"{base}/staples", json={"text": "1 l Hafermilch", "every_days": 7})
        a.post(f"{base}/recipes/{rid}/cooked", json={"servings": 2, "note": "Mehr Kreuzkümmel"})
        self.export = a.get(f"{base}/export.json").json()
        self.raw = json.dumps(self.export).encode()

    def test_preview_counts_without_saving(self):
        before = len(self.sam.get("/v1/auth/me").json()["groups"])
        answer = self.sam.post("/v1/groups/import/preview", content=self.raw)
        self.assertEqual(answer.status_code, 200, answer.text)
        preview = answer.json()
        self.assertEqual(preview["name"], "Test household")
        self.assertEqual(preview["counts"]["recipes"], 1)
        self.assertEqual(preview["counts"]["photos"], 1)
        self.assertEqual(preview["ratings_left_out"], 1)
        self.assertEqual(preview["dislikes_left_out"], 1)
        self.assertEqual(len(self.sam.get("/v1/auth/me").json()["groups"]), before)

    def test_the_import_exports_the_same_household(self):
        answer = self.sam.post("/v1/groups/import", content=self.raw)
        self.assertEqual(answer.status_code, 201, answer.text)
        done = answer.json()
        gid = done["group_id"]
        self.assertNotEqual(gid, self.gid)
        group = self.sam.get(f"/v1/groups/{gid}").json()
        self.assertEqual([(m["display_name"], m["role"]) for m in group["members"]], [("Sam", "admin")])
        again = self.sam.get(f"/v1/groups/{gid}/export.json").json()
        self.assertEqual(comparable(again), comparable(self.export))
        # The meals cooked ahead still point to the cooking
        plan = {entry["id"]: entry for entry in again["meal_plan"]}
        linked = [entry for entry in plan.values() if entry["prep_entry_id"] is not None]
        self.assertEqual(
            [(e["day"], plan[e["prep_entry_id"]]["day"]) for e in linked],
            [
                ("2026-11-28", "2026-11-27"),
                ("2026-11-29", "2026-11-27"),
            ],
        )
        self.assertEqual([e["freeze"] for e in plan.values() if e["day"] == "2026-11-27"], [2])
        snack = next(e for e in plan.values() if e["kind"] == "product")
        grams = next(u for u in self.sam.get(f"/v1/groups/{gid}/units").json() if u["name"] == "g")
        self.assertEqual((snack["amount"], snack["unit_id"]), ("100", grams["id"]))
        self.assertEqual(
            [slot["kind"] for slot in again["meal_slots"]], ["breakfast", "snack", "main", "snack", "main"]
        )
        self.assertEqual(again["recipes"][0]["meals"], ["breakfast", "main"])
        # The child came along with her allergy; Sam is the only member
        eaters = self.sam.get(f"/v1/groups/{gid}/eaters").json()
        self.assertEqual(
            [(e["name"], e["member"], [(d["food_group"], d["level"]) for d in e["dislikes"]]) for e in eaters],
            [("Sam", True, []), ("Emma", False, [("eggs", "allergy")])],
        )
        flour = next(p for p in again["products"] if p["name"] == "Mehl")
        self.assertEqual((flour["food_groups"], flour["food_groups_set"]), (["gluten"], True))
        butter = next(p for p in again["products"] if p["name"] == "Butter")
        self.assertEqual((butter["price_cents"], butter["price_amount"]), (329, "250"))
        # The emoji came along; the photo waits in photos.zip, and the answer says for which new product
        self.assertEqual((butter["emoji"], butter["photo"]), ("🧊", False))
        self.assertEqual(done["products"], {str(self.butter): butter["id"]})
        self.assertEqual((again["household"]["currency"], again["household"]["weekly_budget_cents"]), ("CHF", 15000))
        self.assertEqual(
            [again["household"][part] for part in ("uses_pantry", "uses_costs", "uses_nutrition")], [True, True, False]
        )
        self.assertEqual(
            sorted((p["name"], p["times_bought"]) for p in again["products"]),
            sorted((p["name"], p["times_bought"]) for p in self.export["products"]),
        )
        self.assertIn(329, [line["price_cents"] for line in again["stock_log"]])
        # Photos come afterwards, to the new recipe
        self.assertEqual(list(done["recipes"]), [str(self.recipe["id"])])
        new_recipe = done["recipes"][str(self.recipe["id"])]
        uploaded = self.sam.post(f"/v1/groups/{gid}/recipes/{new_recipe}/photos", content=photo(40, 30))
        self.assertEqual(uploaded.status_code, 201, uploaded.text)
        # Ratings belong to people: not taken over
        self.assertEqual(again["ratings"], [])
        self.assertEqual(again["web_sources_hidden"], ["allrecipes"])

    def test_the_imported_household_works(self):
        gid = self.sam.post("/v1/groups/import", content=self.raw).json()["group_id"]
        base = f"/v1/groups/{gid}"
        pantry = self.sam.get(f"{base}/pantry").json()
        flour = next(p for p in pantry["products"] if p["product"]["name"] == "Mehl")
        self.assertEqual(flour["total"], "750")
        leftovers = [p for p in pantry["products"] if p["leftovers"]]
        self.assertEqual([p["total"] for p in leftovers], ["2"])
        # The last booking can be undone, the parser knows the units, the list adds up
        log = self.sam.get(f"{base}/pantry/log").json()
        self.assertEqual(self.sam.post(f"{base}/pantry/log/{log['lines'][0]['batch']}/undo").status_code, 200)
        self.sam.post(f"{base}/shopping", json={"text": "1 l Milch"})
        milk = [i for i in self.sam.get(f"{base}/shopping").json()["items"] if i["product"]["name"] == "Milch"]
        self.assertEqual([(i["amount"], i["unit"]["name"]) for i in milk], [("3", "l")])
        known = self.sam.get(f"{base}/barcodes/4000000000105").json()
        self.assertEqual(known["product"]["name"], "Butter")
        week = self.sam.get(f"{base}/plan?week=2026-11-24").json()
        self.assertEqual(
            [e["title"] for e in week["entries"]],
            ["Shakshuka", "Mehl", "Shakshuka", "Reste: Shakshuka", "Reste: Shakshuka"],
        )
        self.assertEqual(week["entries"][2]["prep"]["leftovers"], 6)

    def test_a_file_of_0_5_without_the_newer_fields(self):
        old = json.loads(self.raw)
        for unit in old["units"]:
            unit.pop("key")
        for product in old["products"]:
            product.pop("leftover_recipe_id")
        for entry in old["stock"]:
            entry.pop("id")
            entry.pop("bought_amount")
        for line in old["stock_log"]:
            for field in ("entry_id", "location_id", "best_before", "opened_on", "frozen_on", "bought_amount"):
                line.pop(field)
        old.pop("ratings")
        answer = self.sam.post("/v1/groups/import", content=json.dumps(old).encode())
        self.assertEqual(answer.status_code, 201, answer.text)
        gid = answer.json()["group_id"]
        # The app's own units are recognised by name: "500 g" still parses as grams
        self.sam.post(f"/v1/groups/{gid}/shopping", json={"text": "500 g Zucker"})
        sugar = next(
            i for i in self.sam.get(f"/v1/groups/{gid}/shopping").json()["items"] if i["product"]["name"] == "Zucker"
        )
        self.assertEqual(sugar["unit"]["name"], "g")

    def test_the_files_of_1_0_and_1_1_stay_importable(self):
        for fixture in (EXPORT_1_0, EXPORT_1_1):
            with self.subTest(fixture=fixture.name):
                raw = fixture.read_bytes()
                answer = self.sam.post("/v1/groups/import", content=raw)
                self.assertEqual(answer.status_code, 201, answer.text)
                again = self.sam.get(f"/v1/groups/{answer.json()['group_id']}/export.json").json()
                before = comparable(json.loads(raw))
                self.assertEqual(comparable(only_known(again, json.loads(raw))), before)

    def test_broken_files_are_refused_and_nothing_is_created(self):
        before = len(self.sam.get("/v1/auth/me").json()["groups"])
        broken = json.loads(self.raw)
        broken["recipes"][0]["ingredients"][0]["product"]["id"] = 9999
        for body, code in (
            (b"not json", "import_invalid"),
            (json.dumps({"format": "fahrma-group/1"}).encode(), "import_format"),
            (json.dumps(broken).encode(), "import_invalid"),
        ):
            with self.subTest(code=code):
                answer = self.sam.post("/v1/groups/import", content=body)
                self.assertEqual((answer.status_code, answer.json()["detail"]["code"]), (422, code), answer.text)
        self.assertIn(
            "recipes[0]",
            self.sam.post("/v1/groups/import", content=json.dumps(broken).encode()).json()["detail"]["params"]["where"],
        )
        self.assertEqual(len(self.sam.get("/v1/auth/me").json()["groups"]), before)

    def test_too_large_and_not_logged_in(self):
        answer = self.sam.post("/v1/groups/import", content=b" " * (20 * 1024 * 1024 + 1))
        self.assertEqual(answer.status_code, 413)
        stranger = self.env.client(None)
        self.assertEqual(stranger.post("/v1/groups/import", content=self.raw).status_code, 401)

    def test_the_limit_of_households(self):
        with unittest.mock.patch.dict("os.environ", {"MAX_GROUPS_PER_USER": "1"}):
            answer = self.alex.post("/v1/groups/import", content=self.raw)
        self.assertEqual((answer.status_code, answer.json()["detail"]["code"]), (409, "limit_reached"))


if __name__ == "__main__":
    unittest.main()
