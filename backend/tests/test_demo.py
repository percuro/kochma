"""DEMO_MODE: the sample households, the hourly reset, what the demo refuses and what it allows."""

import unittest
from datetime import UTC, datetime
from unittest import mock

from sqlalchemy import func, select

from app import config
from app.models.group import Group
from app.models.plan import PlanEntry
from app.models.recipe import Recipe, RecipeRating
from app.models.shopping import ShoppingItem
from app.models.stock import StockEntry
from app.models.taste import Eater
from app.models.user import User, UserSession
from app.services import demo_service
from tests.support import ApiTestEnvironment

NOW = datetime(2026, 11, 24, 9, 30, tzinfo=UTC)


class DemoEnvironment(unittest.TestCase):
    def setUp(self):
        self.env = ApiTestEnvironment()
        self.demo_env = mock.patch.dict("os.environ", {"DEMO_MODE": "on", "PUSH": "", "BARCODE_LOOKUP": ""})
        self.demo_env.start()
        self.reset()
        self.client = self.env.client(demo_service.DEMO_USERNAME, demo_service.DEMO_PASSWORD)
        self.groups = {g["name"]: g["id"] for g in self.client.get("/v1/auth/me").json()["groups"]}

    def tearDown(self):
        self.demo_env.stop()
        self.env.close()

    def reset(self):
        db = self.env.SessionLocal()
        try:
            demo_service.reset(db, NOW)
        finally:
            db.close()

    def count(self, model, *where) -> int:
        db = self.env.SessionLocal()
        try:
            return db.scalar(select(func.count()).select_from(model).where(*where))
        finally:
            db.close()


class SampleDataTest(DemoEnvironment):
    def test_two_households_in_both_languages(self):
        self.assertEqual(set(self.groups), {"Familie Beispiel", "Sample household"})
        for gid in self.groups.values():
            self.assertEqual(self.count(Recipe, Recipe.group_id == gid), 8)
            self.assertEqual(self.count(Eater, Eater.group_id == gid, Eater.user_id.is_(None)), 2)

    def test_the_day_at_a_glance(self):
        today = self.client.get(f"/v1/groups/{self.groups['Sample household']}/today").json()
        self.assertEqual(today["day"], "2026-11-24")
        self.assertEqual(
            [(m["slot"], m["kind"], m["title"]) for m in today["meals"]],
            [
                ("Breakfast", "recipe", "Overnight oats with apple"),
                ("Morning snack", "product", "apples"),
                ("Dinner", "recipe", "Red lentil dal"),
            ],
        )
        self.assertEqual(len(today["shopping"]), 6)
        self.assertEqual([e["name"] for e in today["expiring"]], ["feta", "milk"])

    def test_the_shopping_list_is_in_the_order_of_the_shop(self):
        gid = self.groups["Familie Beispiel"]
        items = self.client.get(f"/v1/groups/{gid}/shopping").json()["items"]
        aisles = {a["id"]: a["name"] for a in self.client.get(f"/v1/groups/{gid}/aisles").json()}
        by_name = {item["product"]["name"]: aisles.get(item["aisle_id"]) for item in items}
        self.assertEqual(by_name["Champignons"], "Obst und Gemüse")
        self.assertEqual(by_name["Risottoreis"], "Nudeln, Reis, Konserven")
        self.assertEqual(by_name["Brot"], "Brot und Gebäck")
        self.assertTrue(all(by_name.values()))

    def test_there_are_two_shops_and_things_bought_regularly(self):
        gid = self.groups["Familie Beispiel"]
        aisles = {a["id"]: a["name"] for a in self.client.get(f"/v1/groups/{gid}/aisles").json()}
        supermarket, market = self.client.get(f"/v1/groups/{gid}/stores").json()
        self.assertEqual((supermarket["name"], market["name"]), ("Supermarkt", "Bauernmarkt"))
        self.assertFalse(any(item["hidden"] for item in supermarket["aisles"]))
        has = [aisles[item["aisle_id"]] for item in market["aisles"] if not item["hidden"]]
        self.assertEqual(has, ["Brot und Gebäck", "Obst und Gemüse", "Kühlregal", "Fleisch und Fisch"])
        staples = self.client.get(f"/v1/groups/{gid}/staples").json()
        self.assertEqual(
            [(s["product"]["name"], s["every_days"], s["paused"]) for s in staples],
            [
                ("Brot", 7, False),
                ("Joghurt", 7, False),
            ],
        )

    def test_the_week_has_leftovers_a_note_and_what_was_eaten(self):
        gid = self.groups["Familie Beispiel"]
        week = self.client.get(f"/v1/groups/{gid}/plan").json()
        titles = {entry["title"] for entry in week["entries"]}
        self.assertIn("Reste: Rindsgulasch", titles)
        self.assertIn("Essen bei Oma", {entry["note"] for entry in week["entries"]})
        done = {entry["title"] for entry in week["entries"] if entry["done"]}
        self.assertEqual(done, {"Rindsgulasch"})
        # Sunday: the week before (24 November 2026 is a Tuesday)
        last_week = self.client.get(f"/v1/groups/{gid}/plan", params={"week": "2026-11-22"}).json()
        self.assertEqual([(e["title"], e["done"]) for e in last_week["entries"]], [("Palatschinken", True)])

    def test_the_pantry_covers_what_the_recipes_need(self):
        gid = self.groups["Sample household"]
        recipes = self.client.get(f"/v1/groups/{gid}/recipes").json()
        pancakes = next(r for r in recipes if r["title"] == "Thin pancakes")
        recipe = self.client.get(f"/v1/groups/{gid}/recipes/{pancakes['id']}").json()
        stocked = {line["product"]["name"] for line in recipe["ingredients"] if line.get("stock")}
        self.assertTrue({"flour", "milk", "eggs"} <= stocked, stocked)

    def test_someone_avoids_mushrooms(self):
        gid = self.groups["Sample household"]
        recipes = self.client.get(f"/v1/groups/{gid}/recipes").json()
        risotto = next(r for r in recipes if r["title"] == "Mushroom risotto")
        self.assertEqual([t["name"] for t in risotto["tastes"]], ["Emma"])

    def test_ratings_and_cooking(self):
        self.assertEqual(self.count(RecipeRating), 8)
        gid = self.groups["Familie Beispiel"]
        recipes = self.client.get(f"/v1/groups/{gid}/recipes").json()
        goulash = next(r for r in recipes if r["title"] == "Rindsgulasch")
        self.assertEqual(goulash["my_rating"], 5)
        self.assertEqual(goulash["last_cooked_on"], "2026-11-23")


class ResetTest(DemoEnvironment):
    def test_a_reset_takes_back_what_visitors_did_and_keeps_them_logged_in(self):
        gid = self.groups["Sample household"]
        self.client.post(f"/v1/groups/{gid}/shopping", json={"text": "chocolate"})
        self.client.post(f"/v1/groups/{gid}/recipes", json={"title": "Toast", "ingredients": [], "steps": []})
        before = (self.count(Recipe), self.count(ShoppingItem), self.count(PlanEntry), self.count(StockEntry))
        self.reset()
        after = (self.count(Recipe), self.count(ShoppingItem), self.count(PlanEntry), self.count(StockEntry))
        self.assertEqual(after, (before[0] - 1, before[1] - 1, before[2], before[3]))
        self.assertEqual(self.count(Group), 2)
        # Same visitor, new households
        groups = self.client.get("/v1/auth/me").json()["groups"]
        self.assertEqual({g["name"] for g in groups}, {"Familie Beispiel", "Sample household"})
        self.assertEqual(self.count(UserSession), 1)

    def test_another_account_stops_the_demo(self):
        self.env.create_user("alex")
        db = self.env.SessionLocal()
        try:
            with self.assertRaisesRegex(config.ConfigError, "other accounts"):
                demo_service.reset(db, NOW)
        finally:
            db.close()
        self.assertEqual(self.count(User), 2)
        self.assertEqual(self.count(Group), 2)

    def test_next_full_hour(self):
        self.assertEqual(demo_service.seconds_until_next_hour(NOW), 30 * 60 + 1)


class SettingsTest(unittest.TestCase):
    def check(self, **env) -> None:
        with mock.patch.dict("os.environ", {"PUBLIC_URL": "https://demo.example.org", "DEMO_MODE": "on", **env}):
            config._check_demo_mode()

    def test_what_the_demo_turns_off(self):
        with mock.patch.dict("os.environ", {"PUBLIC_URL": "https://demo.example.org", "DEMO_MODE": "on"}):
            self.assertFalse(config.push_enabled())
            self.assertFalse(config.barcode_lookup_enabled())
            self.assertTrue(config.url_import_enabled())
        self.check()

    def test_settings_that_contradict_the_demo(self):
        for env, named in (
            ({"PUSH": "on"}, "PUSH=on"),
            ({"BARCODE_LOOKUP": "on"}, "BARCODE_LOOKUP=on"),
            ({"RECIPE_SHARING": "on"}, "RECIPE_SHARING=on"),
            ({"REGISTRATION": "open"}, "REGISTRATION=open"),
            ({"PASSWORD_LOGIN": "off"}, "PASSWORD_LOGIN=off"),
            ({"OIDC_ISSUER": "https://id.example.org"}, "OIDC_ISSUER"),
            ({"MAIL_FROM": "x <noreply@example.org>"}, "MAIL_FROM"),
            ({"ANTHROPIC_API_KEY": "sk-ant-x"}, "ANTHROPIC_API_KEY"),
        ):
            with self.subTest(named), self.assertRaisesRegex(config.ConfigError, named):
                self.check(**env)
        # Saying "off" to what the demo turns off anyway is fine
        self.check(PUSH="off", BARCODE_LOOKUP="off", REGISTRATION="invite")


class WhatTheDemoAllowsTest(DemoEnvironment):
    def assert_refused(self, response):
        self.assertEqual(response.status_code, 403, response.text)
        self.assertEqual(response.json()["detail"]["code"], "demo_not_allowed")

    def test_the_login_page_names_the_account(self):
        meta = self.env.client(None).get("/v1/meta").json()
        self.assertEqual(meta["demo"], {"username": "demo", "password": demo_service.DEMO_PASSWORD})
        self.assertFalse(meta["setup_needed"])
        self.assertIsNone(meta["vapid_public_key"])
        self.assertFalse(meta["barcode_lookup"])

    def test_a_normal_instance_says_nothing_of_a_demo(self):
        with mock.patch.dict("os.environ", {"DEMO_MODE": ""}):
            self.assertIsNone(self.env.client(None).get("/v1/meta").json()["demo"])

    def test_what_would_spoil_the_account_or_show_pictures_to_everyone(self):
        c, gid = self.client, self.groups["Sample household"]
        recipe = c.get(f"/v1/groups/{gid}/recipes").json()[0]["id"]
        me = c.get("/v1/auth/me").json()["id"]
        password = demo_service.DEMO_PASSWORD
        for method, path, body in (
            ("post", "/v1/account/password", {"current_password": password, "new_password": "x" * 20}),
            ("delete", "/v1/account/password", None),
            ("post", "/v1/account/email", {"email": "x@example.org"}),
            ("delete", "/v1/account/email", None),
            ("delete", "/v1/account/email/pending", None),
            ("post", "/v1/account/sessions/revoke-others", None),
            ("delete", "/v1/account/sessions/1", None),
            ("delete", "/v1/account", None),
            ("delete", "/v1/account/oidc", None),
            ("post", "/v1/account/tokens", {"label": "x", "group_id": gid, "scopes": ["read"]}),
            ("post", "/v1/account/push-subscription", {}),
            ("post", "/v1/account/push-test", None),
            ("post", "/v1/groups", {"name": "Mine"}),
            ("post", "/v1/groups/import/preview", None),
            ("post", "/v1/groups/import", None),
            ("patch", f"/v1/groups/{gid}/members/{me}", {"active": False}),
            ("delete", f"/v1/groups/{gid}", None),
            ("post", f"/v1/groups/{gid}/invites", None),
            ("post", f"/v1/groups/{gid}/recipes/{recipe}/photos", None),
            ("post", f"/v1/groups/{gid}/recipes/{recipe}/photos/from-url", {"url": "https://example.org/a.jpg"}),
            ("patch", "/v1/auth/me", {"display_name": "Someone"}),
        ):
            with self.subTest(f"{method.upper()} {path}"):
                kwargs = {"json": body} if body is not None else {}
                self.assert_refused(c.request(method.upper(), path, **kwargs))
        self.assertEqual(self.count(Group), 2)

    def test_what_a_visitor_can_try(self):
        c, gid = self.client, self.groups["Sample household"]
        self.assertEqual(c.patch("/v1/auth/me", json={"locale": "de"}).status_code, 200)
        added = c.post(f"/v1/groups/{gid}/shopping", json={"text": "2 l milk"})
        self.assertEqual(added.status_code, 201, added.text)
        recipe = c.get(f"/v1/groups/{gid}/recipes").json()[0]["id"]
        self.assertEqual(c.put(f"/v1/groups/{gid}/recipes/{recipe}/rating", json={"stars": 3}).status_code, 200)
        self.assertEqual(c.post(f"/v1/groups/{gid}/recipes/{recipe}/cooked").status_code, 200)
        self.assertEqual(c.get(f"/v1/groups/{gid}/export.json").status_code, 200)
        self.assertEqual(c.get("/v1/account/export.json").status_code, 200)


class NormalInstanceTest(unittest.TestCase):
    def test_nothing_is_refused_outside_the_demo(self):
        env = ApiTestEnvironment()
        try:
            env.create_user("alex")
            client = env.client("alex")
            self.assertEqual(client.post("/v1/groups", json={"name": "Ours"}).status_code, 201)
            self.assertEqual(client.patch("/v1/auth/me", json={"display_name": "Alex"}).status_code, 200)
        finally:
            env.close()


if __name__ == "__main__":
    unittest.main()
