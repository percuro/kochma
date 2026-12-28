"""Connecting the household's overview: confirmed here, collected there, narrow all the way."""

import unittest
from unittest import mock
from urllib.parse import parse_qs, urlsplit

from fastapi.testclient import TestClient

from app.main import app
from app.models.api_token import ApiToken
from app.models.user import User
from app.services import connect_service
from app.services.connect_service import CODES_PER_ACCOUNT, challenge_of
from app.services.token_service import TOKENS_PER_ACCOUNT, token_rate_limiter
from tests.kitchen_support import SHAKSHUKA
from tests.support import GroupSetupMixin

HOME = "https://home.example.org"
STATE = "s" * 24
VERIFIER = "v" * 48


def code(response) -> str:
    return response.json()["detail"]["code"]


class ConnectTest(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        token_rate_limiter.reset()
        env = mock.patch.dict("os.environ", {"VORZIMMA_URL": HOME + "/"})
        env.start()
        self.addCleanup(env.stop)
        # The overview's server: no cookies, no CSRF header, no Origin
        self.server = TestClient(app)

    def ask(self, client=None, **fields):
        body = {
            "state": STATE,
            "code_challenge": challenge_of(VERIFIER),
            "scopes": ["read", "shopping", "kitchen"],
            "group_id": self.gid,
            **fields,
        }
        return (client or self.alex).post("/v1/connect", json=body)

    def code_of(self, **fields) -> str:
        response = self.ask(**fields)
        self.assertEqual(response.status_code, 200, response.text)
        return parse_qs(urlsplit(response.json()["redirect_to"]).fragment)["code"][0]

    def collect(self, one_time: str, verifier: str = VERIFIER):
        return self.server.post("/v1/connect/token", json={"code": one_time, "code_verifier": verifier})

    def connected(self, **fields) -> dict:
        response = self.collect(self.code_of(**fields))
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def call(self, token: str, method: str, path: str, **kwargs):
        return self.server.request(method, path, headers={"Authorization": f"Bearer {token}"}, **kwargs)

    def test_the_browser_goes_back_to_the_configured_address_only(self):
        response = self.ask(redirect_to="https://evil.example", redirect_uri="https://evil.example")
        address = urlsplit(response.json()["redirect_to"])
        self.assertEqual((address.scheme, address.netloc, address.path), ("https", "home.example.org", "/connected"))
        # In the fragment, which no server and no log sees
        self.assertEqual(address.query, "")
        self.assertEqual(parse_qs(address.fragment)["state"], [STATE])

    def test_the_code_becomes_a_key_that_works_and_is_listed(self):
        key = self.connected()
        self.assertEqual(
            (key["scopes"], key["group_id"], key["group_name"], key["account"]),
            (["read", "shopping", "kitchen"], self.gid, "Test household", "Alex"),
        )
        self.assertEqual(self.call(key["token"], "GET", f"{self.base}/today").status_code, 200)
        self.assertEqual(self.call(key["token"], "GET", f"{self.base}/plan").status_code, 200)
        listed = self.alex.get("/v1/account/tokens").json()
        self.assertEqual([(item["label"], item["expires_at"]) for item in listed], [("home.example.org", None)])
        with self.env.SessionLocal() as db:
            self.assertEqual(db.query(ApiToken).one().scopes, "read,shopping,kitchen")

    def test_it_plans_meals_and_tidies_the_list(self):
        key = self.connected()["token"]
        recipe = self.alex.post(f"{self.base}/recipes", json=SHAKSHUKA).json()
        self.assertEqual(self.call(key, "GET", f"{self.base}/recipes").json()[0]["id"], recipe["id"])
        slot = self.call(key, "GET", f"{self.base}/plan").json()["slots"][-1]
        body = {"day": "2026-11-24", "slot_id": slot["id"], "kind": "recipe", "recipe_id": recipe["id"]}
        planned = self.call(key, "POST", f"{self.base}/plan/entries", json=body)
        self.assertEqual(planned.status_code, 201, planned.text)
        entry = f"{self.base}/plan/entries/{planned.json()['id']}"
        moved = self.call(key, "PATCH", entry, json={"day": "2026-11-25", "version": planned.json()["version"]})
        self.assertEqual((moved.status_code, moved.json()["day"]), (200, "2026-11-25"), moved.text)
        self.assertEqual(self.call(key, "DELETE", entry).status_code, 204)
        item = self.call(key, "POST", f"{self.base}/shopping", json={"text": "1 l Milch"}).json()
        self.assertEqual(self.call(key, "DELETE", f"{self.base}/shopping/{item['id']}").status_code, 204)
        # The recipes themselves, the pantry and the household stay closed
        for method, path in (
            ("GET", f"{self.base}/recipes/{recipe['id']}"),
            ("DELETE", f"{self.base}/recipes/{recipe['id']}"),
            ("POST", f"{self.base}/pantry/purchase"),
            ("GET", self.base),
        ):
            refused = self.call(key, method, path, json={})
            self.assertEqual((refused.status_code, code(refused)), (403, "token_not_allowed"), path)

    def test_a_code_works_once_and_only_with_its_secret(self):
        first = self.code_of()
        self.assertEqual(self.collect(first).status_code, 201)
        again = self.collect(first)
        self.assertEqual((again.status_code, code(again)), (400, "connect_code_invalid"))
        second = self.code_of()
        self.assertEqual(self.collect(second, "w" * 48).status_code, 400)
        # The wrong secret used it up
        self.assertEqual(self.collect(second).status_code, 400)

    def test_a_code_ends_after_two_minutes(self):
        one_time = self.code_of()
        with mock.patch.object(connect_service, "monotonic", return_value=connect_service.monotonic() + 121):
            self.assertEqual(self.collect(one_time).status_code, 400)

    def test_guessing_is_slowed_down(self):
        for _ in range(20):
            self.assertEqual(self.collect("x" * 43).status_code, 400)
        self.assertEqual(self.collect("x" * 43).status_code, 429)

    def test_only_so_many_codes_wait_for_a_person(self):
        codes = [self.code_of() for _ in range(CODES_PER_ACCOUNT + 1)]
        self.assertEqual(self.collect(codes[0]).status_code, 400)
        self.assertEqual(self.collect(codes[1]).status_code, 201)

    def test_confirming_needs_the_person_at_this_site(self):
        self.assertEqual(self.ask(self.env.client(None)).status_code, 401)
        foreign = self.alex.post("/v1/connect", json={}, headers={"Origin": "https://evil.example"})
        self.assertEqual((foreign.status_code, code(foreign)), (403, "csrf_rejected"))
        # A key cannot make itself another one
        token = self.connected()["token"]
        refused = self.call(token, "POST", "/v1/connect", json={})
        self.assertEqual((refused.status_code, code(refused)), (403, "token_not_allowed"))

    def test_only_for_an_own_household(self):
        foreign = self.sam.post("/v1/groups", json={"name": "Sam's"}).json()
        response = self.ask(group_id=foreign["id"])
        self.assertEqual((response.status_code, code(response)), (404, "group_not_found"))

    def test_what_is_unknown_here_is_left_out_and_nothing_else_can_be_asked_for(self):
        self.assertEqual(self.connected(scopes=["read", "fly"])["scopes"], ["read"])
        response = self.ask(scopes=["fly", "calendar", "any"])
        self.assertEqual((response.status_code, code(response)), (422, "connect_nothing_known"))

    def test_too_many_keys_are_said_before_the_way_back(self):
        for number in range(TOKENS_PER_ACCOUNT):
            body = {"label": f"Key {number}", "group_id": self.gid, "scopes": ["read"]}
            self.assertEqual(self.alex.post("/v1/account/tokens", json=body).status_code, 201)
        response = self.ask()
        self.assertEqual((response.status_code, code(response)), (409, "token_limit_reached"))

    def test_an_account_that_was_deactivated_meanwhile_gets_no_key(self):
        one_time = self.code_of()
        with self.env.SessionLocal() as db:
            db.query(User).filter(User.username == "alex").update({"is_active": False})
            db.commit()
        self.assertEqual(self.collect(one_time).status_code, 400)

    def test_the_overview_can_end_the_connection(self):
        token = self.connected()["token"]
        self.assertEqual(self.call(token, "DELETE", "/v1/connect/token").status_code, 204)
        self.assertEqual(self.call(token, "GET", f"{self.base}/today").status_code, 401)
        self.assertIsNotNone(self.alex.get("/v1/account/tokens").json()[0]["revoked_at"])
        # Not a way to end anything with a session
        self.assertEqual(self.alex.delete("/v1/connect/token").status_code, 404)

    def test_the_person_can_end_it_here(self):
        token = self.connected()["token"]
        key_id = self.alex.get("/v1/account/tokens").json()[0]["id"]
        self.assertEqual(self.alex.delete(f"/v1/account/tokens/{key_id}").status_code, 204)
        self.assertEqual(self.call(token, "GET", f"{self.base}/today").status_code, 401)

    def test_a_withdrawn_key_keeps_nobody_out(self):
        # The overview goes on asking with it, from the one address the keys of all others come from too
        withdrawn, other = self.connected()["token"], self.connected()["token"]
        self.assertEqual(self.call(withdrawn, "DELETE", "/v1/connect/token").status_code, 204)
        for _ in range(token_rate_limiter.ip_limit + 5):
            self.assertEqual(self.call(withdrawn, "GET", f"{self.base}/today").status_code, 401)
        self.assertEqual(self.call("ak_wrong", "GET", f"{self.base}/today").status_code, 429)
        self.assertEqual(self.call(other, "GET", f"{self.base}/today").status_code, 200)
        self.connected()

    def test_nothing_without_a_configured_overview(self):
        with mock.patch.dict("os.environ", {"VORZIMMA_URL": ""}):
            response = self.ask()
            self.assertEqual((response.status_code, code(response)), (404, "connect_off"))
            self.assertEqual(self.collect("x" * 43).status_code, 404)

    def test_a_scope_of_a_newer_version_does_not_break_the_list(self):
        self.connected()
        with self.env.SessionLocal() as db:
            db.query(ApiToken).update({"scopes": "read,later"})
            db.commit()
        self.assertEqual(self.alex.get("/v1/account/tokens").json()[0]["scopes"], ["read"])


if __name__ == "__main__":
    unittest.main()
