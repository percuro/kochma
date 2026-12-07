"""A recipe shared by a link: what the link shows, what it keeps back, and how it ends."""

import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

from app.main import app
from app.services import recipe_import, share_service
from app.web import create_application
from tests.kitchen_support import SHAKSHUKA, lines, photo
from tests.support import TEST_ORIGIN, GroupSetupMixin

INDEX = "<!doctype html><html><head><title>app</title></head><body><div id=root></div></body></html>"


class ShareTest(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        (Path(self.dir.name) / "index.html").write_text(INDEX)
        # The whole application, as it is served: the API under /api and the page under /s
        application = create_application(Path(self.dir.name))
        application.dependency_overrides.update(app.dependency_overrides)
        self.public = TestClient(application)
        self.recipe = self.alex.post(
            f"{self.base}/recipes",
            json={**SHAKSHUKA, "notes": "Oma mag es milder", "source_url": "https://example.org/s"},
        ).json()
        self.path = f"{self.base}/recipes/{self.recipe['id']}"

    def share(self, client=None) -> str:
        response = (client or self.alex).post(f"{self.path}/share")
        self.assertIn(response.status_code, (200, 201), response.text)
        url = response.json()["url"]
        self.assertTrue(url.startswith(f"{TEST_ORIGIN}/s/"), url)
        return url.rsplit("/", 1)[1]

    def test_a_recipe_has_one_link_that_every_member_sees(self):
        self.assertIsNone(self.alex.get(self.path).json()["share"])
        first = self.alex.post(f"{self.path}/share")
        self.assertEqual(first.status_code, 201, first.text)
        again = self.sam.post(f"{self.path}/share")
        self.assertEqual((again.status_code, again.json()["url"]), (200, first.json()["url"]))
        self.assertEqual(self.sam.get(self.path).json()["share"]["url"], first.json()["url"])
        self.assertRegex(first.json()["url"].rsplit("/", 1)[1], share_service.TOKEN_PATTERN)

    def test_the_export_carries_no_live_link(self):
        token = self.share()
        export = self.alex.get(f"{self.base}/export.json")
        self.assertEqual(export.status_code, 200, export.text)
        self.assertNotIn(token, export.text)
        self.assertNotIn("share", export.json()["recipes"][0])

    def test_the_export_does_not_ask_the_database_again_for_every_recipe(self):
        from sqlalchemy import event

        def statements() -> int:
            count = 0

            def counted(*_args):
                nonlocal count
                count += 1

            event.listen(self.env.engine, "before_cursor_execute", counted)
            try:
                self.assertEqual(self.alex.get(f"{self.base}/export.json").status_code, 200)
            finally:
                event.remove(self.env.engine, "before_cursor_execute", counted)
            return count

        one = statements()
        for number in range(10):
            self.alex.post(f"{self.base}/recipes", json={**SHAKSHUKA, "title": f"Shakshuka {number}"})
        self.assertLessEqual(statements() - one, 5)

    def test_the_link_shows_the_recipe_and_not_what_the_household_says_about_it(self):
        self.alex.put(f"{self.path}/rating", json={"stars": 5})
        self.alex.post(f"{self.path}/cooked", json={"note": "Weniger Salz"})
        token = self.share()
        response = self.public.get(f"/api/v1/shared/{token}")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.headers["x-robots-tag"], "noindex, nofollow")
        self.assertEqual(response.headers["cache-control"], "no-store")
        shared = response.json()
        self.assertEqual(
            set(shared),
            {
                "title",
                "description",
                "servings",
                "prep_minutes",
                "cook_minutes",
                "tags",
                "ingredients",
                "steps",
                "photos",
                "source_url",
                "source_name",
                "source_license",
                "source_license_url",
                "source_credit",
                "source_note",
            },
        )
        self.assertEqual((shared["title"], shared["servings"], shared["steps"]), ("Shakshuka", 4, SHAKSHUKA["steps"]))
        self.assertEqual(lines(shared), lines(self.recipe))
        self.assertEqual(shared["source_url"], "https://example.org/s")
        self.assertNotIn("stock", shared["ingredients"][0])
        for kept_back in ("Oma mag es milder", "Weniger Salz", "alex", "Alex"):
            self.assertNotIn(kept_back, response.text)

    def test_its_photos_open_with_the_link_and_no_others(self):
        added = self.alex.post(f"{self.path}/photos", content=photo(), headers={"Content-Type": "image/jpeg"}).json()
        other = self.alex.post(f"{self.base}/recipes", json={**SHAKSHUKA, "title": "Anderes"}).json()
        foreign = self.alex.post(
            f"{self.base}/recipes/{other['id']}/photos", content=photo(), headers={"Content-Type": "image/jpeg"}
        ).json()
        token = self.share()
        self.assertEqual(
            [p["file"] for p in self.public.get(f"/api/v1/shared/{token}").json()["photos"]], [added["file"]]
        )
        for size in ("full", "small"):
            shown = self.public.get(f"/api/v1/shared/{token}/photos/{added['file']}", params={"size": size})
            self.assertEqual((shown.status_code, shown.headers["content-type"]), (200, "image/jpeg"))
            self.assertIn("sandbox", shown.headers["content-security-policy"])
        self.assertEqual(self.public.get(f"/api/v1/shared/{token}/photos/{foreign['file']}").status_code, 404)
        self.assertEqual(self.public.get(f"/api/v1/shared/{'x' * 32}/photos/{added['file']}").status_code, 404)

    def test_taking_the_link_back_closes_it_for_good(self):
        token = self.share()
        self.assertEqual(self.sam.delete(f"{self.path}/share").status_code, 204)
        gone = self.public.get(f"/api/v1/shared/{token}")
        self.assertEqual((gone.status_code, gone.json()["detail"]["code"]), (404, "share_not_found"))
        self.assertEqual(self.public.get(f"/s/{token}").status_code, 404)
        self.assertIsNone(self.alex.get(self.path).json()["share"])
        # Taking back what is not shared is fine; sharing again gives another address
        self.assertEqual(self.alex.delete(f"{self.path}/share").status_code, 204)
        self.assertNotEqual(self.share(), token)

    def test_a_deleted_recipe_takes_its_link_along(self):
        token = self.share()
        self.assertEqual(self.alex.delete(self.path).status_code, 204)
        self.assertEqual(self.public.get(f"/api/v1/shared/{token}").status_code, 404)

    def test_the_page_carries_the_recipe_for_any_import(self):
        self.alex.post(f"{self.path}/photos", content=photo(), headers={"Content-Type": "image/jpeg"})
        token = self.share()
        page = self.public.get(f"/s/{token}")
        self.assertEqual(page.status_code, 200, page.text)
        self.assertEqual(page.headers["x-robots-tag"], "noindex, nofollow")
        self.assertEqual(page.headers["referrer-policy"], "no-referrer")
        self.assertEqual(page.headers["cache-control"], "no-cache")
        self.assertIn('<meta name="robots" content="noindex, nofollow">', page.text)
        self.assertIn("<title>Shakshuka · ", page.text)
        self.assertIn("<div id=root></div>", page.text)
        # What this app's own import from a web address makes of the page
        draft = recipe_import.read_page(page.text, f"{TEST_ORIGIN}/s/{token}")
        self.assertEqual((draft["title"], draft["servings"]), ("Shakshuka", 4))
        self.assertEqual((draft["prep_minutes"], draft["cook_minutes"]), (10, 25))
        self.assertEqual(draft["steps"], SHAKSHUKA["steps"])
        self.assertEqual(sorted(draft["tags"]), sorted(self.recipe["tags"]))
        self.assertTrue(draft["image_url"].startswith(f"{TEST_ORIGIN}/api/v1/shared/{token}/photos/"))
        # Saved in another household, it is the same recipe line by line
        other = self.alex.post("/v1/groups", json={"name": "Zweiter"}).json()
        copy = self.alex.post(
            f"/v1/groups/{other['id']}/recipes",
            json={key: draft[key] for key in ("title", "servings", "ingredients", "steps")},
        )
        self.assertEqual(copy.status_code, 201, copy.text)
        # (the other household is new and names its units in its own language)
        amounts = [(line[0], line[2]) for line in lines(copy.json())]
        self.assertEqual(amounts, [(line[0], line[2]) for line in lines(self.recipe)], draft["ingredients"])

    def test_nothing_in_a_recipe_gets_out_of_its_place_in_the_page(self):
        evil = '</script><script>alert(1)</script>"><img src=x>'
        self.alex.put(self.path, json={**SHAKSHUKA, "title": f"Kuchen {evil}", "description": evil, "steps": [evil]})
        page = self.public.get(f"/s/{self.share()}").text
        self.assertEqual(page.count("<script"), 1)
        self.assertEqual(page.count("</script>"), 1)
        self.assertNotIn("<img", page)
        self.assertIn("Kuchen &lt;/script&gt;", page)
        # The data is still whole (the import takes markup out of what it reads, as from any page)
        self.assertTrue(recipe_import.read_page(page, "https://example.org/")["title"].startswith("Kuchen"))

    def test_an_address_that_leads_nowhere_is_the_app_with_404(self):
        for token in ("x" * 32, "short", "with.dot-and-more-than-twenty-chars"):
            page = self.public.get(f"/s/{token}")
            self.assertEqual(page.status_code, 404, token)
            self.assertIn("<div id=root></div>", page.text)
            self.assertNotIn("ld+json", page.text)
            self.assertEqual(page.headers["x-robots-tag"], "noindex, nofollow")

    def test_turned_off_no_link_is_made_and_none_opens(self):
        token = self.share()
        with mock.patch.dict("os.environ", {"RECIPE_SHARING": "off"}):
            refused = self.alex.post(f"{self.path}/share")
            self.assertEqual((refused.status_code, refused.json()["detail"]["code"]), (403, "sharing_off"))
            self.assertEqual(self.public.get(f"/api/v1/shared/{token}").status_code, 404)
            self.assertEqual(self.public.get(f"/s/{token}").status_code, 404)
            self.assertIsNone(self.alex.get(self.path).json()["share"])
            self.assertFalse(self.public.get("/api/v1/meta").json()["recipe_sharing"])
        # Turned on again, the link made before opens as before
        self.assertTrue(self.public.get("/api/v1/meta").json()["recipe_sharing"])
        self.assertEqual(self.public.get(f"/api/v1/shared/{token}").status_code, 200)

    def test_the_demo_shares_nothing(self):
        with mock.patch.dict("os.environ", {"DEMO_MODE": "on"}):
            refused = self.alex.post(f"{self.path}/share")
            self.assertEqual((refused.status_code, refused.json()["detail"]["code"]), (403, "demo_not_allowed"))
            self.assertFalse(self.public.get("/api/v1/meta").json()["recipe_sharing"])

    def test_a_line_is_written_as_it_was_typed(self):
        self.share()
        with self.env.SessionLocal() as db:
            recipe = share_service.find(db, self.share())
            self.assertEqual(
                [share_service.line_of(ingredient) for ingredient in recipe.ingredients],
                [
                    "2 EL Olivenöl",
                    "1 Zwiebel, gewürfelt",
                    "800 g Tomaten, aus der Dose",
                    "1/2 TL Kreuzkümmel",
                    "4 Eier",
                    "Salz",
                ],
            )
