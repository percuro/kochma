"""Households: creating, inviting, roles, settings, and the errors the interface translates."""

import unittest

from fastapi.testclient import TestClient

from app import __version__
from app.main import app
from tests.support import PASSWORD, TEST_ORIGIN, ApiTestEnvironment, GroupSetupMixin, accept, token_of


class HouseholdTests(GroupSetupMixin, unittest.TestCase):
    def test_me_lists_households(self):
        me = self.sam.get("/v1/auth/me").json()
        self.assertEqual(me["display_name"], "Sam")
        brief = {"id": self.gid, "name": "Test household", "role": "member", "uses_pantry": True}
        self.assertEqual(me["groups"], [brief])
        # Which pages the app offers: it asks before it opens the household
        self.alex.patch(self.base, json={"uses_pantry": False})
        self.assertEqual(self.sam.get("/v1/auth/me").json()["groups"], [{**brief, "uses_pantry": False}])

    def test_invite_is_single_use(self):
        invite = self.alex.post(f"{self.base}/invites").json()
        info = self.env.client(None).post("/v1/invites/inspect", json={"token": token_of(invite["url"])}).json()
        self.assertEqual((info["kind"], info["group_name"]), ("group", "Test household"))
        first = accept(self.env.client(None), invite["url"], username="kim", display_name="Kim", password=PASSWORD)
        self.assertEqual(first.json(), {"kind": "group", "group_id": self.gid})
        second = accept(self.env.client(None), invite["url"], username="eve", display_name="Eve", password=PASSWORD)
        self.assertEqual(second.status_code, 404)
        self.assertEqual(second.json()["detail"]["code"], "invite_invalid")

    def test_members_cannot_invite_or_change_the_household(self):
        self.assertEqual(self.sam.post(f"{self.base}/invites").status_code, 403)
        self.assertEqual(self.sam.patch(self.base, json={"name": "Mine"}).status_code, 403)
        self.assertEqual(
            self.sam.patch(f"{self.base}/members/{self.alex_id}", json={"role": "member"}).status_code, 403
        )

    def test_foreign_household_is_invisible(self):
        self.env.create_user("eve")
        eve = self.env.client("eve")
        self.assertEqual(eve.get(self.base).status_code, 404)
        self.assertEqual(eve.get(f"{self.base}/audit").status_code, 404)

    def test_who_was_removed_comes_back_as_an_ordinary_member(self):
        self.alex.patch(f"{self.base}/members/{self.sam_id}", json={"role": "admin"})
        self.alex.patch(f"{self.base}/members/{self.sam_id}", json={"active": False})
        url = self.alex.post(f"{self.base}/invites").json()["url"]
        self.assertEqual(accept(self.sam, url).status_code, 200)
        self.assertEqual([g["role"] for g in self.sam.get("/v1/auth/me").json()["groups"]], ["member"])

    def test_last_admin_cannot_be_demoted(self):
        response = self.alex.patch(f"{self.base}/members/{self.alex_id}", json={"role": "member"})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["detail"]["code"], "last_admin")

    def test_member_who_left_no_longer_sees_the_household(self):
        left = self.alex.patch(f"{self.base}/members/{self.sam_id}", json={"active": False})
        self.assertEqual(left.status_code, 200, left.text)
        self.assertEqual(self.sam.get(self.base).status_code, 404)
        self.assertEqual(self.sam.get("/v1/auth/me").json()["groups"], [])
        self.alex.patch(f"{self.base}/members/{self.sam_id}", json={"active": True})
        self.assertEqual(self.sam.get(self.base).status_code, 200)

    def test_the_language_renames_only_what_still_has_the_apps_name(self):
        # The household starts in German; one aisle and one meal get names of its own
        aisles = self.alex.get(f"{self.base}/aisles").json()
        self.alex.patch(f"{self.base}/aisles/{aisles[0]['id']}", json={"name": "Markt"})
        slots = self.alex.get(f"{self.base}/meal-slots").json()
        self.alex.patch(f"{self.base}/meal-slots/{slots[2]['id']}", json={"name": "Jause im Büro"})
        changed = self.alex.patch(self.base, json={"language": "en"})
        self.assertEqual((changed.status_code, changed.json()["language"]), (200, "en"))
        self.assertEqual(
            [s["name"] for s in self.alex.get(f"{self.base}/meal-slots").json()],
            ["Breakfast", "Morning snack", "Jause im Büro", "Afternoon snack", "Dinner"],
        )
        self.assertEqual(
            [a["name"] for a in self.alex.get(f"{self.base}/aisles").json()][:2], ["Markt", "Bread and bakery"]
        )
        self.assertEqual(
            [p["name"] for p in self.alex.get(f"{self.base}/locations").json()], ["Fridge", "Freezer", "Cupboard"]
        )
        units = {u["name"]: u["plural"] for u in self.alex.get(f"{self.base}/units").json()}
        self.assertEqual((units.get("piece"), "g" in units, "Stück" in units), ("pieces", True, False))
        # A line still finds the unit by its German spelling
        self.alex.post(f"{self.base}/shopping", json={"text": "3 Stück Äpfel"})
        line = self.alex.get(f"{self.base}/shopping").json()["items"][0]
        self.assertEqual(line["unit"]["name"], "piece")
        # And back
        self.alex.patch(self.base, json={"language": "de"})
        self.assertEqual(
            [s["name"] for s in self.alex.get(f"{self.base}/meal-slots").json()][:2], ["Frühstück", "Vormittagssnack"]
        )
        self.assertEqual(self.alex.patch(self.base, json={"language": "fr"}).status_code, 422)
        self.assertEqual(self.sam.patch(self.base, json={"language": "en"}).status_code, 403)

    def test_name_and_time_zone(self):
        changed = self.alex.patch(self.base, json={"name": " Kitchen ", "timezone": "Europe/Vienna"}).json()
        self.assertEqual((changed["name"], changed["timezone"]), ("Kitchen", "Europe/Vienna"))
        self.assertEqual(changed["effective_timezone"], "Europe/Vienna")
        unknown = self.alex.patch(self.base, json={"timezone": "Mars/Olympus"})
        self.assertEqual((unknown.status_code, unknown.json()["detail"]["code"]), (422, "timezone_invalid"))
        default = self.alex.patch(self.base, json={"timezone": None}).json()
        self.assertEqual((default["timezone"], default["effective_timezone"]), (None, "UTC"))

    def test_a_new_household_starts_small_and_switches_on_what_it_uses(self):
        parts = ("uses_pantry", "uses_costs", "uses_nutrition")
        new = self.sam.post("/v1/groups", json={"name": "New"}).json()
        self.assertEqual([new[part] for part in parts], [False, False, False])
        base = f"/v1/groups/{new['id']}"
        changed = self.sam.patch(base, json={"uses_costs": True}).json()
        self.assertEqual([changed[part] for part in parts], [False, True, False])
        # Only what changed is written down, and only who administers the household changes it
        self.sam.patch(base, json={"uses_costs": True})
        changes = [entry["diff"] for entry in self.sam.get(f"{base}/audit").json()]
        self.assertEqual(changes, [{"uses_costs": True}])
        self.assertEqual(self.sam.patch(self.base, json={"uses_pantry": False}).status_code, 403)

    def test_changes_are_in_the_audit_log(self):
        self.alex.patch(self.base, json={"name": "Kitchen"})
        self.alex.patch(f"{self.base}/members/{self.sam_id}", json={"role": "admin"})
        entries = self.sam.get(f"{self.base}/audit").json()
        self.assertEqual(
            {(entry["entity"], entry["action"]) for entry in entries},
            {("invite", "create"), ("group", "update"), ("member", "update")},
        )

    def test_csrf_header_required(self):
        bare = TestClient(app, headers={"Origin": TEST_ORIGIN})
        bare.cookies = self.alex.cookies
        self.assertEqual(bare.post(f"{self.base}/invites").status_code, 403)


class ErrorCodeTests(GroupSetupMixin, unittest.TestCase):
    """Errors carry a stable code and parameters that the interface translates."""

    def detail(self, response, status_code):
        self.assertEqual(response.status_code, status_code, response.text)
        return response.json()["detail"]

    def test_permission_and_login_errors(self):
        self.assertEqual(self.detail(self.sam.post(f"{self.base}/invites"), 403)["code"], "admin_only")
        self.assertEqual(self.detail(self.sam.get("/v1/groups/999"), 404)["code"], "group_not_found")
        anonymous = self.env.client(None)
        self.assertEqual(self.detail(anonymous.get("/v1/auth/me"), 401)["code"], "not_authenticated")
        response = anonymous.post("/v1/auth/login", json={"username": "alex", "password": "wrong-password"})
        self.assertEqual(self.detail(response, 401)["code"], "invalid_credentials")

    def test_register_password_too_short(self):
        invite = self.alex.post(f"{self.base}/invites").json()
        self.assertTrue(invite["url"].startswith(f"{TEST_ORIGIN}/invite#"))
        response = accept(self.env.client(None), invite["url"], username="kim", display_name="Kim", password="short")
        detail = self.detail(response, 422)
        self.assertEqual(detail["code"], "password_too_short")
        self.assertEqual(detail["params"], {"min_length": 12})


class HealthTests(unittest.TestCase):
    def test_health(self):
        env = ApiTestEnvironment()
        try:
            self.assertEqual(env.client(None).get("/health").json(), {"status": "ok", "version": __version__})
        finally:
            env.close()

    def test_api_docs_hidden_by_default(self):
        env = ApiTestEnvironment()
        try:
            client = env.client(None)
            self.assertEqual(client.get("/docs").status_code, 404)
            self.assertEqual(client.get("/openapi.json").status_code, 404)
        finally:
            env.close()


if __name__ == "__main__":
    unittest.main()
