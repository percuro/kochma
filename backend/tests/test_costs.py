import unittest
from fractions import Fraction

from app.services import cost_service
from tests.support import GroupSetupMixin

MONDAY, SUNDAY = "2026-11-23", "2026-11-29"


class RoundingTests(unittest.TestCase):
    def test_a_half_is_rounded_up(self):
        self.assertEqual(cost_service.cents(Fraction(129, 2)), 65)
        self.assertEqual(cost_service.cents(Fraction(3225, 100)), 32)
        self.assertEqual(cost_service.cents(Fraction(1, 3)), 0)
        self.assertIsNone(cost_service.cents(None))


class CostSupport(GroupSetupMixin):
    def bought(self, text: str, price_cents: int | None = None) -> int:
        answer = self.alex.post(f"{self.base}/pantry/purchase", json={"text": text, "price_cents": price_cents})
        self.assertEqual(answer.status_code, 200, answer.text)
        return answer.json()["product_id"]

    def recipe(self, title: str, lines: tuple[str, ...], servings: int = 4) -> int:
        body = {"title": title, "servings": servings, "ingredients": [{"text": line} for line in lines]}
        answer = self.alex.post(f"{self.base}/recipes", json=body)
        self.assertEqual(answer.status_code, 201, answer.text)
        return answer.json()["id"]

    def cost(self, recipe_id: int) -> dict:
        answer = self.alex.get(f"{self.base}/recipes/{recipe_id}/cost")
        self.assertEqual(answer.status_code, 200, answer.text)
        return answer.json()

    def stock(self, product_id: int) -> dict:
        return self.alex.get(f"{self.base}/pantry/products/{product_id}").json()

    def unit(self, name: str) -> dict:
        return next(unit for unit in self.alex.get(f"{self.base}/units").json() if unit["name"] == name)

    def product(self, name: str) -> dict:
        return next(p for p in self.alex.get(f"{self.base}/products").json() if p["name"] == name)

    def set_price(self, product_id: int, **body):
        return self.alex.put(f"{self.base}/products/{product_id}/price", json=body)

    def pantry_for_pancakes(self) -> None:
        self.bought("1 kg Mehl", 129)
        self.bought("10 Eier", 349)
        self.bought("1 l Milch", 119)
        self.bought("250 g Butter")


class PriceTests(CostSupport, unittest.TestCase):
    def test_a_purchase_with_what_was_paid_becomes_the_price(self):
        flour = self.bought("1 kg Mehl", 129)
        self.assertEqual(self.stock(flour)["price"], {"cents": 129, "amount": "1000"})
        line = self.alex.get(f"{self.base}/pantry/log", params={"product_id": flour}).json()["lines"][0]
        self.assertEqual((line["kind"], line["price_cents"]), ("purchase", 129))
        # The next purchase replaces it; one without a price leaves it
        self.bought("500 g Mehl", 79)
        self.assertEqual(self.stock(flour)["price"], {"cents": 79, "amount": "500"})
        self.bought("2 kg Mehl")
        self.assertEqual(self.stock(flour)["price"], {"cents": 79, "amount": "500"})

    def test_an_undone_purchase_takes_its_price_along(self):
        flour = self.bought("1 kg Mehl", 129)
        dearer = self.alex.post(f"{self.base}/pantry/purchase", json={"text": "1 kg Mehl", "price_cents": 159}).json()
        self.assertEqual(self.stock(flour)["price"]["cents"], 159)
        self.alex.post(f"{self.base}/pantry/log/{dearer['batch']}/undo")
        self.assertEqual(self.stock(flour)["price"], {"cents": 129, "amount": "1000"})
        first = self.alex.get(f"{self.base}/pantry/log", params={"product_id": flour}).json()["lines"][-1]
        self.alex.post(f"{self.base}/pantry/log/{first['batch']}/undo")
        self.assertIsNone(self.stock(flour)["price"])

    def test_an_undone_purchase_leaves_a_price_that_came_later(self):
        bought = self.alex.post(f"{self.base}/pantry/purchase", json={"text": "1 kg Mehl", "price_cents": 129}).json()
        flour = bought["product_id"]
        self.assertEqual(
            self.set_price(flour, price_cents=99, amount="1", unit_id=self.unit("kg")["id"]).status_code, 200
        )
        self.alex.post(f"{self.base}/pantry/log/{bought['batch']}/undo")
        self.assertEqual(self.stock(flour)["price"], {"cents": 99, "amount": "1000"})

    def test_putting_the_shopping_away_takes_the_price_of_each_line(self):
        milk = self.alex.post(f"{self.base}/shopping", json={"text": "2 l Milch"}).json()
        rice = self.alex.post(f"{self.base}/shopping", json={"text": "1 kg Reis"}).json()
        for item in (milk, rice):
            self.alex.patch(f"{self.base}/shopping/{item['id']}", json={"checked": True})
        lines = [{"item_id": milk["id"], "price_cents": 238}, {"item_id": rice["id"]}]
        done = self.alex.post(f"{self.base}/pantry/put-away", json={"lines": lines})
        self.assertEqual(done.status_code, 200, done.text)
        self.assertEqual(self.stock(milk["product"]["id"])["price"], {"cents": 238, "amount": "2000"})
        self.assertIsNone(self.stock(rice["product"]["id"])["price"])

    def test_the_household_says_what_a_product_costs(self):
        self.recipe("Reis", ("200 g Reis",))
        rice = self.product("Reis")["id"]
        answer = self.set_price(rice, price_cents=249, amount="1", unit_id=self.unit("kg")["id"])
        self.assertEqual(answer.status_code, 200, answer.text)
        # A product the pantry never saw is counted in grams from now on
        self.assertEqual(
            (answer.json()["price"], answer.json()["unit"]["name"]), ({"cents": 249, "amount": "1000"}, "g")
        )
        # A unit that cannot be converted asks how much one of it is
        refused = self.set_price(rice, price_cents=199, amount="1", unit_id=self.unit("Packung")["id"])
        self.assertEqual((refused.status_code, refused.json()["detail"]["code"]), (422, "unit_unknown"))
        told = self.set_price(rice, price_cents=199, amount="1", unit_id=self.unit("Packung")["id"], per_unit="500")
        self.assertEqual(told.json()["price"], {"cents": 199, "amount": "500"})
        # Without an amount: for one of the stock unit
        self.assertEqual(self.set_price(rice, price_cents=1).json()["price"], {"cents": 1, "amount": "1"})
        # A price is no booking: a stocktaking under way is not refused because of it
        version = self.stock(rice)["version"]
        self.assertIsNone(self.set_price(rice, price_cents=None).json()["price"])
        self.assertEqual(self.stock(rice)["version"], version)
        self.assertEqual(self.set_price(rice, price_cents=-1).status_code, 422)

    def test_another_stock_unit_keeps_the_price(self):
        flour = self.bought("1 kg Mehl", 129)
        self.alex.patch(f"{self.base}/products/{flour}", json={"stock_unit_id": self.unit("kg")["id"]})
        self.assertEqual(self.stock(flour)["price"], {"cents": 129, "amount": "1"})
        recipe = self.recipe("Brot", ("500 g Mehl",))
        self.assertEqual(self.cost(recipe)["cents"], 65)

    def test_a_merged_product_brings_its_price(self):
        self.bought("1 kg Zwiebel", 149)
        self.recipe("Suppe", ("2 Stück Speisezwiebel",))
        onion, other = self.product("Zwiebel")["id"], self.product("Speisezwiebel")["id"]
        merged = self.alex.post(f"{self.base}/products/{onion}/merge", json={"into": other})
        self.assertEqual(merged.status_code, 200, merged.text)
        self.assertEqual(self.stock(other)["price"], {"cents": 149, "amount": "1000"})


class RecipeCostTests(CostSupport, unittest.TestCase):
    def test_a_recipe_adds_up_as_calculated_by_hand(self):
        self.pantry_for_pancakes()
        recipe = self.recipe("Palatschinken", ("250 g Mehl", "2 Eier", "500 ml Milch", "50 g Butter", "Salz"))
        result = self.cost(recipe)
        #   flour   250 g of 1 kg at 1.29   = 32.25
        #   eggs    2 of 10 at 3.49         = 69.8
        #   milk    500 ml of 1 l at 1.19   = 59.5
        # Sum 161.55; butter has no price, salt no amount
        self.assertEqual((result["cents"], result["per_serving_cents"]), (162, 40))
        self.assertEqual((result["counted"], result["of"], result["currency"]), (3, 4, "EUR"))
        states = {line["product"]: (line["state"], line["cents"]) for line in result["lines"]}
        self.assertEqual(
            states,
            {
                "Mehl": ("counted", 32),
                "Eier": ("counted", 70),
                "Milch": ("counted", 60),
                "Butter": ("no_price", None),
                "Salz": ("to_taste", None),
            },
        )

    def test_bought_by_the_kilo_and_used_by_the_piece_is_estimated(self):
        self.bought("1 kg Zwiebeln", 149)
        self.bought("6 Bananen", 180)
        self.bought("1 l Olivenöl", 899)
        # 2 onions of 100 g: 29.8; 240 g of bananas at 120 g each: 2 of them, 60; 2 tbsp of oil are 30 ml: 26.97
        recipe = self.recipe("Probe", ("2 Zwiebeln", "240 g Bananen", "2 EL Olivenöl", "500 g Zwiebeln"))
        result = self.cost(recipe)
        lines = [(line["cents"], line["estimated"]) for line in result["lines"]]
        self.assertEqual(lines, [(30, True), (60, True), (27, False), (75, False)])
        self.assertEqual((result["cents"], result["estimated"], result["counted"]), (191, True, 4))

    def test_spices_and_spoonfuls_without_a_price_are_not_missed(self):
        self.bought("1 kg Mehl", 129)
        lines = ("500 g Mehl", "1 TL Zimt", "1 Prise Zucker", "500 ml Wasser", "Pfeffer", "1 EL Honig", "2 EL Salz")
        result = self.cost(self.recipe("Probe", lines))
        states = [line["state"] for line in result["lines"]]
        self.assertEqual(states, ["counted", "little", "little", "little", "to_taste", "no_price", "little"])
        self.assertEqual((result["counted"], result["of"]), (1, 2))
        # With a price, a spice counts like anything else
        self.set_price(self.product("Zimt")["id"], price_cents=199, amount="40", unit_id=self.unit("g")["id"])
        result = self.cost(self.recipe("Noch eine", ("5 g Zimt",)))
        self.assertEqual((result["lines"][0]["state"], result["cents"]), ("counted", 25))

    def test_a_unit_that_cannot_be_converted_is_named(self):
        # Nobody knows what a bunch of lovage weighs
        self.bought("1 Bund Liebstöckel", 99)
        recipe = self.recipe("Kräuterbutter", ("20 g Liebstöckel",))
        result = self.cost(recipe)
        self.assertEqual(
            (result["cents"], result["per_serving_cents"], result["counted"], result["of"]), (None, None, 0, 1)
        )
        self.assertEqual(result["lines"][0]["state"], "no_unit")


class WeekAndListTests(CostSupport, unittest.TestCase):
    def week(self) -> dict:
        return self.alex.get(f"{self.base}/plan", params={"start": MONDAY}).json()["cost"]

    def test_the_week_costs_what_its_recipes_cost_for_the_portions_planned(self):
        self.pantry_for_pancakes()
        recipe = self.recipe("Palatschinken", ("250 g Mehl", "2 Eier", "500 ml Milch", "50 g Butter", "Salz"))
        empty = {"currency": "EUR", "cents": None, "counted": 0, "of": 0, "budget_cents": None, "priced": True}
        self.assertEqual(self.week(), empty)
        slot = self.alex.get(f"{self.base}/meal-slots").json()[-1]["id"]
        body = {"day": "2026-11-24", "kind": "recipe", "recipe_id": recipe, "slot_id": slot, "servings": 8}
        self.assertEqual(self.alex.post(f"{self.base}/plan/entries", json=body).status_code, 201)
        # Twice the recipe: 2 x 161.55
        self.assertEqual(self.week(), empty | {"cents": 323, "counted": 3, "of": 4})
        # Something from the pantry counts as it is; a note and leftovers cost nothing
        milk = self.product("Milch")["id"]
        glass = {"day": "2026-11-25", "kind": "product", "product_id": milk, "amount": "250", "slot_id": slot}
        glass["unit_id"] = self.unit("ml")["id"]
        self.assertEqual(self.alex.post(f"{self.base}/plan/entries", json=glass).status_code, 201)
        self.alex.post(f"{self.base}/plan/entries", json={"day": "2026-11-26", "kind": "note", "note": "auswärts"})
        self.assertEqual((self.week()["cents"], self.week()["of"]), (353, 5))

    def test_the_household_has_a_currency_and_a_budget(self):
        group = self.alex.get(f"/v1/groups/{self.gid}").json()
        self.assertEqual((group["currency"], group["weekly_budget_cents"]), ("EUR", None))
        self.assertFalse(self.week()["priced"])
        changed = self.alex.patch(f"/v1/groups/{self.gid}", json={"currency": "CHF", "weekly_budget_cents": 12000})
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual((self.week()["currency"], self.week()["budget_cents"]), ("CHF", 12000))
        self.assertEqual(self.alex.patch(f"/v1/groups/{self.gid}", json={"weekly_budget_cents": None}).status_code, 200)
        self.assertIsNone(self.week()["budget_cents"])
        refused = self.alex.patch(f"/v1/groups/{self.gid}", json={"currency": "XXX"})
        self.assertEqual((refused.status_code, refused.json()["detail"]["code"]), (422, "currency_invalid"))
        # Only an admin sets them
        self.assertEqual(self.sam.patch(f"/v1/groups/{self.gid}", json={"weekly_budget_cents": 1}).status_code, 403)

    def test_the_open_lines_of_the_list_say_what_they_will_cost(self):
        self.bought("1 kg Mehl", 129)
        self.bought("1 Bund Petersilie", 99)
        lines = ("500 g Mehl", "Mehl", "20 g Petersilie", "3 Zitronen", "Petersilie")
        items = [self.alex.post(f"{self.base}/shopping", json={"text": text}).json() for text in lines]
        # The same product twice is one line (750 g would be one too): look at what the list holds
        listed = {item["id"] for item in self.alex.get(f"{self.base}/shopping").json()["items"]}
        self.assertEqual(listed, {item["id"] for item in items})
        cost = self.alex.get(f"{self.base}/shopping/cost").json()
        self.assertEqual(cost["currency"], "EUR")
        by_item = {item["item_id"]: item["cents"] for item in cost["items"]}
        flour, parsley = self.product("Mehl")["id"], self.product("Petersilie")["id"]
        expected = {}
        for item in self.alex.get(f"{self.base}/shopping").json()["items"]:
            if item["product"]["id"] == flour:
                # With an amount: its share of the price (a half rounds up); without: the last purchase
                expected[item["id"]] = 65 if item["amount"] == "500" else 129
            elif item["product"]["id"] == parsley:
                # 20 g of a bunch that typically weighs 30 g
                expected[item["id"]] = 99 if item["amount"] is None else 66
        self.assertEqual(by_item, expected)
        # What is ticked is no longer open
        for item_id in expected:
            self.alex.patch(f"{self.base}/shopping/{item_id}", json={"checked": True})
        self.assertEqual(self.alex.get(f"{self.base}/shopping/cost").json()["items"], [])


class CheapWeekTests(CostSupport, unittest.TestCase):
    def propose(self, **body) -> list[dict]:
        slot = self.alex.get(f"{self.base}/meal-slots").json()[-1]["id"]
        answer = self.alex.post(
            f"{self.base}/plan/proposal", json={"start": MONDAY, "end": MONDAY, "slot_ids": [slot], **body}
        )
        self.assertEqual(answer.status_code, 200, answer.text)
        return answer.json()["items"]

    def test_a_cheap_week_puts_forward_what_costs_less(self):
        self.env.today = self.env.today.fromisoformat(MONDAY)
        self.set_price(self.bought("1 kg Rindfleisch"), price_cents=2400, amount="1000")
        self.set_price(self.bought("1 kg Huhn"), price_cents=1200, amount="1000")
        self.set_price(self.bought("1 kg Linsen"), price_cents=300, amount="1000")
        # Rated so that without the switch the roast wins by far
        roast = self.recipe("Braten", ("800 g Rindfleisch",))
        self.recipe("Hendl", ("800 g Huhn",))
        self.recipe("Linsen", ("400 g Linsen",))
        self.alex.put(f"{self.base}/recipes/{roast}/rating", json={"stars": 5})
        plain = self.propose()
        self.assertEqual(plain[0]["recipe"]["title"], "Braten")
        self.assertNotIn("cheap", [reason["code"] for reason in plain[0]["reasons"]])
        cheap = self.propose(cheap=True)
        self.assertEqual(cheap[0]["recipe"]["title"], "Linsen")
        # 400 g of lentils for four: 30 cents a portion, against the chicken's 2.40 in the middle
        self.assertIn(
            {"code": "cheap", "cents": 30},
            [{k: reason[k] for k in ("code", "cents")} for reason in cheap[0]["reasons"]],
        )


if __name__ == "__main__":
    unittest.main()
