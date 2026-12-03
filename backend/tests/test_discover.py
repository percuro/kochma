"""Discovering recipes in the catalogue: suggestions, search, saving with source and licence, pictures."""

import json
import unittest
from unittest import mock

from app.services import recipe_catalog, safe_fetch
from tests.kitchen_support import photo
from tests.support import GroupSetupMixin


class DiscoverTests(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        recipe_catalog.forget()
        recipe_catalog.image_limiter.reset()
        self.addCleanup(recipe_catalog.forget)

    def suggested(self, client=None) -> list[str]:
        response = (client or self.alex).get(f"{self.base}/discover/suggestions")
        self.assertEqual(response.status_code, 200, response.text)
        return [card["id"] for card in response.json()["recipes"]]

    def found(self, query: str, **params) -> list[str]:
        response = self.alex.get(f"{self.base}/discover/search", params={"q": query, **params})
        self.assertEqual(response.status_code, 200, response.text)
        return [card["id"] for card in response.json()["recipes"]]

    def save(self, catalog_id: str) -> dict:
        recipe = self.alex.get(f"{self.base}/discover/{catalog_id}").json()
        body = {
            "title": recipe["title"],
            "servings": recipe["servings"] or 4,
            "ingredients": recipe["ingredients"],
            "steps": recipe["steps"],
            "source_url": "https://example.org/sent-by-the-form",
            "catalog_id": catalog_id,
        }
        response = self.alex.post(f"{self.base}/recipes", json=body)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_suggestions_put_what_is_in_the_pantry_first(self):
        for line in ("500 g Linsen", "1 kg Karotten", "1 kg Zwiebeln"):
            self.alex.post(f"{self.base}/pantry/purchase", json={"text": line})
        ids = self.suggested()
        self.assertEqual(ids[0], "wb-de-4")
        lentils = self.alex.get(f"{self.base}/discover/wb-de-4").json()
        # Salt and pepper are not counted; one carrot is one of the carrots
        self.assertEqual((lentils["have"], lentils["of"]), (3, 3))
        # Unreviewed own recipes only where they are reviewed
        self.assertNotIn("own-entwurf", ids)
        # The German translation stands in for the English original
        self.assertEqual(set(ids), {"wb-de-1", "wb-de-2", "wb-de-4", "wb-en-3", "wb-en-5-de", "own-palatschinken"})

    def test_suggestions_change_with_the_day_but_not_within_it(self):
        self.assertEqual(self.suggested(), self.suggested())

    def test_allergies_leave_out_and_dislikes_mark(self):
        child = self.alex.post(f"{self.base}/eaters", json={"name": "Emma"}).json()
        self.alex.put(
            f"{self.base}/eaters/{child['id']}/dislikes",
            json={"items": [{"food_group": "mushrooms", "level": "allergy"}, {"food_group": "eggs"}]},
        )
        ids = self.suggested()
        self.assertNotIn("wb-de-2", ids)
        pancakes = self.alex.get(f"{self.base}/discover/wb-en-3").json()
        self.assertEqual([(t["name"], t["level"]) for t in pancakes["tastes"]], [("Emma", "dislike")])
        # Search still finds it, and says why it does not suit
        risotto = self.alex.get(f"{self.base}/discover/search", params={"q": "risotto"}).json()["recipes"][0]
        self.assertEqual(risotto["tastes"][0]["level"], "allergy")

    def test_a_disliked_product_counts_where_a_line_names_it(self):
        bought = self.alex.post(f"{self.base}/pantry/purchase", json={"text": "1 Packung Zimt"}).json()
        child = self.alex.post(f"{self.base}/eaters", json={"name": "Emma"}).json()
        self.alex.put(
            f"{self.base}/eaters/{child['id']}/dislikes",
            json={"items": [{"product_id": bought["product_id"], "level": "allergy"}]},
        )
        self.assertNotIn("wb-de-1", self.suggested())

    def test_saving_keeps_source_and_licence_from_the_catalogue(self):
        saved = self.save("wb-de-1")
        self.assertEqual(saved["source_url"], "https://de.wikibooks.org/wiki/Kochbuch/_Apfelstrudel")
        self.assertEqual(saved["source_name"], "Wikibooks")
        self.assertEqual(saved["source_license"], "CC BY-SA 4.0")
        self.assertEqual(saved["source_license_url"], "https://creativecommons.org/licenses/by-sa/4.0/")
        self.assertEqual(saved["source_credit"], "Wikibooks-Autorinnen und -Autoren")
        self.assertEqual(saved["catalog_id"], "wb-de-1")
        self.assertEqual([line["product"]["name"] for line in saved["ingredients"]][:2], ["Mehl", "Äpfel"])
        # Saved: no longer suggested, and the catalogue knows where it is
        self.assertNotIn("wb-de-1", self.suggested())
        self.assertEqual(self.alex.get(f"{self.base}/discover/wb-de-1").json()["saved_recipe_id"], saved["id"])
        # A change to the recipe keeps what the licence asks for
        changed = self.alex.put(
            f"{self.base}/recipes/{saved['id']}",
            json={"title": "Omas Strudel", "source_url": saved["source_url"], "catalog_id": "own-palatschinken"},
        ).json()
        self.assertEqual((changed["source_license"], changed["catalog_id"]), ("CC BY-SA 4.0", "wb-de-1"))

    def test_saving_an_own_recipe(self):
        saved = self.save("own-palatschinken")
        self.assertEqual((saved["source_url"], saved["source_name"]), (None, None))
        self.assertEqual((saved["source_license"], saved["source_credit"]), ("CC0 1.0", None))
        self.assertEqual([line["section"] for line in saved["ingredients"]], ["Teig", "Teig", "Teig", "Zum Füllen"])

    def test_saving_with_an_unknown_catalogue_id(self):
        response = self.alex.post(f"{self.base}/recipes", json={"title": "x", "catalog_id": "wb-de-999"})
        self.assertEqual((response.status_code, response.json()["detail"]["code"]), (404, "catalog_not_found"))
        response = self.alex.post(f"{self.base}/recipes", json={"title": "x", "catalog_id": "../etc"})
        self.assertEqual(response.status_code, 422)

    def test_not_for_us(self):
        self.assertEqual(self.alex.put(f"{self.base}/discover/wb-en-3/dismissed").status_code, 204)
        self.assertEqual(self.alex.put(f"{self.base}/discover/wb-en-3/dismissed").status_code, 204)
        self.assertNotIn("wb-en-3", self.suggested())
        self.assertNotIn("wb-en-3", self.suggested(self.sam), "the household's, not the person's")
        self.assertTrue(self.alex.get(f"{self.base}/discover/wb-en-3").json()["dismissed"])
        self.assertEqual(self.found("pancakes"), ["wb-en-3"])
        self.assertEqual(self.alex.delete(f"{self.base}/discover/wb-en-3/dismissed").status_code, 204)
        self.assertIn("wb-en-3", self.suggested())

    def test_search(self):
        self.assertEqual(self.found("apfel"), ["wb-de-1"])
        self.assertEqual(self.found("Champignons"), ["wb-de-2"])
        self.assertEqual(set(self.found("mehl")), {"own-palatschinken", "wb-de-1"})
        self.assertEqual(self.found("flour", lang="de"), [])
        self.assertEqual(self.found("flour", lang="en"), ["wb-en-3"])
        self.assertEqual(self.found('"); DROP TABLE recipes; --'), [])
        self.assertEqual(self.found("kaiserschmarrn"), [], "drafts are not shown")
        with mock.patch.dict("os.environ", {"CATALOG_DRAFTS": "on"}):
            self.assertEqual(self.found("kaiserschmarrn"), ["own-entwurf"])
            self.assertIn("own-entwurf", self.suggested())
            self.assertEqual(self.alex.get(f"{self.base}/discover/own-entwurf").status_code, 200)

    def test_breakfast_snacks_and_main_meals(self):
        breakfast = self.alex.get(f"{self.base}/discover/suggestions", params={"meal": "breakfast"}).json()
        self.assertEqual({card["id"] for card in breakfast["recipes"]}, {"wb-en-3", "wb-en-5-de"})
        self.assertEqual(self.alex.get(f"{self.base}/discover/wb-de-1").json()["meals"], ["snack"])
        self.assertEqual(self.found("apfel", meal="snack"), ["wb-de-1"])
        self.assertEqual(self.found("apfel", meal="main"), [])
        self.assertEqual(self.alex.get(f"{self.base}/discover/suggestions", params={"meal": "brunch"}).status_code, 422)

    def test_a_translation_stands_in_for_its_original(self):
        self.assertEqual(self.found("haferbrei"), ["wb-en-5-de"])
        self.assertEqual(self.found("porridge"), [], "the English original is not shown to a German household")
        card = self.alex.get(f"{self.base}/discover/wb-en-5-de").json()
        self.assertEqual((card["lang"], card["translated"]), ("de", True))
        self.assertEqual(card["url"], "https://en.wikibooks.org/wiki/Cookbook:Porridge")
        saved = self.save("wb-en-5-de")
        self.assertEqual(saved["source_note"], "Aus dem Englischen übersetzt")
        self.assertEqual(saved["source_license"], "CC BY-SA 4.0")
        self.assertEqual(saved["source_url"], "https://en.wikibooks.org/wiki/Cookbook:Porridge")
        # Saved in German is saved: the original links to it too
        self.assertEqual(self.alex.get(f"{self.base}/discover/wb-en-5").json()["saved_recipe_id"], saved["id"])
        self.assertNotIn("wb-en-5-de", self.suggested())

    def test_an_english_household_sees_the_original(self):
        group = self.alex.post("/v1/groups", json={"name": "Home", "language": "en"}).json()
        base = f"/v1/groups/{group['id']}"
        found = self.alex.get(f"{base}/discover/search", params={"q": "oats"}).json()["recipes"]
        self.assertEqual([card["id"] for card in found], ["wb-en-5"])
        suggested = self.alex.get(f"{base}/discover/suggestions").json()["recipes"]
        self.assertNotIn("wb-en-5-de", [card["id"] for card in suggested])

    def test_unknown_and_hidden_recipes(self):
        for catalog_id in ("wb-de-999", "own-entwurf"):
            response = self.alex.get(f"{self.base}/discover/{catalog_id}")
            self.assertEqual((response.status_code, response.json()["detail"]["code"]), (404, "catalog_not_found"))
        self.assertEqual(self.alex.get(f"{self.base}/discover/..%2Fetc").status_code, 404)

    def test_turned_off(self):
        with mock.patch.dict("os.environ", {"CATALOG": "off"}):
            meta = self.alex.get("/v1/meta").json()
            self.assertEqual((meta["catalog"], meta["catalog_images"]), (False, False))
            for path in ("/discover/suggestions", "/discover/search?q=apfel", "/discover/wb-de-1"):
                response = self.alex.get(f"{self.base}{path}")
                self.assertEqual((response.status_code, response.json()["detail"]["code"]), (404, "catalog_off"))
        meta = self.alex.get("/v1/meta").json()
        self.assertEqual((meta["catalog"], meta["catalog_images"]), (True, True))

    def test_pictures_come_through_the_server_once(self):
        fetched = safe_fetch.Fetched("https://upload.wikimedia.org/x.jpg", "image/jpeg", photo(900, 600), None, 200)
        with mock.patch.object(safe_fetch, "fetch", return_value=fetched) as fetch:
            small = self.alex.get(f"{self.base}/discover/wb-de-1/image", params={"size": "small"})
            large = self.alex.get(f"{self.base}/discover/wb-de-1/image")
            self.assertEqual((small.status_code, large.status_code), (200, 200))
            self.assertEqual(small.headers["content-type"], "image/jpeg")
            self.assertIn("sandbox", large.headers["content-security-policy"])
            self.assertEqual(fetch.call_count, 1)
            self.assertTrue(fetch.call_args.args[0].startswith("https://upload.wikimedia.org/"))
            # A recipe without a picture
            self.assertEqual(self.alex.get(f"{self.base}/discover/wb-de-4/image").status_code, 404)
            # Saving takes the picture over, with whose it is
            saved = self.save("wb-de-1")
            added = self.alex.post(
                f"{self.base}/recipes/{saved['id']}/photos/from-catalog", json={"catalog_id": "wb-de-1"}
            )
            self.assertEqual(added.status_code, 201, added.text)
            self.assertEqual(
                (added.json()["credit"], added.json()["license"], added.json()["source_url"]),
                (
                    "Burkhard Mücke",
                    "CC BY-SA 4.0",
                    "https://commons.wikimedia.org/wiki/File:Wiener_Apfelstrudel.jpg",
                ),
            )
            self.assertEqual(fetch.call_count, 1)
        recipe = self.alex.get(f"{self.base}/recipes/{saved['id']}").json()
        self.assertEqual(recipe["photos"][0]["credit"], "Burkhard Mücke")
        with mock.patch.dict("os.environ", {"CATALOG_IMAGES": "off"}):
            self.assertEqual(self.alex.get(f"{self.base}/discover/wb-de-1/image").status_code, 404)
            self.assertFalse(self.alex.get(f"{self.base}/discover/wb-de-1").json()["image"])

    def test_moving_a_household_keeps_licences_and_credits(self):
        fetched = safe_fetch.Fetched("https://upload.wikimedia.org/x.jpg", "image/jpeg", photo(900, 600), None, 200)
        saved = self.save("wb-de-1")
        with mock.patch.object(safe_fetch, "fetch", return_value=fetched):
            self.alex.post(f"{self.base}/recipes/{saved['id']}/photos/from-catalog", json={"catalog_id": "wb-de-1"})
        export = self.alex.get(f"{self.base}/export.json").json()
        done = self.sam.post("/v1/groups/import", content=json.dumps(export).encode()).json()
        gid, new_id = done["group_id"], done["recipes"][str(saved["id"])]
        credit = done["photo_credits"][f"{saved['id']}-1"]
        self.assertEqual(credit["credit"], "Burkhard Mücke")
        uploaded = self.sam.post(
            f"/v1/groups/{gid}/recipes/{new_id}/photos", params=credit, content=photo(40, 30)
        ).json()
        self.assertEqual((uploaded["credit"], uploaded["license"]), ("Burkhard Mücke", "CC BY-SA 4.0"))
        moved = self.sam.get(f"/v1/groups/{gid}/recipes/{new_id}").json()
        self.assertEqual(
            (moved["source_license"], moved["source_credit"], moved["catalog_id"]),
            ("CC BY-SA 4.0", "Wikibooks-Autorinnen und -Autoren", "wb-de-1"),
        )


if __name__ == "__main__":
    unittest.main()
