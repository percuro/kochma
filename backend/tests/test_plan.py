"""The meal plan: the week, what the pantry covers, shopping for the plan, cooking from it, leftovers."""

import unittest

from tests.support import GroupSetupMixin

# The test clock's today is Tuesday, 24 November 2026
MONDAY = "2026-11-23"
TODAY = "2026-11-24"
TOMORROW = "2026-11-25"


class PlanTests(GroupSetupMixin, unittest.TestCase):
    # ----- helpers -----

    def recipe(self, title: str, lines: list[str], servings: int = 4) -> dict:
        body = {"title": title, "servings": servings, "ingredients": [{"text": line} for line in lines], "steps": []}
        response = self.alex.post(f"{self.base}/recipes", json=body)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def bought(self, text: str, **fields) -> dict:
        response = self.alex.post(f"{self.base}/pantry/purchase", json={"text": text, **fields})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def slots(self) -> list[dict]:
        return self.alex.get(f"{self.base}/meal-slots").json()

    def plan(self, day: str = TODAY, kind: str = "recipe", key: str | None = None, **fields) -> dict:
        headers = {"Idempotency-Key": key} if key else {}
        response = self.alex.post(
            f"{self.base}/plan/entries", json={"day": day, "kind": kind, **fields}, headers=headers
        )
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def week(self, **params) -> dict:
        return self.alex.get(f"{self.base}/plan", params=params).json()

    def preview(self, **body) -> dict:
        response = self.alex.post(
            f"{self.base}/plan/shopping/preview", json={"start": MONDAY, "end": "2026-11-29", **body}
        )
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def line(self, preview: dict, name: str) -> dict:
        return next(line for line in preview["lines"] if line["product"]["name"] == name)

    def stock(self, product_id: int) -> dict:
        return self.alex.get(f"{self.base}/pantry/products/{product_id}").json()

    # ----- meals and the week -----

    def test_a_new_household_plans_lunch_and_dinner(self):
        self.assertEqual([slot["name"] for slot in self.slots()], ["Mittagessen", "Abendessen"])

    def test_the_week_runs_from_monday_and_is_sorted_by_meal(self):
        lunch, dinner = self.slots()
        soup = self.recipe("Suppe", ["1 l Wasser"])
        self.plan(TODAY, recipe_id=soup["id"], slot_id=dinner["id"])
        self.plan(TODAY, "note", note="Auswärts", slot_id=lunch["id"])
        self.plan("2026-11-30", "note", note="Next week")
        week = self.week()
        self.assertEqual((week["start"], week["today"]), (MONDAY, TODAY))
        self.assertEqual([entry["title"] for entry in week["entries"]], ["Auswärts", "Suppe"])
        self.assertEqual(week["entries"][1]["servings"], 4)
        self.assertEqual(self.week(week="2026-12-02")["entries"][0]["title"], "Next week")

    def test_removing_a_meal_keeps_what_was_planned_for_it(self):
        lunch = self.slots()[0]
        self.plan(TODAY, "note", note="Brote", slot_id=lunch["id"])
        self.assertEqual(self.alex.delete(f"{self.base}/meal-slots/{lunch['id']}").status_code, 204)
        entry = self.week()["entries"][0]
        self.assertEqual((entry["title"], entry["slot_id"]), ("Brote", None))

    def test_meals_can_be_added_and_ordered(self):
        lunch, dinner = self.slots()
        breakfast = self.alex.post(f"{self.base}/meal-slots", json={"name": "Frühstück"}).json()
        ordered = self.alex.put(
            f"{self.base}/meal-slots/order", json={"ids": [breakfast["id"], lunch["id"], dinner["id"]]}
        ).json()
        self.assertEqual([slot["name"] for slot in ordered], ["Frühstück", "Mittagessen", "Abendessen"])

    def test_moving_an_entry_made_on_an_old_state_is_refused(self):
        entry = self.plan(TODAY, "note", note="Pizza")
        moved = self.alex.patch(
            f"{self.base}/plan/entries/{entry['id']}", json={"day": TOMORROW, "version": entry["version"]}
        )
        self.assertEqual(moved.status_code, 200, moved.text)
        self.assertEqual(moved.json()["day"], TOMORROW)
        stale = self.alex.patch(
            f"{self.base}/plan/entries/{entry['id']}", json={"day": TODAY, "version": entry["version"]}
        )
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.json()["detail"]["code"], "changed_elsewhere")

    def test_the_same_entry_sent_twice_is_planned_once(self):
        first = self.plan(TODAY, "note", note="Pizza", key="plan-0001")
        again = self.plan(TODAY, "note", note="Pizza", key="plan-0001")
        self.assertEqual(first["id"], again["id"])
        self.assertEqual(len(self.week()["entries"]), 1)

    def test_a_planned_recipe_says_what_is_missing(self):
        self.bought("1 kg Mehl")
        self.bought("100 ml Milch")
        self.bought("1 l Öl")
        pancakes = self.recipe("Palatschinken", ["200 g Mehl", "250 ml Milch", "2 EL Öl"])
        bread = self.recipe("Brot", ["500 g Mehl"])
        self.plan(TODAY, recipe_id=pancakes["id"])
        self.plan(TOMORROW, recipe_id=bread["id"])
        entries = self.week()["entries"]
        # Oil is counted in millilitres, a tablespoon converts: there; milk is short
        self.assertEqual(entries[0]["cover"]["short"], 1)
        self.assertFalse(entries[0]["cover"]["all_there"])
        self.assertTrue(entries[1]["cover"]["all_there"])

    # ----- what can I cook? -----

    def test_what_can_be_cooked_comes_first_and_what_uses_up_food_running_out(self):
        self.bought("1 kg Mehl")
        self.bought("200 g Spinat", best_before=TOMORROW)
        self.bought("1 kg Linsen")
        self.recipe("A Kuchen", ["300 g Mehl", "200 g Zucker"])
        self.alex.patch(f"{self.base}/products/{self.product('Zucker')}", json={"tracked": True})
        self.recipe("B Brot", ["500 g Mehl"])
        self.recipe("C Dal", ["200 g Linsen", "150 g Spinat"])
        ranked = self.alex.get(f"{self.base}/plan/suggestions").json()
        self.assertEqual([item["recipe"]["title"] for item in ranked], ["C Dal", "B Brot", "A Kuchen"])
        self.assertEqual(ranked[0]["cover"]["uses_soon"], ["Spinat"])
        self.assertEqual((ranked[2]["cover"]["missing"], ranked[2]["cover"]["all_there"]), (1, False))

    def product(self, name: str) -> int:
        return next(p["id"] for p in self.alex.get(f"{self.base}/products").json() if p["name"] == name)

    def test_food_running_out_names_the_meal_planned_with_it(self):
        self.bought("200 g Spinat", best_before=TOMORROW)
        dal = self.recipe("Dal", ["150 g Spinat"])
        self.plan(TOMORROW, recipe_id=dal["id"])
        expiring = self.week()["expiring"]
        self.assertEqual([(item["name"], item["amount"]) for item in expiring], [("Spinat", "200")])
        self.assertEqual([planned["title"] for planned in expiring[0]["planned"]], ["Dal"])

    # ----- shopping for the plan -----

    def test_shopping_takes_off_what_is_there_and_what_is_on_the_list(self):
        self.bought("200 g Mehl")
        self.alex.post(f"{self.base}/shopping", json={"text": "50 g Mehl"})
        bread = self.recipe("Brot", ["200 g Mehl", "Salz"])
        cake = self.recipe("Kuchen", ["100 g Mehl", "3 Eier"], servings=2)
        self.plan(TODAY, recipe_id=bread["id"])
        self.plan(TOMORROW, recipe_id=cake["id"], servings=2)
        preview = self.preview()
        flour = self.line(preview, "Mehl")
        self.assertEqual(
            (flour["needed"], flour["in_stock"], flour["on_list"], flour["to_buy"], flour["covered"]),
            ("300", "200", "50", "50", False),
        )
        self.assertEqual(flour["recipes"], ["Brot", "Kuchen"])
        eggs = self.line(preview, "Eier")
        self.assertEqual((eggs["to_buy"], eggs["stock_known"]), ("3", False))

    def test_salt_that_is_there_is_not_bought(self):
        salt = self.bought("1 kg Salz")["product_id"]
        self.alex.post(f"{self.base}/pantry/consume", json={"product_id": salt})
        self.alex.patch(f"{self.base}/products/{salt}", json={"presence_only": True})
        self.bought("Salz")
        bread = self.recipe("Brot", ["1 TL Salz"])
        self.plan(TODAY, recipe_id=bread["id"])
        self.assertTrue(self.line(self.preview(), "Salz")["covered"])

    def test_portions_scale_what_is_needed(self):
        cake = self.recipe("Kuchen", ["100 g Mehl"], servings=2)
        self.plan(TODAY, recipe_id=cake["id"], servings=6)
        self.assertEqual(self.line(self.preview(), "Mehl")["to_buy"], "300")

    def test_entries_put_on_the_list_are_not_offered_again(self):
        bread = self.recipe("Brot", ["500 g Mehl"])
        entry = self.plan(TODAY, recipe_id=bread["id"])
        preview = self.preview()
        flour = self.line(preview, "Mehl")
        body = {
            "lines": [
                {"product_id": flour["product"]["id"], "amount": flour["to_buy"], "unit_id": flour["unit"]["id"]}
            ],
            "entry_ids": [entry["id"]],
        }
        for _ in range(2):
            added = self.alex.post(f"{self.base}/plan/shopping", json=body, headers={"Idempotency-Key": "plan-buy-01"})
            self.assertEqual(added.json()["added"], 1)
        items = self.alex.get(f"{self.base}/shopping").json()["items"]
        self.assertEqual([(item["product"]["name"], item["amount"]) for item in items], [("Mehl", "500")])
        again = self.preview()
        self.assertEqual(again["lines"], [])
        self.assertEqual(
            [(e["id"], e["shopped"], e["included"]) for e in again["entries"]], [(entry["id"], True, False)]
        )
        # Chosen anyway: what is on the list already is taken off
        chosen = self.preview(entry_ids=[entry["id"]])
        self.assertEqual((self.line(chosen, "Mehl")["to_buy"], self.line(chosen, "Mehl")["covered"]), ("0", True))

    # ----- cooking from the plan, leftovers -----

    def test_cooking_from_the_plan_marks_it_done_and_keeps_the_leftovers(self):
        flour = self.bought("1 kg Mehl")["product_id"]
        risotto = self.recipe("Kürbisrisotto", ["200 g Mehl"])
        entry = self.plan(TODAY, recipe_id=risotto["id"])
        g = next(unit for unit in self.alex.get(f"{self.base}/units").json() if unit["name"] == "g")
        cooked = self.alex.post(
            f"{self.base}/recipes/{risotto['id']}/cooked",
            json={
                "servings": 4,
                "used": [{"product_id": flour, "amount": "200", "unit_id": g["id"]}],
                "leftovers": {"servings": 2},
                "plan_entry_id": entry["id"],
            },
        )
        self.assertEqual(cooked.status_code, 200, cooked.text)
        week = self.week()
        self.assertTrue(week["entries"][0]["done"])
        leftovers = week["leftovers"]
        self.assertEqual(
            [(item["name"], item["available"], item["best_before"]) for item in leftovers],
            [("Reste: Kürbisrisotto", "2", "2026-11-27")],
        )
        pantry = self.alex.get(f"{self.base}/pantry").json()
        fridge = next(place for place in pantry["locations"] if place["name"] == "Kühlschrank")
        held = next(p for p in pantry["products"] if p["product"]["name"] == "Reste: Kürbisrisotto")
        self.assertEqual((held["total"], held["entries"][0]["location_id"]), ("2", fridge["id"]))
        # Eaten tomorrow: out of the pantry
        planned = self.plan(TOMORROW, "leftovers", product_id=leftovers[0]["product_id"])
        self.assertEqual((planned["title"], planned["servings"]), ("Reste: Kürbisrisotto", 2))
        eaten = self.alex.post(f"{self.base}/plan/entries/{planned['id']}/done").json()
        self.assertTrue(eaten["done"])
        self.assertEqual(self.week()["leftovers"], [])
        names = [p["product"]["name"] for p in self.alex.get(f"{self.base}/pantry").json()["products"]]
        self.assertNotIn("Reste: Kürbisrisotto", names)
        # Not eaten after all: back in the pantry
        self.alex.post(f"{self.base}/pantry/log/{eaten['batch']}/undo")
        self.assertEqual(self.week()["leftovers"][0]["available"], "2")

    def test_undoing_the_cooking_takes_back_what_it_took_and_what_it_left(self):
        flour = self.bought("1 kg Mehl")["product_id"]
        risotto = self.recipe("Kürbisrisotto", ["200 g Mehl"])
        cooked = self.alex.post(
            f"{self.base}/recipes/{risotto['id']}/cooked",
            json={"used": [{"product_id": flour, "amount": "200"}], "leftovers": {"servings": 2}},
        ).json()
        self.assertEqual(self.stock(flour)["total"], "800")
        self.assertEqual(len(self.week()["leftovers"]), 1)
        self.alex.post(f"{self.base}/pantry/log/{cooked['batch']}/undo")
        self.assertEqual(self.stock(flour)["total"], "1000")
        self.assertEqual(self.week()["leftovers"], [])

    def test_leftovers_are_no_product_to_type_or_buy(self):
        risotto = self.recipe("Risotto", ["200 g Reis"])
        self.alex.post(f"{self.base}/recipes/{risotto['id']}/cooked", json={"leftovers": {"servings": 1}})
        self.assertNotIn("Reste: Risotto", [p["name"] for p in self.alex.get(f"{self.base}/products").json()])
        typed = self.alex.post(f"{self.base}/shopping", json={"text": "Reste: Risotto"}).json()
        self.assertNotEqual(typed["product"]["id"], self.week()["leftovers"][0]["product_id"])
        # Renamed with the recipe
        self.alex.put(
            f"{self.base}/recipes/{risotto['id']}",
            json={"title": "Pilzrisotto", "ingredients": [{"text": "200 g Reis"}], "steps": []},
        )
        self.assertEqual(self.week()["leftovers"][0]["name"], "Reste: Pilzrisotto")

    def test_only_leftovers_can_be_planned_as_leftovers(self):
        flour = self.bought("1 kg Mehl")["product_id"]
        refused = self.alex.post(
            f"{self.base}/plan/entries", json={"day": TODAY, "kind": "leftovers", "product_id": flour}
        )
        self.assertEqual(refused.status_code, 422)

    def test_the_export_has_the_plan(self):
        self.plan(TODAY, "note", note="Auswärts", slot_id=self.slots()[1]["id"])
        export = self.alex.get(f"{self.base}/export.json").json()
        self.assertEqual([slot["name"] for slot in export["meal_slots"]], ["Mittagessen", "Abendessen"])
        self.assertEqual([(e["day"], e["kind"], e["note"]) for e in export["meal_plan"]], [(TODAY, "note", "Auswärts")])

    def test_both_members_plan_the_same_week(self):
        self.sam.post(f"{self.base}/plan/entries", json={"day": TODAY, "kind": "note", "note": "Pizza"})
        self.assertEqual([entry["title"] for entry in self.week()["entries"]], ["Pizza"])


if __name__ == "__main__":
    unittest.main()
