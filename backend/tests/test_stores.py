"""Shops with their own way through the aisles, and what is bought regularly."""

import json
import unittest
from datetime import UTC, date, datetime, timedelta

from app.models.shopping import ShoppingItem, Staple
from app.services import staple_service
from tests.support import GroupSetupMixin

TODAY = date(2026, 11, 24)


class StoreTests(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.aisles = [aisle["id"] for aisle in self.alex.get(f"{self.base}/aisles").json()]

    def store(self, name: str = "Supermarkt") -> dict:
        response = self.alex.post(f"{self.base}/stores", json={"name": name})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_a_household_has_no_stores_to_start_with(self):
        self.assertEqual(self.alex.get(f"{self.base}/stores").json(), [])

    def test_a_new_store_has_every_aisle_in_the_households_order(self):
        store = self.store("  Billa   am Eck ")
        self.assertEqual(store["name"], "Billa am Eck")
        self.assertEqual(store["aisles"], [{"aisle_id": aisle, "hidden": False} for aisle in self.aisles])
        self.assertEqual(self.sam.get(f"{self.base}/stores").json(), [store])

    def test_a_store_walks_the_aisles_in_its_own_order_and_leaves_some_out(self):
        store, market = self.store(), self.store("Bauernmarkt")
        back = list(reversed(self.aisles))
        order = [{"aisle_id": aisle, "hidden": aisle == back[0]} for aisle in back]
        saved = self.sam.put(f"{self.base}/stores/{market['id']}/aisles", json={"aisles": order})
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json()["aisles"], order)
        stores = self.alex.get(f"{self.base}/stores").json()
        # The other store and the household's own order are as they were
        self.assertEqual([entry["name"] for entry in stores], ["Supermarkt", "Bauernmarkt"])
        self.assertEqual(stores[0]["aisles"], store["aisles"])
        self.assertEqual([aisle["id"] for aisle in self.alex.get(f"{self.base}/aisles").json()], self.aisles)

    def test_the_order_names_every_aisle_once(self):
        store = self.store()
        for aisles in (self.aisles[:-1], [*self.aisles, self.aisles[0]], [*self.aisles[:-1], 99999]):
            with self.subTest(aisles=aisles):
                wrong = self.alex.put(
                    f"{self.base}/stores/{store['id']}/aisles", json={"aisles": [{"aisle_id": a} for a in aisles]}
                )
                self.assertEqual((wrong.status_code, wrong.json()["detail"]["code"]), (409, "aisles_changed"))

    def test_an_aisle_added_later_comes_last_and_a_removed_one_is_gone(self):
        store = self.store()
        order = [{"aisle_id": aisle, "hidden": False} for aisle in reversed(self.aisles)]
        self.alex.put(f"{self.base}/stores/{store['id']}/aisles", json={"aisles": order})
        new = self.alex.post(f"{self.base}/aisles", json={"name": "Drogerie"}).json()
        self.assertEqual(self.alex.delete(f"{self.base}/aisles/{self.aisles[0]}").status_code, 204)
        aisles = self.alex.get(f"{self.base}/stores").json()[0]["aisles"]
        self.assertEqual(aisles, [*order[:-1], {"aisle_id": new["id"], "hidden": False}])

    def test_a_store_is_renamed_and_removed(self):
        store = self.store()
        renamed = self.alex.patch(f"{self.base}/stores/{store['id']}", json={"name": "Spar"})
        self.assertEqual(renamed.json()["name"], "Spar")
        self.assertEqual(self.alex.patch(f"{self.base}/stores/{store['id']}", json={"name": "  "}).status_code, 422)
        self.assertEqual(self.sam.delete(f"{self.base}/stores/{store['id']}").status_code, 204)
        self.assertEqual(self.alex.get(f"{self.base}/stores").json(), [])
        missing = self.alex.delete(f"{self.base}/stores/{store['id']}")
        self.assertEqual((missing.status_code, missing.json()["detail"]["code"]), (404, "store_not_found"))

    def test_there_is_a_limit_to_the_number_of_stores(self):
        for number in range(12):
            self.store(f"Markt {number}")
        full = self.alex.post(f"{self.base}/stores", json={"name": "Noch einer"})
        self.assertEqual((full.status_code, full.json()["detail"]["code"]), (422, "store_limit"))

    def test_stores_move_with_the_household(self):
        store = self.store("Bauernmarkt")
        order = [{"aisle_id": aisle, "hidden": index == 0} for index, aisle in enumerate(reversed(self.aisles))]
        self.alex.put(f"{self.base}/stores/{store['id']}/aisles", json={"aisles": order})
        self.store("Noch nicht geordnet")
        export = self.alex.get(f"{self.base}/export.json").json()
        self.assertEqual([entry["name"] for entry in export["stores"]], ["Bauernmarkt", "Noch nicht geordnet"])
        imported = self.alex.post("/v1/groups/import", content=json.dumps(export).encode())
        self.assertEqual(imported.status_code, 201, imported.text)
        base = f"/v1/groups/{imported.json()['group_id']}"
        names = {aisle["id"]: aisle["name"] for aisle in self.alex.get(f"{self.base}/aisles").json()}
        moved = {aisle["id"]: aisle["name"] for aisle in self.alex.get(f"{base}/aisles").json()}
        stores = self.alex.get(f"{base}/stores").json()
        self.assertEqual(
            [(moved[item["aisle_id"]], item["hidden"]) for item in stores[0]["aisles"]],
            [(names[item["aisle_id"]], item["hidden"]) for item in order],
        )
        self.assertEqual([item["hidden"] for item in stores[1]["aisles"]], [False] * len(self.aisles))
        # An aisle the file does not have is refused
        export["stores"][0]["aisles"][0]["aisle_id"] = 99999
        self.assertEqual(self.alex.post("/v1/groups/import", content=json.dumps(export).encode()).status_code, 422)
        # More stores than a household may have are refused, as through the API
        export["stores"] = [dict(export["stores"][1], name=f"Geschäft {n}") for n in range(13)]
        self.assertEqual(self.alex.post("/v1/groups/import", content=json.dumps(export).encode()).status_code, 422)


class StapleTests(GroupSetupMixin, unittest.TestCase):
    def items(self) -> list[tuple[str | None, str, bool]]:
        items = self.alex.get(f"{self.base}/shopping").json()["items"]
        return [(item["amount"], item["product"]["name"], item["checked"]) for item in items]

    def staples(self) -> list[dict]:
        return self.alex.get(f"{self.base}/staples").json()

    def typed(self, text: str, every_days: int = 7, client=None) -> dict:
        response = (client or self.alex).post(f"{self.base}/staples", json={"text": text, "every_days": every_days})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def run_on(self, day: date) -> int:
        """The loop's round at noon of ``day``."""
        self.env.today = day
        with self.env.SessionLocal() as db:
            return staple_service.run_due(db, datetime(day.year, day.month, day.day, 12, tzinfo=UTC))

    def test_a_typed_staple_goes_on_the_list_now_and_again_after_its_interval(self):
        staple = self.typed("2 l Milch, fettarm")
        self.assertEqual(
            (staple["amount"], staple["unit"]["name"], staple["product"]["name"], staple["note"]),
            ("2", "l", "Milch", "fettarm"),
        )
        self.assertEqual((staple["every_days"], staple["next_on"], staple["paused"]), (7, "2026-12-01", False))
        self.assertEqual(self.items(), [("2", "Milch", False)])
        # Nothing before its day; bought in the meantime, it comes again on the day
        item = self.alex.get(f"{self.base}/shopping").json()["items"][0]
        self.alex.patch(f"{self.base}/shopping/{item['id']}", json={"checked": True})
        self.assertEqual(self.run_on(TODAY + timedelta(days=6)), 0)
        self.assertEqual(self.run_on(TODAY + timedelta(days=7)), 1)
        self.assertEqual(self.items(), [("2", "Milch", True), ("2", "Milch", False)])
        self.assertEqual(self.staples()[0]["next_on"], "2026-12-08")
        # A second round on the same day adds nothing
        self.assertEqual(self.run_on(TODAY + timedelta(days=7)), 0)
        self.assertEqual(len(self.items()), 2)

    def test_a_staple_of_someone_who_left_is_added_in_the_name_of_a_member(self):
        self.typed("Kaffee", 7, client=self.sam)
        item = self.alex.get(f"{self.base}/shopping").json()["items"][0]
        self.alex.patch(f"{self.base}/shopping/{item['id']}", json={"checked": True})
        left = self.alex.patch(f"{self.base}/members/{self.sam_id}", json={"active": False})
        self.assertEqual(left.status_code, 200, left.text)
        self.assertEqual(self.run_on(TODAY + timedelta(days=7)), 1)
        with self.env.SessionLocal() as db:
            added = db.query(ShoppingItem).order_by(ShoppingItem.id.desc()).first()
            self.assertEqual(added.created_by, self.alex_id)

    def test_what_still_waits_on_the_list_is_not_added_twice(self):
        self.typed("Kaffee", 14)
        self.assertEqual(self.run_on(TODAY + timedelta(days=14)), 0)
        self.assertEqual(self.items(), [(None, "Kaffee", False)])
        # The day moved on all the same
        self.assertEqual(self.staples()[0]["next_on"], "2026-12-22")

    def test_a_line_of_the_list_becomes_a_staple_without_being_added_again(self):
        item = self.alex.post(f"{self.base}/shopping", json={"text": "6 Eier"}).json()
        staple = self.sam.post(f"{self.base}/staples", json={"item_id": item["id"], "every_days": 28})
        self.assertEqual(staple.status_code, 200, staple.text)
        self.assertEqual((staple.json()["amount"], staple.json()["next_on"]), ("6", "2026-12-22"))
        self.assertEqual(self.items(), [("6", "Eier", False)])
        # Set again with another amount: one staple per product, with the new values
        self.alex.patch(f"{self.base}/shopping/{item['id']}", json={"text": "10 Eier", "version": item["version"]})
        again = self.alex.post(f"{self.base}/staples", json={"item_id": item["id"], "every_days": 7}).json()
        self.assertEqual((again["id"], again["amount"], again["every_days"]), (staple.json()["id"], "10", 7))
        self.assertEqual(len(self.staples()), 1)
        # The plural of a product means the same staple
        self.typed("12 Ei")
        self.assertEqual([(entry["amount"], entry["product"]["name"]) for entry in self.staples()], [("12", "Eier")])

    def test_a_request_names_a_line_or_a_text(self):
        item = self.alex.post(f"{self.base}/shopping", json={"text": "Brot"}).json()
        for body in (
            {"every_days": 7},
            {"text": "Brot", "every_days": 10},
            {"text": "", "every_days": 7},
        ):
            with self.subTest(body=body):
                self.assertEqual(self.alex.post(f"{self.base}/staples", json=body).status_code, 422)
        # A line that is being rewritten: what the text says, and nothing added to the list
        both = self.alex.post(f"{self.base}/staples", json={"text": "2 Brot", "item_id": item["id"], "every_days": 7})
        self.assertEqual((both.status_code, both.json()["amount"], both.json()["next_on"]), (200, "2", "2026-12-01"))
        self.assertEqual(self.items(), [(None, "Brot", False)])
        gone = self.alex.post(f"{self.base}/staples", json={"item_id": 99999, "every_days": 7})
        self.assertEqual((gone.status_code, gone.json()["detail"]["code"]), (404, "item_not_found"))

    def test_a_paused_staple_waits_and_is_due_at_once_afterwards(self):
        staple = self.typed("Milch")
        self.alex.delete(f"{self.base}/shopping/{self.alex.get(f'{self.base}/shopping').json()['items'][0]['id']}")
        paused = self.alex.patch(f"{self.base}/staples/{staple['id']}", json={"paused": True}).json()
        self.assertTrue(paused["paused"])
        self.assertEqual(self.run_on(TODAY + timedelta(days=30)), 0)
        self.assertEqual(self.items(), [])
        resumed = self.alex.patch(f"{self.base}/staples/{staple['id']}", json={"paused": False}).json()
        self.assertEqual((resumed["paused"], resumed["next_on"]), (False, "2026-12-24"))
        self.assertEqual(self.run_on(TODAY + timedelta(days=30)), 1)
        self.assertEqual(self.items(), [(None, "Milch", False)])

    def test_another_interval_counts_from_today_and_a_staple_can_be_removed(self):
        staple = self.typed("Milch")
        changed = self.alex.patch(f"{self.base}/staples/{staple['id']}", json={"every_days": 28}).json()
        self.assertEqual((changed["every_days"], changed["next_on"]), (28, "2026-12-22"))
        self.assertEqual(
            self.alex.patch(f"{self.base}/staples/{staple['id']}", json={"every_days": 3}).status_code, 422
        )
        self.assertEqual(self.sam.delete(f"{self.base}/staples/{staple['id']}").status_code, 204)
        self.assertEqual(self.staples(), [])
        missing = self.alex.patch(f"{self.base}/staples/{staple['id']}", json={"paused": True})
        self.assertEqual((missing.status_code, missing.json()["detail"]["code"]), (404, "staple_not_found"))
        # The line it put on the list stays
        self.assertEqual(self.items(), [(None, "Milch", False)])

    def test_each_household_has_its_day_and_its_own_staples(self):
        self.typed("Milch")
        other = self.alex.post("/v1/groups", json={"name": "Zweiter Haushalt", "language": "de"}).json()
        self.alex.post(f"/v1/groups/{other['id']}/staples", json={"text": "Brot", "every_days": 7})
        for base in (self.base, f"/v1/groups/{other['id']}"):
            for item in self.alex.get(f"{base}/shopping").json()["items"]:
                self.alex.delete(f"{base}/shopping/{item['id']}")
        self.assertEqual(self.run_on(TODAY + timedelta(days=7)), 2)
        self.assertEqual(self.items(), [(None, "Milch", False)])
        theirs = self.alex.get(f"/v1/groups/{other['id']}/shopping").json()["items"]
        self.assertEqual([item["product"]["name"] for item in theirs], ["Brot"])

    def test_the_loop_of_the_app_uses_the_real_clock_and_its_own_session(self):
        staple = self.typed("Milch")
        self.alex.delete(f"{self.base}/shopping/{self.alex.get(f'{self.base}/shopping').json()['items'][0]['id']}")
        # Due long ago by the real clock (the tests' own day is 2026-11-24)
        with self.env.SessionLocal() as db:
            db.get(Staple, staple["id"]).next_on = date(2020, 1, 1)
            db.commit()
        staple_service.run_scheduled(self.env.SessionLocal)
        self.assertEqual(self.items(), [(None, "Milch", False)])
        self.assertGreater(self.staples()[0]["next_on"], "2026-12-01")
        staple_service.run_scheduled(self.env.SessionLocal)
        self.assertEqual(len(self.items()), 1)

    def test_a_staple_follows_its_product_when_products_are_merged_or_deleted(self):
        self.typed("Erdäpfel")
        self.alex.post(f"{self.base}/shopping", json={"text": "Kartoffeln"})
        products = {product["name"]: product["id"] for product in self.alex.get(f"{self.base}/products").json()}
        merged = self.alex.post(
            f"{self.base}/products/{products['Erdäpfel']}/merge", json={"into": products["Kartoffeln"]}
        )
        self.assertEqual(merged.status_code, 200, merged.text)
        self.assertEqual([entry["product"]["name"] for entry in self.staples()], ["Kartoffeln"])
        # A product that only a staple still names can be deleted; the staple goes with it
        for item in self.alex.get(f"{self.base}/shopping").json()["items"]:
            self.alex.delete(f"{self.base}/shopping/{item['id']}")
        self.assertEqual(self.alex.delete(f"{self.base}/products/{products['Kartoffeln']}").status_code, 204)
        self.assertEqual(self.staples(), [])

    def test_a_unit_a_staple_uses_is_in_use(self):
        self.alex.post(f"{self.base}/units", json={"name": "Kiste", "kind": "count"})
        self.typed("1 Kiste Mineralwasser")
        for item in self.alex.get(f"{self.base}/shopping").json()["items"]:
            self.alex.delete(f"{self.base}/shopping/{item['id']}")
        crate = next(unit for unit in self.alex.get(f"{self.base}/units").json() if unit["name"] == "Kiste")
        in_use = self.alex.delete(f"{self.base}/units/{crate['id']}")
        self.assertEqual((in_use.status_code, in_use.json()["detail"]["code"]), (409, "unit_in_use"))

    def test_staples_move_with_the_household(self):
        self.typed("2 l Milch")
        self.typed("Kaffee", 28)
        self.alex.patch(f"{self.base}/staples/{self.staples()[0]['id']}", json={"paused": True})
        export = self.alex.get(f"{self.base}/export.json").json()
        self.assertEqual(len(export["staples"]), 2)
        imported = self.alex.post("/v1/groups/import", content=json.dumps(export).encode())
        self.assertEqual(imported.status_code, 201, imported.text)
        moved = self.alex.get(f"/v1/groups/{imported.json()['group_id']}/staples").json()

        def plain(entries: list[dict]) -> list[tuple]:
            return [
                (
                    e["product"]["name"],
                    e["amount"],
                    e["unit"] and e["unit"]["name"],
                    e["every_days"],
                    e["next_on"],
                    e["paused"],
                )
                for e in entries
            ]

        self.assertEqual(plain(moved), plain(self.staples()))
        # The same product twice in a file is refused
        export["staples"].append(export["staples"][0])
        self.assertEqual(self.alex.post("/v1/groups/import", content=json.dumps(export).encode()).status_code, 422)
        # So is an interval the app does not offer
        export["staples"] = [dict(export["staples"][0], every_days=1)]
        self.assertEqual(self.alex.post("/v1/groups/import", content=json.dumps(export).encode()).status_code, 422)
