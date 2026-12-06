"""No account can read or change another household's data.

Every API route with an ID in its path must appear in ROUTES below. The test reads the
routes from the app's OpenAPI schema and fails when one is missing, so a new route cannot
slip through untested. Foreign IDs give 404 (not 403), so IDs cannot be probed.

Deleting a household must leave nothing behind: every table with a ``group_id`` column needs
a row in the household of setUp, and none after the deletion.
"""

import os
import unittest

from sqlalchemy import func, select

from app.db.database import Base
from app.main import app
from app.models.ai_usage import AiUsage
from app.models.idempotency import IdempotencyKey
from tests.kitchen_support import SHAKSHUKA, photo
from tests.support import PASSWORD, ApiTestEnvironment, accept

# (method, path) -> (expected status for an outsider, request body)
ROUTES = {
    ("GET", "/v1/groups/{group_id}"): (404, None),
    ("PATCH", "/v1/groups/{group_id}"): (404, {"name": "taken over"}),
    ("DELETE", "/v1/groups/{group_id}"): (404, {"name": "Bert's household"}),
    ("PATCH", "/v1/groups/{group_id}/members/{user_id}"): (404, {"role": "admin"}),
    ("POST", "/v1/groups/{group_id}/invites"): (404, None),
    ("GET", "/v1/groups/{group_id}/audit"): (404, None),
    ("PATCH", "/v1/groups/{group_id}/aisles/{aisle_id}"): (404, {"name": "taken over"}),
    ("DELETE", "/v1/groups/{group_id}/aisles/{aisle_id}"): (404, None),
    ("PATCH", "/v1/groups/{group_id}/units/{unit_id}"): (404, {"name": "taken over"}),
    ("DELETE", "/v1/groups/{group_id}/units/{unit_id}"): (404, None),
    ("POST", "/v1/groups/{group_id}/units/{unit_id}/merge"): (404, {"into": 1}),
    ("PATCH", "/v1/groups/{group_id}/products/{product_id}"): (404, {"name": "taken over"}),
    ("POST", "/v1/groups/{group_id}/products/{product_id}/merge"): (404, {"into": 1}),
    ("DELETE", "/v1/groups/{group_id}/products/{product_id}"): (404, None),
    ("GET", "/v1/groups/{group_id}/recipes/{recipe_id}"): (404, None),
    ("PUT", "/v1/groups/{group_id}/recipes/{recipe_id}"): (404, {"title": "taken over"}),
    ("DELETE", "/v1/groups/{group_id}/recipes/{recipe_id}"): (404, None),
    ("POST", "/v1/groups/{group_id}/recipes/{recipe_id}/cooked"): (404, None),
    ("PUT", "/v1/groups/{group_id}/recipes/{recipe_id}/rating"): (404, {"stars": 1}),
    ("DELETE", "/v1/groups/{group_id}/recipes/{recipe_id}/rating"): (404, None),
    ("POST", "/v1/groups/{group_id}/recipes/{recipe_id}/shopping"): (404, {"servings": 2}),
    ("POST", "/v1/groups/{group_id}/recipes/{recipe_id}/photos"): (404, None),
    ("POST", "/v1/groups/{group_id}/recipes/{recipe_id}/photos/from-url"): (404, {"url": "https://example.org/a.jpg"}),
    ("DELETE", "/v1/groups/{group_id}/recipes/{recipe_id}/photos/{photo_id}"): (404, None),
    ("GET", "/v1/groups/{group_id}/photos/{file}"): (404, None),
    ("GET", "/v1/groups/{group_id}/recipes/{recipe_id}/consumption"): (404, None),
    ("GET", "/v1/groups/{group_id}/pantry/products/{product_id}"): (404, None),
    ("PATCH", "/v1/groups/{group_id}/pantry/entries/{entry_id}"): (404, {"opened": True}),
    ("POST", "/v1/groups/{group_id}/pantry/log/{batch}/undo"): (404, None),
    ("PUT", "/v1/groups/{group_id}/products/{product_id}/units"): (404, {"units": []}),
    ("PUT", "/v1/groups/{group_id}/products/{product_id}/food-groups"): (404, {"food_groups": ["fish"]}),
    ("PUT", "/v1/groups/{group_id}/products/{product_id}/nutrition"): (404, {"choice": "nothing"}),
    ("GET", "/v1/groups/{group_id}/recipes/{recipe_id}/nutrition"): (404, None),
    ("GET", "/v1/groups/{group_id}/recipes/{recipe_id}/cost"): (404, None),
    ("PUT", "/v1/groups/{group_id}/products/{product_id}/price"): (404, {"price_cents": 100}),
    ("PUT", "/v1/groups/{group_id}/products/{product_id}/picture"): (404, {"emoji": "🥑"}),
    ("PUT", "/v1/groups/{group_id}/products/{product_id}/photo"): (404, None),
    ("DELETE", "/v1/groups/{group_id}/products/{product_id}/photo"): (404, None),
    ("PATCH", "/v1/groups/{group_id}/eaters/{eater_id}"): (404, {"name": "taken over"}),
    ("DELETE", "/v1/groups/{group_id}/eaters/{eater_id}"): (404, None),
    ("PUT", "/v1/groups/{group_id}/eaters/{eater_id}/dislikes"): (404, {"items": [{"food_group": "fish"}]}),
    ("PATCH", "/v1/groups/{group_id}/locations/{location_id}"): (404, {"name": "taken over"}),
    ("DELETE", "/v1/groups/{group_id}/locations/{location_id}"): (404, None),
    ("PATCH", "/v1/groups/{group_id}/shopping/{item_id}"): (404, {"checked": True}),
    ("DELETE", "/v1/groups/{group_id}/shopping/{item_id}"): (404, None),
    ("PATCH", "/v1/groups/{group_id}/stores/{store_id}"): (404, {"name": "taken over"}),
    ("PUT", "/v1/groups/{group_id}/stores/{store_id}/aisles"): (404, {"aisles": []}),
    ("DELETE", "/v1/groups/{group_id}/stores/{store_id}"): (404, None),
    ("PATCH", "/v1/groups/{group_id}/staples/{staple_id}"): (404, {"paused": True}),
    ("DELETE", "/v1/groups/{group_id}/staples/{staple_id}"): (404, None),
    ("DELETE", "/v1/groups/{group_id}/recipes/{recipe_id}/cook-notes/{cook_log_id}"): (404, None),
    ("POST", "/v1/groups/{group_id}/recipes/{recipe_id}/share"): (404, None),
    ("DELETE", "/v1/groups/{group_id}/recipes/{recipe_id}/share"): (404, None),
    ("PATCH", "/v1/groups/{group_id}/plan/entries/{plan_entry_id}"): (404, {"servings": 9}),
    ("DELETE", "/v1/groups/{group_id}/plan/entries/{plan_entry_id}"): (404, None),
    ("POST", "/v1/groups/{group_id}/plan/entries/{plan_entry_id}/done"): (404, None),
    ("PUT", "/v1/groups/{group_id}/plan/entries/{plan_entry_id}/prep"): (404, {"meals": [], "freeze": 1}),
    ("PATCH", "/v1/groups/{group_id}/meal-slots/{slot_id}"): (404, {"name": "taken over"}),
    ("GET", "/v1/groups/{group_id}/barcodes/{code}"): (404, None),
    ("PUT", "/v1/groups/{group_id}/barcodes/{code}"): (404, {"name": "taken over"}),
    ("PUT", "/v1/groups/{group_id}/web/sources/{key}/hidden"): (404, None),
    ("DELETE", "/v1/groups/{group_id}/web/sources/{key}/hidden"): (404, None),
    ("DELETE", "/v1/groups/{group_id}/barcodes/{code}"): (404, None),
    ("DELETE", "/v1/groups/{group_id}/meal-slots/{slot_id}"): (404, None),
    ("DELETE", "/v1/account/sessions/{session_id}"): (404, None),
    ("DELETE", "/v1/account/tokens/{token_id}"): (404, None),
    # Admin routes act on other accounts by design: a normal account gets 403
    ("PATCH", "/v1/admin/users/{user_id}"): (403, {"is_active": False}),
    ("DELETE", "/v1/admin/users/{user_id}"): (403, None),
    ("POST", "/v1/admin/users/{user_id}/password-reset"): (403, None),
    ("DELETE", "/v1/admin/users/{user_id}/oidc"): (403, None),
    ("DELETE", "/v1/admin/invitations/{invitation_id}"): (403, None),
}

# A barcode is a number printed on a pack, not the ID of something: any household may look up
# or teach the same code, and gets its own answer (tests/test_barcodes.py)
NOT_OBJECTS = {
    ("GET", "/v1/groups/{group_id}/barcodes/{code}"),
    ("PUT", "/v1/groups/{group_id}/barcodes/{code}"),
    # The sites are the same for every household
    ("PUT", "/v1/groups/{group_id}/web/sources/{key}/hidden"),
    ("DELETE", "/v1/groups/{group_id}/web/sources/{key}/hidden"),
}

# A shared recipe opens for anyone who has its link, by design: the token is the permission, and it
# reaches this one recipe and its photos (tests/test_share.py)
PUBLIC_BY_LINK = {
    ("GET", "/v1/shared/{token}"),
    ("GET", "/v1/shared/{token}/photos/{file}"),
}

# Routes inside a household that take the ID of an object of that household
OBJECT_ROUTES = {
    route
    for route in ROUTES
    if route[1].startswith("/v1/groups/{group_id}/") and route[1].count("{") > 1 and route not in NOT_OBJECTS
}

# Routes of a household without an object's ID: an outsider gets 404 for these as well
GROUP_ROUTES = [
    ("GET", "/today", None),
    ("GET", "/plan.ics", None),
    ("GET", "/units", None),
    ("POST", "/units", {"name": "x", "kind": "count"}),
    ("GET", "/aisles", None),
    ("POST", "/aisles", {"name": "x"}),
    ("PUT", "/aisles/order", {"ids": []}),
    ("GET", "/products", None),
    ("GET", "/recipes", None),
    ("POST", "/recipes", {"title": "x"}),
    ("POST", "/recipes/parse", {"lines": ["1 x"]}),
    ("POST", "/recipes/import-url", {"url": "https://example.org/"}),
    ("POST", "/recipes/import-page", {"url": "https://example.org/", "html": "<p>x</p>"}),
    ("POST", "/recipes/import-ai", {"text": "x"}),
    ("POST", "/recipes/social-text", {"url": "https://www.tiktok.com/@a/video/1"}),
    ("GET", "/photos.zip", None),
    ("GET", "/shopping", None),
    ("POST", "/shopping", {"text": "x"}),
    ("POST", "/shopping/clear-checked", None),
    ("GET", "/stores", None),
    ("POST", "/stores", {"name": "x"}),
    ("GET", "/staples", None),
    ("POST", "/staples", {"text": "x", "every_days": 7}),
    ("GET", "/export.json", None),
    ("GET", "/pantry", None),
    ("POST", "/pantry/purchase", {"text": "x"}),
    ("POST", "/pantry/consume", {"product_id": 1}),
    ("POST", "/pantry/count", {"product_id": 1, "version": 0}),
    ("GET", "/pantry/put-away", None),
    ("GET", "/shopping/cost", None),
    ("POST", "/pantry/put-away", {"lines": []}),
    ("GET", "/pantry/log", None),
    ("GET", "/locations", None),
    ("POST", "/locations", {"name": "x"}),
    ("PUT", "/locations/order", {"ids": []}),
    ("GET", "/plan", None),
    ("POST", "/plan/entries", {"day": "2026-11-24", "kind": "note", "note": "x"}),
    ("GET", "/plan/suggestions", None),
    ("POST", "/plan/proposal", {"start": "2026-11-23", "end": "2026-11-29", "slot_ids": [1]}),
    ("POST", "/plan/proposal/repeat", {"source": "2026-11-16", "start": "2026-11-23", "end": "2026-11-29"}),
    ("POST", "/plan/proposal/wish", {"text": "leicht"}),
    ("POST", "/plan/shopping/preview", {"start": "2026-11-23", "end": "2026-11-29"}),
    ("POST", "/plan/shopping", {"lines": []}),
    ("GET", "/meal-slots", None),
    ("POST", "/meal-slots", {"name": "x"}),
    ("PUT", "/meal-slots/order", {"ids": []}),
    ("GET", "/barcodes", None),
    ("GET", "/food-groups", None),
    ("GET", "/nutrition/foods?q=mehl", None),
    ("GET", "/eaters", None),
    ("POST", "/eaters", {"name": "x"}),
    ("GET", "/web/links", None),
    ("GET", "/web/sources", None),
]


def routes_with_ids() -> set[tuple[str, str]]:
    # The OpenAPI schema lists every API route with its full path, however routers are nested
    paths = app.openapi()["paths"]
    return {(method.upper(), path) for path, operations in paths.items() if "{" in path for method in operations}


def group_tables():
    return [table for table in Base.metadata.sorted_tables if "group_id" in table.c]


class IsolationTest(unittest.TestCase):
    def setUp(self):
        self.env = ApiTestEnvironment()
        self.env.create_user("anna", role="admin")
        self.env.create_user("bert")
        self.anna = self.env.client("anna")
        self.bert = self.env.client("bert")
        # Bert's household with a second member and one of everything
        group = self.bert.post("/v1/groups", json={"name": "Bert's household"}).json()
        gid, bert_id = group["id"], group["members"][0]["user_id"]
        self.base = f"/v1/groups/{gid}"
        invite = self.bert.post(f"{self.base}/invites").json()
        accept(self.env.client(None), invite["url"], username="carl", password=PASSWORD)
        carl_id = next(m["user_id"] for m in self.bert.get(self.base).json()["members"] if m["user_id"] != bert_id)
        with self.env.SessionLocal() as db:
            db.add(IdempotencyKey(group_id=gid, user_id=bert_id, key="draft-0001", kind="item", entity_id=1))
            db.add(AiUsage(group_id=gid, user_id=bert_id, model="claude-opus-5-5", images=1, recipes=1))
            db.commit()
        recipe = self.bert.post(f"{self.base}/recipes", json=SHAKSHUKA).json()
        added = self.bert.post(f"{self.base}/recipes/{recipe['id']}/photos", content=photo(40, 30)).json()
        self.bert.post(f"{self.base}/recipes/{recipe['id']}/cooked")
        self.bert.put(f"{self.base}/recipes/{recipe['id']}/rating", json={"stars": 4})
        item = self.bert.post(f"{self.base}/shopping", json={"text": "2 l Milch"}).json()
        # The pantry: an entry, a journal, a unit of the product's own
        flour = self.bert.post(f"{self.base}/pantry/purchase", json={"text": "1 kg Mehl"}).json()
        self.bert.post(f"{self.base}/pantry/consume", json={"product_id": flour["product_id"], "amount": "200"})
        pack = next(unit for unit in self.bert.get(f"{self.base}/units").json() if unit["name"] in ("Packung", "pack"))
        self.bert.put(
            f"{self.base}/products/{flour['product_id']}/units",
            json={"units": [{"unit_id": pack["id"], "amount": "1000"}]},
        )
        stock = self.bert.get(f"{self.base}/pantry/products/{flour['product_id']}").json()
        # A shop with its own way through the aisles, and milk every week
        store = self.bert.post(f"{self.base}/stores", json={"name": "Markt"}).json()
        self.bert.put(f"{self.base}/stores/{store['id']}/aisles", json={"aisles": store["aisles"]})
        staple = self.bert.post(f"{self.base}/staples", json={"item_id": item["id"], "every_days": 7}).json()
        # A note from cooking the recipe
        cooked = self.bert.post(f"{self.base}/recipes/{recipe['id']}/cooked", json={"note": "Weniger Salz"}).json()
        # A link that shows the recipe to people without an account
        self.bert.post(f"{self.base}/recipes/{recipe['id']}/share")
        # The meal plan: an entry in one of the meals
        slot = self.bert.get(f"{self.base}/meal-slots").json()[0]
        planned = self.bert.post(
            f"{self.base}/plan/entries",
            json={"day": "2026-11-25", "slot_id": slot["id"], "kind": "recipe", "recipe_id": recipe["id"]},
        ).json()
        # A barcode: butter, 250 g a pack
        self.bert.put(f"{self.base}/barcodes/4000000000105", json={"name": "Butter", "pack": "250 g"})
        # A child who eats no mushrooms and must not eat flour; flour is said to be gluten
        child = self.bert.post(f"{self.base}/eaters", json={"name": "Emma"}).json()
        self.bert.put(
            f"{self.base}/eaters/{child['id']}/dislikes",
            json={"items": [{"food_group": "mushrooms"}, {"product_id": flour["product_id"], "level": "allergy"}]},
        )
        self.bert.put(f"{self.base}/products/{flour['product_id']}/food-groups", json={"food_groups": ["gluten"]})
        # A site of WEB_SOURCES the household does not want to see
        os.environ["WEB_SOURCES"] = "chefkoch"
        self.bert.put(f"{self.base}/web/sources/chefkoch/hidden")
        self.bert_ids = {
            "group_id": gid,
            "user_id": carl_id,
            "aisle_id": self.bert.get(f"{self.base}/aisles").json()[0]["id"],
            "unit_id": pack["id"],
            "product_id": item["product"]["id"],
            "recipe_id": recipe["id"],
            "cook_log_id": cooked["cook_notes"][0]["id"],
            "store_id": store["id"],
            "staple_id": staple["id"],
            "photo_id": added["id"],
            "file": added["file"],
            "item_id": item["id"],
            "entry_id": stock["entries"][0]["id"],
            "batch": flour["batch"],
            "location_id": self.bert.get(f"{self.base}/locations").json()[0]["id"],
            "plan_entry_id": planned["id"],
            "slot_id": slot["id"],
            "eater_id": child["id"],
            "code": "4000000000105",
            "key": "chefkoch",
            "session_id": self.bert.get("/v1/account/sessions").json()[0]["id"],
            "token_id": self.bert.post(
                "/v1/account/tokens", json={"label": "HA", "group_id": gid, "scopes": ["read"]}
            ).json()["id"],
            "invitation_id": self.anna.post("/v1/admin/invitations", json={}).json()["id"],
        }
        self.before = self.snapshot()
        # Anna's own household, to try Bert's object IDs inside a household she belongs to
        self.anna_gid = self.anna.post("/v1/groups", json={"name": "Anna's household"}).json()["id"]

    def tearDown(self):
        self.env.close()

    def snapshot(self) -> dict:
        paths = (
            "",
            "/audit",
            "/units",
            "/aisles",
            "/products",
            "/recipes",
            "/shopping",
            "/stores",
            "/staples",
            "/export.json",
            "/pantry",
            "/plan",
            "/barcodes",
            "/eaters",
        )
        state = {path: self.bert.get(f"{self.base}{path}").json() for path in paths}
        state["/export.json"].pop("exported_at")
        return state

    def rows(self, table) -> int:
        with self.env.SessionLocal() as db:
            query = select(func.count()).select_from(table).where(table.c.group_id == self.bert_ids["group_id"])
            return db.scalar(query)

    def test_every_route_with_an_id_is_covered(self):
        without_object = {(method, f"/v1/groups/{{group_id}}{path.split('?')[0]}") for method, path, _ in GROUP_ROUTES}
        missing = routes_with_ids() - set(ROUTES) - without_object - PUBLIC_BY_LINK
        self.assertEqual(missing, set(), "add the new route to ROUTES or GROUP_ROUTES")
        self.assertEqual(set(OBJECT_ROUTES) - set(ROUTES), set())

    def test_outsider_gets_404_for_a_foreign_household(self):
        self.env.create_user("dora")
        outsider = self.env.client("dora")
        for (method, path), (expected, body) in ROUTES.items():
            with self.subTest(method=method, path=path):
                url = path.format(**self.bert_ids)
                response = outsider.request(method, url, json=body)
                self.assertEqual(response.status_code, expected, response.text)

    def test_outsider_gets_404_for_everything_else_of_a_household(self):
        self.env.create_user("dora")
        outsider = self.env.client("dora")
        for method, path, body in GROUP_ROUTES:
            with self.subTest(method=method, path=path):
                response = outsider.request(method, f"{self.base}{path}", json=body)
                self.assertEqual(response.status_code, 404, response.text)

    def test_foreign_object_ids_inside_own_household_give_404(self):
        for method, path in sorted(OBJECT_ROUTES):
            _status, body = ROUTES[(method, path)]
            with self.subTest(method=method, path=path):
                url = path.format(**{**self.bert_ids, "group_id": self.anna_gid})
                response = self.anna.request(method, url, json=body)
                self.assertEqual(response.status_code, 404, response.text)

    def test_nothing_changed(self):
        self.env.create_user("dora")
        outsider = self.env.client("dora")
        for (method, path), (_expected, body) in ROUTES.items():
            if not path.startswith("/v1/admin"):
                outsider.request(method, path.format(**self.bert_ids), json=body)
                # ... and with Bert's IDs inside the household Anna belongs to
                if (method, path) in OBJECT_ROUTES:
                    self.anna.request(method, path.format(**{**self.bert_ids, "group_id": self.anna_gid}), json=body)
        for method, path, body in GROUP_ROUTES:
            outsider.request(method, f"{self.base}{path}", json=body)
        self.assertEqual(self.snapshot(), self.before)

    def test_deleting_a_household_leaves_nothing_behind(self):
        for table in group_tables():
            with self.subTest(table=table.name):
                self.assertGreater(self.rows(table), 0, "setUp must create a row in every table of a household")
        deleted = self.bert.request("DELETE", self.base, json={"name": "Bert's household"})
        self.assertEqual(deleted.status_code, 204, deleted.text)
        for table in group_tables():
            with self.subTest(table=table.name):
                self.assertEqual(self.rows(table), 0, "add the table to group_service.delete_group_data")


if __name__ == "__main__":
    unittest.main()
