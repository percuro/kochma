"""The 1.x promise: the stable API (app/api/contract.py) stays compatible with every baseline.

The baselines tests/fixtures/openapi-*.json are written with scripts/openapi_stable.py, once, for 1.1.0 (the
first release) and for the release that added something to the promise (1.9.0: how a start page connects),
and never rewritten in 1.x. If this test fails, the change breaks a script, a shortcut or a home automation:
make it additive instead (a new optional field, a new operation) or keep it for 2.0.
"""

import copy
import json
import re
import unittest
from pathlib import Path

from app.api.contract import (
    INTERNAL_NOTE,
    KEY_READABLE_INTERNAL,
    STABILITY_KEY,
    STABLE_ROUTES,
    breaking_changes,
    stable_schema,
)
from app.main import app
from app.models.plan import KINDS
from app.services.token_service import TOKEN_ROUTES

BASELINES = sorted((Path(__file__).parent / "fixtures").glob("openapi-*.json"))
ROOT = Path(__file__).resolve().parents[2]
TODAY = "/v1/groups/{group_id}/today"
SHOPPING = "/v1/groups/{group_id}/shopping"
SHOPPING_ITEM = "/v1/groups/{group_id}/shopping/{item_id}"


def documented_error_codes() -> set[str]:
    text = (ROOT / "docs" / "api.md").read_text(encoding="utf-8")
    section = text.split("\n## Errors", 1)[1].split("\n## ", 1)[0]
    codes: set[str] = set()
    for line in section.splitlines():
        if line.startswith("| ") and not line.startswith("| Status"):
            codes |= set(re.findall(r"`([a-z_]+)`", line.split("|")[2]))
    return codes


def current() -> dict:
    return stable_schema(app.openapi())


class ApiContractTest(unittest.TestCase):
    def test_the_stable_api_is_compatible_with_every_baseline(self):
        self.assertIn("openapi-1.1.json", [path.name for path in BASELINES])
        for path in BASELINES:
            with self.subTest(path.name):
                baseline = json.loads(path.read_text(encoding="utf-8"))
                self.assertEqual(breaking_changes(baseline, current()), [])

    def test_every_operation_is_marked_stable_or_internal(self):
        schema = app.openapi()
        stable = set()
        for path, operations in schema["paths"].items():
            for method, operation in operations.items():
                marker = operation[STABILITY_KEY]
                self.assertIn(marker, ("stable", "internal"), (method, path))
                if marker == "stable":
                    stable.add((method.upper(), path))
                else:
                    self.assertIn(INTERNAL_NOTE, operation["description"], (method, path))
        self.assertEqual(stable, set(STABLE_ROUTES))

    def test_what_a_key_reaches_is_stable_or_named_as_internal(self):
        # Neither is reached with a key: the health check, and the collecting of a key itself
        without_a_key = {("GET", "/health"), ("POST", "/v1/connect/token")}
        self.assertEqual(set(TOKEN_ROUTES), (STABLE_ROUTES - without_a_key) | KEY_READABLE_INTERNAL)
        self.assertEqual(
            KEY_READABLE_INTERNAL,
            {
                ("GET", "/v1/groups/{group_id}/plan"),
                ("GET", "/v1/groups/{group_id}/pantry"),
                # What the overview uses once it is connected (connect_service)
                ("GET", "/v1/groups/{group_id}/recipes"),
                ("POST", "/v1/groups/{group_id}/plan/entries"),
                ("PATCH", "/v1/groups/{group_id}/plan/entries/{plan_entry_id}"),
                ("DELETE", "/v1/groups/{group_id}/plan/entries/{plan_entry_id}"),
                ("DELETE", "/v1/groups/{group_id}/shopping/{item_id}"),
            },
        )

    def test_the_stable_schema_has_only_stable_operations_and_their_components(self):
        schema = current()
        operations = {(method.upper(), path) for path, ops in schema["paths"].items() for method in ops}
        self.assertEqual(operations, set(STABLE_ROUTES))
        components = schema["components"]["schemas"]
        self.assertIn("Today", components)
        self.assertNotIn("Week", components)
        self.assertNotIn("Pantry", components)

    def test_the_kinds_of_today_are_those_of_the_plan(self):
        kind = current()["components"]["schemas"]["TodayMeal"]["properties"]["kind"]
        self.assertEqual(set(kind["enum"]), set(KINDS))


class ErrorCodesTest(unittest.TestCase):
    def test_every_documented_code_is_still_raised(self):
        codes = documented_error_codes()
        self.assertGreaterEqual(len(codes), 7)
        source = "\n".join(path.read_text(encoding="utf-8") for path in (ROOT / "backend" / "app").rglob("*.py"))
        missing = {code for code in codes if f'"{code}"' not in source}
        self.assertEqual(missing, set())


class BreakingChangesTest(unittest.TestCase):
    """The checker itself: every kind of break is found, additions are not."""

    def setUp(self):
        self.base = current()

    def changed(self, mutate) -> list[str]:
        schema = copy.deepcopy(self.base)
        mutate(schema)
        return breaking_changes(self.base, schema)

    def components(self, schema: dict) -> dict:
        return schema["components"]["schemas"]

    def test_no_change_no_problem(self):
        self.assertEqual(breaking_changes(self.base, copy.deepcopy(self.base)), [])

    def test_additions_are_allowed(self):
        def add(schema):
            today = self.components(schema)["Today"]
            today["properties"]["cooked"] = {"type": "integer"}
            today["required"].append("cooked")
            self.components(schema)["ShoppingItemCreate"]["properties"]["aisle"] = {"type": "string"}
            self.components(schema)["TodayMeal"]["properties"]["kind"]["enum"].append("eating_out")
            schema["paths"]["/v1/groups/{group_id}/week"] = {"get": {"responses": {"200": {}}}}

        self.assertEqual(self.changed(add), [])

    def test_removed_operation(self):
        problems = self.changed(lambda s: s["paths"][TODAY].pop("get"))
        self.assertIn(f"GET {TODAY}: removed", problems)

    def test_removed_or_renamed_response_field(self):
        def rename(schema):
            props = self.components(schema)["Today"]["properties"]
            props["date"] = props.pop("day")

        self.assertTrue(any("day: removed" in p for p in self.changed(rename)))

    def test_nested_response_field(self):
        def remove(schema):
            self.components(schema)["TodayShopping"]["properties"].pop("version")

        self.assertTrue(any("shopping[].version: removed" in p for p in self.changed(remove)))

    def test_response_field_becomes_nullable(self):
        def nullable(schema):
            props = self.components(schema)["TodayMeal"]["properties"]
            props["done"] = {"anyOf": [props["done"], {"type": "null"}]}

        self.assertTrue(any("done: can now be null" in p for p in self.changed(nullable)))

    def test_other_type(self):
        def retype(schema):
            self.components(schema)["TodayMeal"]["properties"]["done"]["type"] = "string"

        self.assertTrue(any("done: type 'boolean' → 'string'" in p for p in self.changed(retype)))

    def test_removed_enum_value(self):
        def shrink(schema):
            self.components(schema)["TodayMeal"]["properties"]["kind"]["enum"].remove("note")

        self.assertTrue(any("values removed: ['note']" in p for p in self.changed(shrink)))

    def test_new_required_request_field(self):
        def require(schema):
            create = self.components(schema)["ShoppingItemCreate"]
            create["properties"]["aisle"] = {"type": "string"}
            create["required"] = [*create.get("required", []), "aisle"]

        self.assertTrue(any("aisle: new required field" in p for p in self.changed(require)))

    def test_stricter_request_limit(self):
        def limit(schema):
            self.components(schema)["ShoppingItemCreate"]["properties"]["text"]["maxLength"] = 100

        self.assertTrue(any("maxLength 300 → 100" in p for p in self.changed(limit)))

    def test_removed_or_required_parameter(self):
        def params(schema):
            operation = schema["paths"][SHOPPING_ITEM]["patch"]
            operation["parameters"] = [p for p in operation["parameters"] if p["name"] != "item_id"]
            operation["parameters"].append({"in": "query", "name": "list", "required": True, "schema": {}})

        problems = self.changed(params)
        self.assertIn(f"PATCH {SHOPPING_ITEM}: parameter item_id (path) removed", problems)
        self.assertIn(f"PATCH {SHOPPING_ITEM}: parameter list (query) is now required", problems)

    def test_other_key_scope(self):
        def scope(schema):
            schema["paths"][SHOPPING]["post"]["security"] = [{"session": []}, {"apiKey": ["read"]}]

        self.assertTrue(any(p.startswith(f"POST {SHOPPING}: security") for p in self.changed(scope)))


if __name__ == "__main__":
    unittest.main()
