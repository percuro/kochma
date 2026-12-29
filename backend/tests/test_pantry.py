"""The pantry: booking in and out exactly, undo, stocktaking, and what links it to the list and to cooking."""

import unittest

from tests.support import GroupSetupMixin


class PantryTests(GroupSetupMixin, unittest.TestCase):
    def test_a_household_without_a_pantry_is_told_nothing_about_one(self):
        flour = self.bought("500 g Mehl", best_before="2026-11-25")
        body = {"title": "Fladen", "servings": 4, "ingredients": [{"text": "1 kg Mehl"}], "steps": []}
        recipe = self.alex.post(f"{self.base}/recipes", json=body).json()
        entry = {"day": "2026-11-25", "kind": "recipe", "recipe_id": recipe["id"], "servings": 4}
        self.assertEqual(self.alex.post(f"{self.base}/plan/entries", json=entry).status_code, 201)

        def said() -> tuple:
            today = self.alex.get(f"{self.base}/today").json()
            week = self.alex.get(f"{self.base}/plan").json()
            days = {"start": "2026-11-24", "end": "2026-11-30"}
            [need] = self.alex.post(f"{self.base}/plan/shopping/preview", json=days).json()["lines"]
            pantry = self.alex.get(f"{self.base}/pantry").json()
            marked = self.alex.get(f"{self.base}/recipes/{recipe['id']}").json()["ingredients"][0]["stock"]
            return (
                len(today["expiring"]),
                len(week["expiring"]),
                [item["missing"] for item in week["tomorrow"]],
                (need["stock_known"], need["to_buy"]),
                (len(pantry["products"]), len(pantry["soon"])),
                marked is not None,
            )

        with_pantry = (1, 1, [["Mehl"]], (True, "500"), (1, 1), True)
        self.assertEqual(said(), with_pantry)
        self.alex.patch(self.base, json={"uses_pantry": False})
        self.assertEqual(said(), (0, 0, [], (False, "1000"), (0, 0), False))
        # Nothing is lost: it is still in the export, and back when the household wants it again
        exported = self.alex.get(f"{self.base}/export.json").json()
        self.assertEqual([entry["product_id"] for entry in exported["stock"]], [flour["product_id"]])
        self.alex.patch(self.base, json={"uses_pantry": True})
        self.assertEqual(said(), with_pantry)

    # ----- helpers -----

    def buy(self, text: str, client=None, key: str | None = None, **fields):
        headers = {"Idempotency-Key": key} if key else {}
        return (client or self.alex).post(
            f"{self.base}/pantry/purchase", json={"text": text, **fields}, headers=headers
        )

    def bought(self, text: str, **fields) -> dict:
        response = self.buy(text, **fields)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def use(self, product_id: int, amount: str | None = None, **fields):
        body = {"product_id": product_id, **fields}
        if amount is not None:
            body["amount"] = amount
        return self.alex.post(f"{self.base}/pantry/consume", json=body)

    def stock(self, product_id: int) -> dict:
        return self.alex.get(f"{self.base}/pantry/products/{product_id}").json()

    def unit(self, name: str) -> dict:
        return next(unit for unit in self.alex.get(f"{self.base}/units").json() if unit["name"] == name)

    def location(self, name: str) -> dict:
        return next(place for place in self.alex.get(f"{self.base}/locations").json() if place["name"] == name)

    def shopping(self) -> list[dict]:
        return self.alex.get(f"{self.base}/shopping").json()["items"]

    def journal(self, **params) -> list[dict]:
        return self.alex.get(f"{self.base}/pantry/log", params=params).json()["lines"]

    # ----- counting exactly -----

    def test_a_new_household_has_places_to_keep_things(self):
        places = self.alex.get(f"{self.base}/locations").json()
        self.assertEqual(
            [(p["name"], p["frozen"]) for p in places], [("Kühlschrank", False), ("Tiefkühler", True), ("Speis", False)]
        )

    def test_mass_is_counted_in_grams_whatever_it_was_bought_in(self):
        flour = self.bought("1 kg Mehl")["product_id"]
        self.bought("500 g Mehl")
        stock = self.stock(flour)
        self.assertEqual((stock["total"], stock["unit"]["name"]), ("1500", "g"))
        self.assertTrue(stock["tracked"])
        self.assertEqual(len(stock["entries"]), 2)

    def test_three_thirds_of_a_pack_are_exactly_one_pack(self):
        butter = self.bought("1/3 Packung Butter")["product_id"]
        self.bought("1/3 Packung Butter")
        self.bought("1/3 Packung Butter")
        self.assertEqual(self.stock(butter)["total"], "1")
        self.use(butter, "1/3", unit_id=self.unit("Packung")["id"])
        self.use(butter, "1/3", unit_id=self.unit("Packung")["id"])
        self.use(butter, "1/3", unit_id=self.unit("Packung")["id"])
        self.assertEqual(self.stock(butter)["entries"], [])
        self.assertEqual(self.stock(butter)["total"], "0")

    def test_a_unit_the_product_cannot_be_converted_from_is_asked_for_once(self):
        butter = self.bought("250 g Butter")["product_id"]
        refused = self.buy("1 Packung Butter")
        self.assertEqual(refused.status_code, 422)
        detail = refused.json()["detail"]
        self.assertEqual(
            (detail["code"], detail["params"]["unit"], detail["params"]["stock_unit"]), ("unit_unknown", "Packung", "g")
        )
        self.assertEqual(self.stock(butter)["total"], "250")
        # The answer is kept: one pack is 250 g
        self.bought("1 Packung Butter", per_unit="250")
        self.bought("2 Packung Butter")
        stock = self.stock(butter)
        self.assertEqual(stock["total"], "1000")
        self.assertEqual([(own["unit"]["name"], own["amount"]) for own in stock["units"]], [("Packung", "250")])

    def test_a_pack_and_grams_of_butter_add_up_on_the_shopping_list_once_the_pack_is_known(self):
        self.alex.post(f"{self.base}/shopping", json={"text": "1 Packung Butter"})
        self.alex.post(f"{self.base}/shopping", json={"text": "100 g Butter"})
        self.assertEqual(len(self.shopping()), 2)
        self.alex.post(f"{self.base}/shopping/clear-checked")
        butter = self.shopping()[0]["product"]["id"]
        for item in self.shopping():
            self.alex.delete(f"{self.base}/shopping/{item['id']}")
        self.alex.patch(f"{self.base}/products/{butter}", json={"stock_unit_id": self.unit("g")["id"]})
        put = self.alex.put(
            f"{self.base}/products/{butter}/units",
            json={"units": [{"unit_id": self.unit("Packung")["id"], "amount": "250"}]},
        )
        self.assertEqual(put.status_code, 200, put.text)
        self.alex.post(f"{self.base}/shopping", json={"text": "1 Packung Butter"})
        self.alex.post(f"{self.base}/shopping", json={"text": "100 g Butter"})
        [line] = self.shopping()
        self.assertEqual((line["amount"], line["unit"]["name"]), ("7/5", "Packung"))

    def test_a_product_without_amounts_is_there_or_not(self):
        salt = self.bought("1 kg Salz")["product_id"]
        self.use(salt)
        changed = self.alex.patch(f"{self.base}/products/{salt}", json={"presence_only": True, "min_amount": "1"})
        self.assertEqual(changed.status_code, 200, changed.text)
        # Below its minimum (not there): on the list, without an amount
        [line] = self.shopping()
        self.assertEqual((line["product"]["name"], line["amount"]), ("Salz", None))
        self.bought("Salz")
        self.bought("Salz")
        stock = self.stock(salt)
        self.assertEqual((stock["present"], stock["total"], len(stock["entries"])), (True, None, 1))
        self.assertEqual(self.use(salt).status_code, 200)
        self.assertFalse(self.stock(salt)["present"])

    def test_an_amount_is_needed_for_a_counted_product(self):
        refused = self.buy("Milch")
        self.assertEqual(refused.json()["detail"]["code"], "amount_needed")

    # ----- using up -----

    def test_using_takes_the_opened_and_then_the_earliest_first(self):
        early = self.bought("1 l Milch", best_before="2026-11-26")
        late = self.bought("1 l Milch", best_before="2026-11-30")
        milk = early["product_id"]
        self.use(milk, "1500")
        [left] = self.stock(milk)["entries"]
        self.assertEqual((left["best_before"], left["amount"]), ("2026-11-30", "500"))
        newer = self.bought("1 l Milch", best_before="2026-12-05")
        entry = next(e for e in self.stock(milk)["entries"] if e["best_before"] == "2026-12-05")
        self.alex.patch(f"{self.base}/pantry/entries/{entry['id']}", json={"opened": True})
        self.use(milk, "200")
        amounts = {e["best_before"]: e["amount"] for e in self.stock(milk)["entries"]}
        self.assertEqual(amounts, {"2026-11-30": "500", "2026-12-05": "800"})
        self.assertTrue(late["batch"] and newer["batch"])

    def test_using_more_than_there_is_never_goes_below_zero(self):
        milk = self.bought("500 ml Milch")["product_id"]
        used = self.use(milk, "3", unit_id=self.unit("l")["id"])
        self.assertEqual(used.status_code, 200, used.text)
        [short] = used.json()["short"]
        self.assertEqual((short["name"], short["amount"], short["unit"]["name"]), ("Milch", "2500", "ml"))
        stock = self.stock(milk)
        self.assertEqual((stock["total"], stock["entries"]), ("0", []))

    def test_spoiled_is_its_own_kind_in_the_journal(self):
        milk = self.bought("1 l Milch")["product_id"]
        entry = self.stock(milk)["entries"][0]["id"]
        self.use(milk, entry_id=entry, spoiled=True)
        self.assertEqual([line["kind"] for line in self.journal(product_id=milk)], ["spoiled", "purchase"])

    # ----- undo, replays -----

    def test_undo_brings_a_used_up_entry_back_and_twice_does_nothing(self):
        milk = self.bought("1 l Milch", best_before="2026-11-28", location_id=self.location("Kühlschrank")["id"])[
            "product_id"
        ]
        batch = self.use(milk).json()["batch"]
        self.assertEqual(self.stock(milk)["entries"], [])
        self.assertEqual(self.alex.post(f"{self.base}/pantry/log/{batch}/undo").status_code, 200)
        [entry] = self.stock(milk)["entries"]
        self.assertEqual((entry["amount"], entry["best_before"]), ("1000", "2026-11-28"))
        self.assertEqual(entry["location_id"], self.location("Kühlschrank")["id"])
        self.alex.post(f"{self.base}/pantry/log/{batch}/undo")
        self.assertEqual(self.stock(milk)["total"], "1000")
        self.assertTrue(self.journal(product_id=milk)[0]["undone"])

    def test_undoing_a_purchase_removes_it(self):
        done = self.bought("6 Eier")
        self.alex.post(f"{self.base}/pantry/log/{done['batch']}/undo")
        self.assertEqual(self.stock(done["product_id"])["entries"], [])

    def test_the_same_booking_sent_twice_is_booked_once(self):
        first = self.buy("1 l Milch", key="offline-0001")
        again = self.buy("1 l Milch", key="offline-0001")
        self.assertEqual(again.status_code, 200)
        self.assertEqual(again.headers.get("Idempotent-Replayed"), "true")
        self.assertEqual(again.json()["batch"], first.json()["batch"])
        self.assertEqual(self.stock(first.json()["product_id"])["total"], "1000")

    # ----- stocktaking -----

    def test_a_count_made_before_someone_else_booked_is_refused(self):
        flour = self.bought("1 kg Mehl")["product_id"]
        read = self.stock(flour)["version"]
        self.use(flour, "100")
        late = self.alex.post(f"{self.base}/pantry/count", json={"product_id": flour, "version": read, "amount": "500"})
        self.assertEqual(late.status_code, 409)
        self.assertEqual(late.json()["detail"]["code"], "changed_elsewhere")
        self.assertEqual(self.stock(flour)["total"], "900")
        current = self.stock(flour)["version"]
        counted = self.alex.post(
            f"{self.base}/pantry/count", json={"product_id": flour, "version": current, "amount": "500"}
        )
        self.assertEqual(counted.status_code, 200, counted.text)
        self.assertEqual(self.stock(flour)["total"], "500")
        self.assertEqual(self.journal(product_id=flour)[0]["kind"], "correct")
        more = self.alex.post(
            f"{self.base}/pantry/count",
            json={
                "product_id": flour,
                "version": self.stock(flour)["version"],
                "amount": "2",
                "unit_id": self.unit("kg")["id"],
            },
        )
        self.assertEqual(more.status_code, 200, more.text)
        self.assertEqual(self.stock(flour)["total"], "2000")

    # ----- minimum -----

    def test_below_its_minimum_a_product_goes_on_the_list_once(self):
        flour = self.bought("1 kg Mehl")["product_id"]
        self.alex.patch(f"{self.base}/products/{flour}", json={"min_amount": "500"})
        self.assertEqual(self.shopping(), [])
        self.use(flour, "600")
        self.use(flour, "100")
        [line] = self.shopping()
        self.assertEqual((line["product"]["name"], line["amount"], line["unit"]["name"]), ("Mehl", "100", "g"))
        self.assertTrue(self.alex.get(f"{self.base}/pantry").json()["products"][0]["low"])

    # ----- places -----

    def test_into_the_freezer_notes_the_day_and_out_again_forgets_it(self):
        freezer = self.location("Tiefkühler")["id"]
        meat = self.bought("1,2 kg Schweinsschulter", location_id=freezer)["product_id"]
        [entry] = self.stock(meat)["entries"]
        self.assertEqual((entry["location_id"], entry["frozen_on"]), (freezer, "2026-11-24"))
        fridge = self.location("Kühlschrank")["id"]
        self.alex.patch(f"{self.base}/pantry/entries/{entry['id']}", json={"location_id": fridge})
        [entry] = self.stock(meat)["entries"]
        self.assertEqual((entry["location_id"], entry["frozen_on"]), (fridge, None))
        # The product remembers where it is usually kept
        self.assertEqual(self.stock(meat)["location_id"], freezer)

    def test_a_shelf_life_suggests_the_date(self):
        milk = self.bought("1 l Milch", best_before="2026-12-01")["product_id"]
        self.assertEqual(self.stock(milk)["shelf_days"], 7)
        self.bought("1 l Milch")
        self.assertEqual(sorted(e["best_before"] for e in self.stock(milk)["entries"]), ["2026-12-01", "2026-12-01"])

    def test_deleting_a_place_keeps_what_was_there(self):
        fridge = self.location("Kühlschrank")["id"]
        milk = self.bought("1 l Milch", location_id=fridge)["product_id"]
        self.assertEqual(self.alex.delete(f"{self.base}/locations/{fridge}").status_code, 204)
        [entry] = self.stock(milk)["entries"]
        self.assertIsNone(entry["location_id"])

    def test_runs_out_soon(self):
        self.bought("1 l Milch", best_before="2026-11-25")
        self.bought("1 kg Mehl", best_before="2027-08-01")
        soon = self.alex.get(f"{self.base}/pantry").json()["soon"]
        self.assertEqual([(item["name"], item["best_before"]) for item in soon], [("Milch", "2026-11-25")])

    # ----- products -----

    def test_counting_in_another_unit_converts_everything(self):
        flour = self.bought("1500 g Mehl")["product_id"]
        self.alex.patch(f"{self.base}/products/{flour}", json={"min_amount": "500"})
        changed = self.alex.patch(f"{self.base}/products/{flour}", json={"stock_unit_id": self.unit("kg")["id"]})
        self.assertEqual(changed.status_code, 200, changed.text)
        stock = self.stock(flour)
        self.assertEqual((stock["total"], stock["unit"]["name"], stock["min_amount"]), ("3/2", "kg", "1/2"))
        self.use(flour, "500", unit_id=self.unit("g")["id"])
        self.assertEqual(self.stock(flour)["total"], "1")

    def test_two_names_for_the_same_thing_merge_their_stock(self):
        flour = self.bought("1 kg Mehl")["product_id"]
        wheat = self.bought("500 g Weizenmehl")["product_id"]
        merged = self.alex.post(f"{self.base}/products/{wheat}/merge", json={"into": flour})
        self.assertEqual(merged.status_code, 200, merged.text)
        self.assertEqual(self.stock(flour)["total"], "1500")
        self.assertEqual(len(self.journal(product_id=flour)), 2)

    def test_a_product_in_the_pantry_is_not_deleted(self):
        flour = self.bought("1 kg Mehl")["product_id"]
        refused = self.alex.delete(f"{self.base}/products/{flour}")
        self.assertEqual((refused.status_code, refused.json()["detail"]["params"]["stock"]), (409, 1))
        self.use(flour)
        self.assertEqual(self.alex.delete(f"{self.base}/products/{flour}").status_code, 204)

    # ----- from the shopping list -----

    def test_what_was_bought_goes_into_the_pantry(self):
        milk = self.alex.post(f"{self.base}/shopping", json={"text": "2 l Milch"}).json()
        water = self.alex.post(f"{self.base}/shopping", json={"text": "6 Flaschen Mineralwasser"}).json()
        for item in (milk, water):
            self.alex.patch(f"{self.base}/shopping/{item['id']}", json={"checked": True})
        self.assertEqual(self.alex.get(f"{self.base}/pantry/put-away").json()["item_ids"], [milk["id"], water["id"]])
        fridge = self.location("Kühlschrank")["id"]
        done = self.alex.post(
            f"{self.base}/pantry/put-away",
            json={
                "lines": [
                    {"item_id": milk["id"], "location_id": fridge, "best_before": "2026-12-01"},
                    {"item_id": water["id"], "never": True},
                ]
            },
        )
        self.assertEqual(done.status_code, 200, done.text)
        stock = self.stock(milk["product"]["id"])
        self.assertEqual((stock["total"], stock["entries"][0]["location_id"]), ("2000", fridge))
        self.assertEqual(self.alex.get(f"{self.base}/pantry/put-away").json()["item_ids"], [])
        self.assertTrue(all(item["stocked"] for item in self.shopping()))
        # Water is never offered again
        self.alex.post(f"{self.base}/shopping/clear-checked")
        again = self.alex.post(f"{self.base}/shopping", json={"text": "6 Flaschen Mineralwasser"}).json()
        self.alex.patch(f"{self.base}/shopping/{again['id']}", json={"checked": True})
        self.assertEqual(self.alex.get(f"{self.base}/pantry/put-away").json()["item_ids"], [])
        # Undo puts the milk back on offer
        self.alex.post(f"{self.base}/pantry/log/{done.json()['batch']}/undo")
        self.assertEqual(self.stock(milk["product"]["id"])["total"], "0")

    def test_a_line_without_amount_asks_for_one(self):
        item = self.alex.post(f"{self.base}/shopping", json={"text": "Butter"}).json()
        self.alex.patch(f"{self.base}/shopping/{item['id']}", json={"checked": True})
        refused = self.alex.post(f"{self.base}/pantry/put-away", json={"lines": [{"item_id": item["id"]}]})
        self.assertEqual(refused.status_code, 422)
        self.assertEqual(refused.json()["detail"]["params"]["item_id"], item["id"])
        done = self.alex.post(
            f"{self.base}/pantry/put-away",
            json={"lines": [{"item_id": item["id"], "amount": "250", "unit_id": self.unit("g")["id"]}]},
        )
        self.assertEqual(done.status_code, 200, done.text)
        self.assertEqual(self.stock(item["product"]["id"])["total"], "250")

    # ----- cooking -----

    def recipe(self) -> dict:
        recipe = {
            "title": "Palatschinken",
            "servings": 4,
            "ingredients": [{"text": "120 g Mehl"}, {"text": "250 ml Milch"}, {"text": "2 Eier"}, {"text": "Salz"}],
            "steps": ["Verrühren.", "Ausbacken."],
        }
        return self.alex.post(f"{self.base}/recipes", json=recipe).json()

    def test_cooking_books_what_was_confirmed(self):
        flour = self.bought("1 kg Mehl")["product_id"]
        milk = self.bought("250 ml Milch")["product_id"]
        recipe = self.recipe()
        cooked = self.alex.post(
            f"{self.base}/recipes/{recipe['id']}/cooked",
            json={
                "servings": 8,
                "used": [
                    {"product_id": flour, "amount": "240", "unit_id": self.unit("g")["id"]},
                    {"product_id": milk, "amount": "500", "unit_id": self.unit("ml")["id"]},
                ],
            },
        )
        self.assertEqual(cooked.status_code, 200, cooked.text)
        body = cooked.json()
        self.assertEqual(body["cooked_count"], 1)
        self.assertEqual([(s["name"], s["amount"]) for s in body["short"]], [("Milch", "250")])
        self.assertEqual(self.stock(flour)["total"], "760")
        lines = self.journal()
        self.assertEqual({line["recipe_id"] for line in lines if line["batch"] == body["batch"]}, {recipe["id"]})
        # One undo takes back all of it
        self.alex.post(f"{self.base}/pantry/log/{body['batch']}/undo")
        self.assertEqual(self.stock(flour)["total"], "1000")

    def test_a_recipe_shows_what_is_there(self):
        self.bought("1 kg Mehl")
        self.bought("100 ml Milch")
        recipe = self.alex.get(f"{self.base}/recipes/{self.recipe()['id']}").json()
        stock = {item["product"]["name"]: item["stock"] for item in recipe["ingredients"]}
        self.assertEqual(stock["Mehl"], {"present": True, "available": "1000", "presence_only": False})
        self.assertEqual(stock["Milch"], {"present": True, "available": "100", "presence_only": False})
        self.assertIsNone(stock["Eier"])

    def test_pieces_are_pieces_even_when_the_pantry_counts_packs(self):
        eggs = self.bought("1 Packung Eier", per_unit=None)["product_id"]
        pack = self.unit("Packung")["id"]
        self.alex.put(
            f"{self.base}/products/{eggs}/units",
            json={"units": [{"unit_id": self.unit("Stück")["id"], "amount": "1/10"}]},
        )
        recipe = self.recipe()
        used = {"used": [{"product_id": eggs, "amount": "2", "pieces": True}]}
        self.alex.post(f"{self.base}/recipes/{recipe['id']}/cooked", json=used)
        self.assertEqual(self.stock(eggs)["total"], "4/5")
        self.use(eggs, "1", pieces=True)
        self.assertEqual(self.stock(eggs)["total"], "7/10")
        self.assertEqual(self.stock(eggs)["unit"]["id"], pack)

    def test_cooked_twice_with_the_same_key_counts_once(self):
        flour = self.bought("1 kg Mehl")["product_id"]
        recipe = self.recipe()
        body = {"used": [{"product_id": flour, "amount": "120", "unit_id": self.unit("g")["id"]}]}
        for _ in range(2):
            self.alex.post(
                f"{self.base}/recipes/{recipe['id']}/cooked", json=body, headers={"Idempotency-Key": "cooked-0001"}
            )
        self.assertEqual(self.stock(flour)["total"], "880")
        self.assertEqual(self.alex.get(f"{self.base}/recipes/{recipe['id']}").json()["cooked_count"], 1)

    # ----- the household -----

    def test_the_export_has_the_pantry(self):
        self.bought("1 kg Mehl", best_before="2027-01-01")
        export = self.alex.get(f"{self.base}/export.json").json()
        self.assertEqual([place["name"] for place in export["locations"]], ["Kühlschrank", "Tiefkühler", "Speis"])
        self.assertEqual([(e["amount"], e["best_before"]) for e in export["stock"]], [("1000", "2027-01-01")])
        self.assertEqual([line["kind"] for line in export["stock_log"]], ["purchase"])

    def test_both_members_book_in_the_same_pantry(self):
        flour = self.bought("1 kg Mehl")["product_id"]
        self.sam.post(f"{self.base}/pantry/consume", json={"product_id": flour, "amount": "300"})
        self.assertEqual(self.stock(flour)["total"], "700")
        self.assertEqual([line["user"] for line in self.journal()], ["Sam", "Alex"])


if __name__ == "__main__":
    unittest.main()
