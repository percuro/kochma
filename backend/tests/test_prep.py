"""Meal prep: a recipe cooked on one day for later meals and the freezer."""

import unittest

from tests.support import GroupSetupMixin

# The test clock's today is Tuesday, 24 November 2026
TODAY = "2026-11-24"
WEDNESDAY = "2026-11-25"
THURSDAY = "2026-11-26"
FRIDAY = "2026-11-27"
NEXT_TUESDAY = "2026-12-01"


class PrepTests(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        slots = self.alex.get(f"{self.base}/meal-slots").json()
        self.lunch, self.dinner = [slot for slot in slots if slot["kind"] == "main"]
        body = {"title": "Gulasch", "servings": 4, "ingredients": [{"text": "1 kg Rindfleisch"}], "steps": []}
        self.gulasch = self.alex.post(f"{self.base}/recipes", json=body).json()
        self.cook = self.plan(TODAY, recipe_id=self.gulasch["id"], slot_id=self.dinner["id"], servings=2)

    def plan(self, day: str, kind: str = "recipe", **fields) -> dict:
        response = self.alex.post(f"{self.base}/plan/entries", json={"day": day, "kind": kind, **fields})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def prep(self, meals: list[tuple[str, int, int]], freeze: int = 0, entry_id: int | None = None):
        body = {"meals": [{"day": d, "slot_id": s, "servings": n} for d, s, n in meals], "freeze": freeze}
        return self.alex.put(f"{self.base}/plan/entries/{entry_id or self.cook['id']}/prep", json=body)

    def week(self, **params) -> dict:
        return self.alex.get(f"{self.base}/plan", params=params).json()

    def entries(self, week: dict | None = None) -> dict[int, dict]:
        return {entry["id"]: entry for entry in (week or self.week())["entries"]}

    def test_cooked_ahead_for_later_meals(self):
        response = self.prep([(WEDNESDAY, self.lunch["id"], 2), (THURSDAY, self.dinner["id"], 2)], freeze=2)
        self.assertEqual(response.status_code, 200, response.text)
        cook = response.json()
        # Two tonight, two each on Wednesday and Thursday, two into the freezer: cooked for eight
        self.assertEqual(cook["servings"], 8)
        self.assertEqual((cook["prep"]["freeze"], cook["prep"]["leftovers"], cook["prep"]["to_freezer"]), (2, 6, 2))
        meals = cook["prep"]["meals"]
        self.assertEqual(
            [(m["day"], m["slot_id"], m["servings"]) for m in meals],
            [
                (WEDNESDAY, self.lunch["id"], 2),
                (THURSDAY, self.dinner["id"], 2),
            ],
        )
        entries = self.entries()
        wednesday = entries[meals[0]["id"]]
        self.assertEqual((wednesday["kind"], wednesday["title"]), ("leftovers", "Reste: Gulasch"))
        self.assertEqual(
            wednesday["prep_entry"], {"id": cook["id"], "day": TODAY, "slot_id": self.dinner["id"], "done": False}
        )
        # Shopping counts the day it is cooked, for all eight portions; the meals buy nothing
        preview = self.alex.post(
            f"{self.base}/plan/shopping/preview", json={"start": TODAY, "end": "2026-11-29"}
        ).json()
        self.assertEqual(
            [(line["product"]["name"], line["to_buy"]) for line in preview["lines"]], [("Rindfleisch", "2")]
        )

    def test_cooking_fills_fridge_and_freezer_and_the_meals_take_from_it(self):
        self.prep([(WEDNESDAY, self.lunch["id"], 2), (NEXT_TUESDAY, self.dinner["id"], 2)], freeze=1)
        cook = self.entries()[self.cook["id"]]
        # Next Tuesday is further away than leftovers keep: those two go into the freezer as well
        self.assertEqual((cook["prep"]["leftovers"], cook["prep"]["to_freezer"]), (5, 3))
        cooked = self.alex.post(
            f"{self.base}/recipes/{self.gulasch['id']}/cooked",
            json={"servings": 7, "leftovers": {"servings": 5, "freeze": 3}, "plan_entry_id": self.cook["id"]},
        )
        self.assertEqual(cooked.status_code, 200, cooked.text)
        pantry = self.alex.get(f"{self.base}/pantry").json()
        places = {place["id"]: place for place in pantry["locations"]}
        held = next(p for p in pantry["products"] if p["product"]["name"] == "Reste: Gulasch")
        kept = sorted((places[e["location_id"]]["frozen"], e["amount"], e["best_before"]) for e in held["entries"])
        self.assertEqual(kept, [(False, "2", "2026-11-27"), (True, "3", "2027-02-22")])
        meal = self.entries()[cook["prep"]["meals"][0]["id"]]
        self.assertTrue(meal["prep_entry"]["done"])
        eaten = self.alex.post(f"{self.base}/plan/entries/{meal['id']}/done").json()
        self.assertEqual(eaten["short"], [])
        held = self.alex.get(f"{self.base}/pantry/products/{held['product']['id']}").json()
        self.assertEqual(held["total"], "3")

    def test_without_a_freezer_everything_stays_in_the_fridge(self):
        for place in self.alex.get(f"{self.base}/locations").json():
            if place["frozen"]:
                self.alex.delete(f"{self.base}/locations/{place['id']}")
        self.alex.post(
            f"{self.base}/recipes/{self.gulasch['id']}/cooked", json={"leftovers": {"servings": 4, "freeze": 2}}
        )
        held = next(
            p
            for p in self.alex.get(f"{self.base}/pantry").json()["products"]
            if p["product"]["name"] == "Reste: Gulasch"
        )
        self.assertEqual(held["total"], "4")

    def test_meals_come_after_the_day_it_is_cooked(self):
        before = self.prep([("2026-11-23", self.lunch["id"], 2)])
        self.assertEqual((before.status_code, before.json()["detail"]["code"]), (422, "prep_before_cook"))
        cook = self.prep([(THURSDAY, self.lunch["id"], 2)]).json()
        meal_id = cook["prep"]["meals"][0]["id"]
        # The cooking cannot move behind the meal, nor the meal before the cooking
        later = self.alex.patch(f"{self.base}/plan/entries/{cook['id']}", json={"day": FRIDAY})
        self.assertEqual((later.status_code, later.json()["detail"]["code"]), (409, "prep_after_meal"))
        earlier = self.alex.patch(f"{self.base}/plan/entries/{meal_id}", json={"day": "2026-11-23"})
        self.assertEqual((earlier.status_code, earlier.json()["detail"]["code"]), (409, "prep_before_cook"))
        # Within the order, both move freely
        self.assertEqual(
            self.alex.patch(f"{self.base}/plan/entries/{cook['id']}", json={"day": WEDNESDAY}).status_code, 200
        )
        self.assertEqual(self.alex.patch(f"{self.base}/plan/entries/{meal_id}", json={"day": FRIDAY}).status_code, 200)
        # Fewer portions than it is cooked ahead for: refused
        fewer = self.alex.patch(f"{self.base}/plan/entries/{cook['id']}", json={"servings": 1})
        self.assertEqual((fewer.status_code, fewer.json()["detail"]["code"]), (422, "prep_servings"))

    def test_planned_again_replaces_the_meals_and_empty_makes_it_plain(self):
        first = self.prep([(WEDNESDAY, self.lunch["id"], 2), (THURSDAY, self.lunch["id"], 2)]).json()
        second = self.prep([(FRIDAY, self.dinner["id"], 3)]).json()
        self.assertEqual([m["day"] for m in second["prep"]["meals"]], [FRIDAY])
        self.assertEqual(second["servings"], 5)
        self.assertEqual(len(first["prep"]["meals"]), 2)
        self.assertEqual([e["day"] for e in self.week()["entries"] if e["kind"] == "leftovers"], [FRIDAY])
        plain = self.prep([]).json()
        self.assertIsNone(plain["prep"])
        self.assertEqual([e["kind"] for e in self.week()["entries"]], ["recipe"])
        # Only a recipe not cooked yet is cooked ahead
        note = self.plan(TODAY, "note", note="Auswärts")
        refused = self.prep([(WEDNESDAY, None, 1)], entry_id=note["id"])
        self.assertEqual((refused.status_code, refused.json()["detail"]["code"]), (422, "prep_recipe_only"))
        self.alex.post(f"{self.base}/recipes/{self.gulasch['id']}/cooked", json={"plan_entry_id": self.cook["id"]})
        cooked = self.prep([(WEDNESDAY, None, 1)])
        self.assertEqual((cooked.status_code, cooked.json()["detail"]["code"]), (409, "prep_cooked"))

    def test_deleting_the_cooking_takes_the_meals_along_or_leaves_them(self):
        cook = self.prep([(WEDNESDAY, self.lunch["id"], 2)]).json()
        self.alex.delete(f"{self.base}/plan/entries/{cook['id']}")
        self.assertEqual(self.week()["entries"], [])
        again = self.plan(TODAY, recipe_id=self.gulasch["id"])
        kept = self.prep([(WEDNESDAY, self.lunch["id"], 2)], entry_id=again["id"]).json()
        self.alex.delete(f"{self.base}/plan/entries/{kept['id']}", params={"with_meals": "false"})
        left = self.week()["entries"]
        self.assertEqual([(e["kind"], e["prep_entry"]) for e in left], [("leftovers", None)])

    def test_the_evening_before_says_to_cook_ahead_and_to_thaw(self):
        tomorrow = self.plan(WEDNESDAY, recipe_id=self.gulasch["id"])
        self.prep([(FRIDAY, self.lunch["id"], 2)], entry_id=tomorrow["id"])
        week = self.week()
        self.assertEqual([(t["title"], t["cook_ahead"]) for t in week["tomorrow"]], [("Gulasch", 6)])
        # Leftovers planned for tomorrow that are only in the freezer: take them out
        freezer = next(p for p in self.alex.get(f"{self.base}/locations").json() if p["frozen"])
        self.alex.post(
            f"{self.base}/recipes/{self.gulasch['id']}/cooked",
            json={"leftovers": {"servings": 2, "location_id": freezer["id"]}, "plan_entry_id": self.cook["id"]},
        )
        product = week["entries"][-1]["product_id"]
        self.plan(WEDNESDAY, "leftovers", product_id=product, servings=2)
        thaw = [t for t in self.week()["tomorrow"] if t["thaw"]]
        self.assertEqual(
            [(t["title"], t["thaw"], t["recipe_id"]) for t in thaw],
            [("Reste: Gulasch", ["Reste: Gulasch"], self.gulasch["id"])],
        )


if __name__ == "__main__":
    unittest.main()
