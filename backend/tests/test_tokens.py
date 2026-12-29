"""Keys for other apps: read one household and/or write its shopping list, and nothing else."""

import re
import unittest
from datetime import timedelta

from fastapi.testclient import TestClient

from app.main import app
from app.models.api_token import ApiToken
from app.services.auth_service import utcnow
from app.services.token_service import ANY_SCOPE, TOKEN_ROUTES, token_rate_limiter
from tests.kitchen_support import SHAKSHUKA
from tests.support import PASSWORD, GroupSetupMixin


def code(response) -> str:
    return response.json()["detail"]["code"]


def all_routes() -> set[tuple[str, str]]:
    paths = app.openapi()["paths"]
    return {(method.upper(), path) for path, operations in paths.items() for method in operations}


class TokenTest(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        token_rate_limiter.reset()
        # Another app: no cookies, no CSRF header, no Origin
        self.other_app = TestClient(app)

    def make(self, scopes=("read", "shopping"), client=None, group_id=None, **fields) -> dict:
        response = (client or self.alex).post(
            "/v1/account/tokens",
            json={"label": "Home Assistant", "group_id": group_id or self.gid, "scopes": list(scopes), **fields},
        )
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def call(self, token: dict | str, method: str, path: str, **kwargs):
        raw = token if isinstance(token, str) else token["token"]
        return self.other_app.request(method, path, headers={"Authorization": f"Bearer {raw}"}, **kwargs)

    def test_the_day_can_be_asked_for_tomorrow_and_no_other(self):
        slot = self.alex.get(f"{self.base}/meal-slots").json()[-1]
        for day, title in (("2026-11-24", "Heute"), ("2026-11-25", "Morgen"), ("2026-11-26", "Übermorgen")):
            self.alex.post(
                f"{self.base}/plan/entries", json={"day": day, "slot_id": slot["id"], "kind": "note", "note": title}
            )
        self.alex.post(f"{self.base}/pantry/purchase", json={"text": "250 g Butter", "best_before": "2026-11-26"})
        token = self.make()
        today = self.call(token, "GET", f"{self.base}/today?date=2026-11-24").json()
        self.assertEqual(
            (today["day"], [m["title"] for m in today["meals"]], today["expiring"]), ("2026-11-24", ["Heute"], [])
        )
        tomorrow = self.call(token, "GET", f"{self.base}/today?date=2026-11-25").json()
        self.assertEqual((tomorrow["day"], [m["title"] for m in tomorrow["meals"]]), ("2026-11-25", ["Morgen"]))
        # What runs out on the asked day or the day after
        self.assertEqual([e["name"] for e in tomorrow["expiring"]], ["Butter"])
        for other in ("2026-11-23", "2026-11-26"):
            refused = self.call(token, "GET", f"{self.base}/today?date={other}")
            self.assertEqual((refused.status_code, code(refused)), (422, "date_out_of_range"))
            self.assertEqual(refused.json()["detail"]["params"], {"today": "2026-11-24"})

    def test_the_meals_of_several_days(self):
        slots = self.alex.get(f"{self.base}/meal-slots").json()
        for day, slot, title in (
            ("2026-11-20", slots[-1], "Vergangen"),
            ("2026-11-24", slots[-1], "Abends"),
            ("2026-11-24", slots[0], "Früh"),
            ("2026-11-29", slots[-1], "Sonntag"),
            ("2026-11-30", slots[-1], "Danach"),
        ):
            self.alex.post(
                f"{self.base}/plan/entries", json={"day": day, "slot_id": slot["id"], "kind": "note", "note": title}
            )
        token = self.make()

        def days(query: str = "") -> dict:
            response = self.call(token, "GET", f"{self.base}/days{query}")
            self.assertEqual(response.status_code, 200, response.text)
            return response.json()

        # The week of the test day unless told otherwise; within a day as the household orders its meals
        week = days()
        self.assertEqual((week["today"], week["start"], week["end"]), ("2026-11-24", "2026-11-23", "2026-11-29"))
        self.assertEqual(
            [(m["day"], m["title"], m["daytime"]) for m in week["meals"]],
            [
                ("2026-11-24", "Früh", "morning"),
                ("2026-11-24", "Abends", "evening"),
                ("2026-11-29", "Sonntag", "evening"),
            ],
        )
        # A meal says the same as in the day's answer
        today = self.call(token, "GET", f"{self.base}/today").json()["meals"][0]
        self.assertEqual(week["meals"][0], {"day": "2026-11-24", **today})
        self.assertEqual([m["title"] for m in days("?from=2026-11-16&to=2026-11-22")["meals"]], ["Vergangen"])
        self.assertEqual(len(days("?from=2026-10-01&to=2026-12-01")["meals"]), 5)
        for query, expected in (
            ("?from=2026-10-01&to=2026-12-02", "range_too_long"),
            ("?from=2026-11-24&to=2026-11-23", "invalid_range"),
        ):
            refused = self.call(token, "GET", f"{self.base}/days{query}")
            self.assertEqual((refused.status_code, code(refused)), (422, expected))

    def test_the_key_is_shown_once_and_only_its_hash_is_kept(self):
        token = self.make()
        self.assertTrue(token["token"].startswith("ak_"))
        self.assertEqual((token["group_name"], token["scopes"]), ("Test household", ["read", "shopping"]))
        listed = self.alex.get("/v1/account/tokens").json()
        self.assertEqual([item["id"] for item in listed], [token["id"]])
        self.assertNotIn("token", listed[0])
        with self.env.SessionLocal() as db:
            stored = db.get(ApiToken, token["id"])
            self.assertNotIn(token["token"], (stored.token_hash, stored.label, stored.scopes))

    def test_read_the_day_and_write_the_shopping_list_without_cookie_or_csrf(self):
        recipe = self.alex.post(f"{self.base}/recipes", json=SHAKSHUKA).json()
        slot = self.alex.get(f"{self.base}/meal-slots").json()[-1]
        self.alex.post(
            f"{self.base}/plan/entries",
            json={"day": "2026-11-24", "slot_id": slot["id"], "kind": "recipe", "recipe_id": recipe["id"]},
        )
        self.alex.post(f"{self.base}/pantry/purchase", json={"text": "250 g Butter", "best_before": "2026-11-25"})
        yoghurt = self.alex.post(f"{self.base}/pantry/purchase", json={"text": "500 g Joghurt"}).json()["product_id"]
        grams = next(unit for unit in self.alex.get(f"{self.base}/units").json() if unit["name"] == "g")
        snack = self.alex.get(f"{self.base}/meal-slots").json()[1]
        self.alex.post(
            f"{self.base}/plan/entries",
            json={
                "day": "2026-11-24",
                "slot_id": snack["id"],
                "kind": "product",
                "product_id": yoghurt,
                "amount": "150",
                "unit_id": grams["id"],
            },
        )
        token = self.make()

        added = self.call(token, "POST", f"{self.base}/shopping", json={"text": "1 l Milch"})
        self.assertEqual(added.status_code, 201, added.text)
        today = self.call(token, "GET", f"{self.base}/today")
        self.assertEqual(today.status_code, 200, today.text)
        day = today.json()
        self.assertEqual(day["day"], "2026-11-24")
        self.assertEqual(
            [(m["slot"], m["kind"], m["title"], m["amount"], m["unit"]) for m in day["meals"]],
            [("Vormittagssnack", "product", "Joghurt", "150", "g"), ("Abendessen", "recipe", "Shakshuka", None, None)],
        )
        self.assertEqual([item["text"] for item in day["shopping"]], ["1 l Milch"])
        self.assertEqual([(e["name"], e["amount"], e["unit"]) for e in day["expiring"]], [("Butter", "250", "g")])
        # A snack has no time of day; the last of the main meals is in the evening
        self.assertEqual([m["daytime"] for m in day["meals"]], [None, "evening"])

        item = day["shopping"][0]
        ticked = self.call(
            token, "PATCH", f"{self.base}/shopping/{item['id']}", json={"checked": True, "version": item["version"]}
        )
        self.assertEqual((ticked.status_code, ticked.json()["checked"]), (200, True))
        for path in ("/plan", "/shopping", "/pantry"):
            self.assertEqual(self.call(token, "GET", f"{self.base}{path}").status_code, 200, path)

    def test_only_listed_routes_are_reachable_with_a_key(self):
        token = self.make(scopes=("read", "shopping", "calendar"))
        with self.env.SessionLocal() as db:
            # Only a connection gets these (tests/test_connect.py)
            db.get(ApiToken, token["id"]).scopes += ",kitchen,invite"
            db.commit()
        values = {"group_id": self.gid}
        anonymous = self.env.client(None)
        for method, template in sorted(all_routes()):
            path = re.sub(r"\{(\w+)\}", lambda m: str(values.get(m.group(1), 1)), template)
            if TOKEN_ROUTES.get((method, template)) == ANY_SCOPE:
                # It would end the key; tests/test_connect.py does that
                continue
            body = {} if method in ("POST", "PUT", "PATCH") else None
            response = self.call(token, method, path, json=body)
            if (method, template) in TOKEN_ROUTES:
                self.assertNotIn(response.status_code, (401, 403), (method, template, response.text))
            elif anonymous.request(method, path, json=body).status_code == 401:
                # Everything else that needs an account stays closed, whatever it is
                self.assertEqual(response.status_code, 403, (method, template, response.text))
                self.assertEqual(code(response), "token_not_allowed", (method, template))

    def test_never_the_account_the_household_or_the_keys(self):
        token = self.make()
        for method, path in (
            ("GET", "/v1/auth/me"),
            ("DELETE", "/v1/account"),
            ("GET", "/v1/account/tokens"),
            ("POST", "/v1/account/tokens"),
            ("GET", "/v1/account/sessions"),
            ("GET", f"{self.base}"),
            ("GET", f"{self.base}/export.json"),
            ("GET", f"{self.base}/recipes/1"),
            ("DELETE", f"{self.base}/recipes/1"),
            ("GET", "/v1/admin/users"),
        ):
            self.assertEqual(code(self.call(token, method, path, json={})), "token_not_allowed", path)

    def test_a_key_made_by_hand_does_not_plan(self):
        token = self.make()
        for method, path in (
            ("GET", f"{self.base}/recipes"),
            ("POST", f"{self.base}/plan/entries"),
            ("DELETE", f"{self.base}/plan/entries/1"),
            ("DELETE", f"{self.base}/shopping/1"),
        ):
            refused = self.call(token, method, path, json={})
            self.assertEqual((refused.status_code, code(refused)), (403, "token_missing_scope"), path)
        body = {"label": "Start page", "group_id": self.gid, "scopes": ["kitchen"]}
        self.assertEqual(self.alex.post("/v1/account/tokens", json=body).status_code, 422)

    def test_a_scope_is_needed_for_each_kind_of_route(self):
        reader = self.make(scopes=["read"])
        writer = self.make(scopes=["shopping"])
        refused = self.call(reader, "POST", f"{self.base}/shopping", json={"text": "Milch"})
        self.assertEqual((refused.status_code, code(refused)), (403, "token_missing_scope"))
        self.assertEqual(code(self.call(writer, "GET", f"{self.base}/today")), "token_missing_scope")
        self.assertEqual(self.call(writer, "POST", f"{self.base}/shopping", json={"text": "Milch"}).status_code, 201)

    def test_a_key_reaches_only_its_household(self):
        other = self.alex.post("/v1/groups", json={"name": "Zweiter Haushalt"}).json()
        token = self.make()
        refused = self.call(token, "GET", f"/v1/groups/{other['id']}/today")
        self.assertEqual((refused.status_code, code(refused)), (403, "token_other_group"))
        # Sam's household is not Alex's: no key for it
        foreign = self.sam.post("/v1/groups", json={"name": "Sams Haushalt"}).json()
        response = self.alex.post(
            "/v1/account/tokens", json={"label": "x", "group_id": foreign["id"], "scopes": ["read"]}
        )
        self.assertEqual(response.status_code, 404)

    def test_leaving_the_household_ends_the_key(self):
        token = self.make(client=self.sam)
        self.assertEqual(self.call(token, "GET", f"{self.base}/today").status_code, 200)
        self.alex.patch(f"{self.base}/members/{self.sam_id}", json={"active": False})
        self.assertEqual(self.call(token, "GET", f"{self.base}/today").status_code, 404)

    def test_revoked_expired_unknown_and_deleted_keys_are_refused(self):
        revoked = self.make()
        self.assertEqual(self.alex.delete(f"/v1/account/tokens/{revoked['id']}").status_code, 204)
        self.assertEqual(self.alex.delete(f"/v1/account/tokens/{revoked['id']}").status_code, 204)
        expired = self.make(expires_in_days=30)
        with self.env.SessionLocal() as db:
            db.get(ApiToken, expired["id"]).expires_at = utcnow() - timedelta(seconds=1)
            db.commit()
        for token in (revoked, expired, "ak_not-a-key"):
            response = self.call(token, "GET", f"{self.base}/today")
            self.assertEqual((response.status_code, code(response)), (401, "token_invalid"))
            self.assertEqual(response.headers["WWW-Authenticate"], "Bearer")
        sams = self.make(client=self.sam)
        self.sam.request("DELETE", "/v1/account", json={"password": PASSWORD})
        self.assertEqual(self.call(sams, "GET", f"{self.base}/today").status_code, 401)
        failed = [e["event"] for e in self.alex.get("/v1/admin/security-log?failures=true").json()["events"]]
        self.assertIn("auth.token_failed", failed)

    def test_the_session_wins_over_a_key_in_the_browser(self):
        token = self.make(scopes=["read"])
        # Sam is logged in; a key sent along does not turn Sam's browser into Alex's key
        response = self.sam.get("/v1/auth/me", headers={"Authorization": f"Bearer {token['token']}"})
        self.assertEqual(response.json()["username"], "sam")
        # And the browser rules for changes stay: without the CSRF header, a cookie request is refused
        browser = TestClient(app, cookies=self.sam.cookies)
        refused = browser.post(
            f"{self.base}/shopping", json={"text": "Milch"}, headers={"Authorization": f"Bearer {token['token']}"}
        )
        self.assertEqual(refused.status_code, 403)

    def test_too_many_wrong_keys_from_one_address(self):
        for _ in range(token_rate_limiter.ip_limit):
            self.call("ak_wrong", "GET", f"{self.base}/today")
        self.assertEqual(self.call("ak_wrong", "GET", f"{self.base}/today").status_code, 429)

    def test_limits_of_creating(self):
        for fields in ({"scopes": []}, {"scopes": ["admin"]}, {"expires_in_days": 7}, {"label": ""}):
            with self.subTest(fields=fields):
                body = {"label": "x", "group_id": self.gid, "scopes": ["read"], **fields}
                self.assertEqual(self.alex.post("/v1/account/tokens", json=body).status_code, 422)
        self.assertEqual(self.alex.delete("/v1/account/tokens/9999").status_code, 404)
        # Someone else's key cannot be revoked
        sams = self.make(client=self.sam)
        self.assertEqual(self.alex.delete(f"/v1/account/tokens/{sams['id']}").status_code, 404)


if __name__ == "__main__":
    unittest.main()
