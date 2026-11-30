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
        self.assertEqual(me["groups"], [{"id": self.gid, "name": "Test household", "role": "member"}])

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

    def test_name_and_time_zone(self):
        changed = self.alex.patch(self.base, json={"name": " Kitchen ", "timezone": "Europe/Vienna"}).json()
        self.assertEqual((changed["name"], changed["timezone"]), ("Kitchen", "Europe/Vienna"))
        self.assertEqual(changed["effective_timezone"], "Europe/Vienna")
        unknown = self.alex.patch(self.base, json={"timezone": "Mars/Olympus"})
        self.assertEqual((unknown.status_code, unknown.json()["detail"]["code"]), (422, "timezone_invalid"))
        default = self.alex.patch(self.base, json={"timezone": None}).json()
        self.assertEqual((default["timezone"], default["effective_timezone"]), (None, "UTC"))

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
