"""Recipes: writing them as lines, what the server makes of the lines, cooking, photos."""

import io
import time
import unittest
import zipfile
from pathlib import Path
from unittest import mock

from PIL import Image

from app.config import get_photos_dir
from app.models import Recipe
from app.services import photo_store
from tests.kitchen_support import SHAKSHUKA, lines, photo
from tests.support import GroupSetupMixin


class RecipeTests(GroupSetupMixin, unittest.TestCase):
    def create(self, **changes) -> dict:
        response = self.alex.post(f"{self.base}/recipes", json={**SHAKSHUKA, **changes})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_lines_become_amounts_units_and_products(self):
        recipe = self.create()
        self.assertEqual(
            lines(recipe),
            [
                ("2", "EL", "Olivenöl", None, None),
                ("1", None, "Zwiebel", "gewürfelt", None),
                ("800", "g", "Tomaten", "aus der Dose", None),
                ("1/2", "TL", "Kreuzkümmel", None, None),
                ("4", None, "Eier", None, "Zum Schluss"),
                (None, None, "Salz", None, None),
            ],
        )
        self.assertEqual(recipe["steps"], SHAKSHUKA["steps"])
        self.assertEqual(recipe["tags"], ["quick", "Vegetarian"])
        self.assertEqual((recipe["version"], recipe["cooked_count"], recipe["last_cooked_on"]), (1, 0, None))
        products = {p["name"]: p["recipes"] for p in self.sam.get(f"{self.base}/products").json()}
        self.assertEqual(products, dict.fromkeys(["Eier", "Kreuzkümmel", "Olivenöl", "Salz", "Tomaten", "Zwiebel"], 1))

    def test_a_second_recipe_uses_the_same_products(self):
        self.create()
        self.create(title="Omelette", ingredients=[{"text": "3 eier"}, {"text": "1 Prise  SALZ"}])
        products = {p["name"]: p["recipes"] for p in self.alex.get(f"{self.base}/products").json()}
        self.assertEqual((products["Eier"], products["Salz"], len(products)), (2, 2, 6))

    def test_a_unit_of_the_catalogue_is_added_on_first_use(self):
        before = {u["name"] for u in self.alex.get(f"{self.base}/units").json()}
        self.assertNotIn("oz", before)
        recipe = self.create(title="Brownies", ingredients=[{"text": "8 oz chocolate"}, {"text": "2 ounces butter"}])
        self.assertEqual(lines(recipe)[0][:3], ("8", "oz", "chocolate"))
        self.assertEqual(lines(recipe)[1][:3], ("2", "oz", "butter"))
        units = self.alex.get(f"{self.base}/units").json()
        self.assertEqual([(u["kind"], u["factor"]) for u in units if u["name"] == "oz"], [("mass", "45359237/1600000")])

    def test_list_carries_what_the_search_needs(self):
        recipe = self.create()
        self.create(title="apple pie", ingredients=[], steps=[], tags=[])
        listed = self.sam.get(f"{self.base}/recipes").json()
        self.assertEqual([r["title"] for r in listed], ["apple pie", "Shakshuka"])
        summary = listed[1]
        self.assertEqual(summary["id"], recipe["id"])
        self.assertEqual(summary["products"], ["Olivenöl", "Zwiebel", "Tomaten", "Kreuzkümmel", "Eier", "Salz"])
        self.assertEqual((summary["prep_minutes"], summary["cook_minutes"], summary["photo"]), (10, 25, None))

    def test_update_replaces_the_lines_and_counts_the_version(self):
        recipe = self.create()
        url = f"{self.base}/recipes/{recipe['id']}"
        changed = {**SHAKSHUKA, "title": "Shakshuka mit Feta", "ingredients": [{"text": "100 g Feta"}], "version": 1}
        updated = self.sam.put(url, json=changed)
        self.assertEqual(updated.status_code, 200, updated.text)
        self.assertEqual((updated.json()["title"], updated.json()["version"]), ("Shakshuka mit Feta", 2))
        self.assertEqual(lines(updated.json()), [("100", "g", "Feta", None, None)])
        # Alex still has the form open that was loaded before Sam saved
        stale = self.alex.put(url, json={**SHAKSHUKA, "version": 1})
        self.assertEqual((stale.status_code, stale.json()["detail"]["code"]), (409, "changed_elsewhere"))
        self.assertEqual(self.alex.get(url).json()["title"], "Shakshuka mit Feta")

    def test_invalid_recipes(self):
        for change in ({"title": "  "}, {"servings": 0}, {"source_url": "javascript:alert(1)"}, {"tags": ["x" * 41]}):
            with self.subTest(change=change):
                self.assertEqual(self.alex.post(f"{self.base}/recipes", json={**SHAKSHUKA, **change}).status_code, 422)

    def test_delete(self):
        recipe = self.create()
        url = f"{self.base}/recipes/{recipe['id']}"
        self.assertEqual(self.sam.delete(url).status_code, 204)
        self.assertEqual(self.alex.get(url).status_code, 404)
        # The products stay: the pantry and other recipes may use them
        self.assertEqual(len(self.alex.get(f"{self.base}/products").json()), 6)
        audit = [(e["entity"], e["action"]) for e in self.alex.get(f"{self.base}/audit").json()]
        self.assertIn(("recipe", "create"), audit)
        self.assertIn(("recipe", "delete"), audit)

    def test_a_recipe_saved_from_wikibooks_keeps_its_source_and_licence(self):
        """The recipe catalogue left with 0.8.0-rc.9. What a household saved from it stays, with what
        CC BY-SA asks to be named; a catalogue id sent by an old app is not taken any more."""
        sent = self.alex.post(f"{self.base}/recipes", json={"title": "Buttermais", "catalog_id": "wb-de-1004"})
        self.assertEqual(sent.status_code, 201, sent.text)
        self.assertEqual((sent.json()["catalog_id"], sent.json()["source_license"]), (None, None))
        recipe_id = sent.json()["id"]
        with self.env.SessionLocal() as db:
            row = db.get(Recipe, recipe_id)
            row.catalog_id = "wb-de-1004"
            row.source_url = "https://de.wikibooks.org/wiki/Kochbuch/_Buttermais"
            row.source_name = "Wikibooks"
            row.source_license = "CC BY-SA 4.0"
            row.source_credit = "Wikibooks-Autorinnen und -Autoren"
            db.commit()
        kept = {
            "catalog_id": "wb-de-1004",
            "source_license": "CC BY-SA 4.0",
            "source_license_url": "https://creativecommons.org/licenses/by-sa/4.0/",
            "source_credit": "Wikibooks-Autorinnen und -Autoren",
        }
        read = self.alex.get(f"{self.base}/recipes/{recipe_id}").json()
        self.assertEqual({key: read[key] for key in kept}, kept)
        # Changing the recipe does not lose them
        changed = self.alex.put(
            f"{self.base}/recipes/{recipe_id}",
            json={"title": "Buttermais mit Chili", "source_url": read["source_url"], "version": read["version"]},
        ).json()
        self.assertEqual({key: changed[key] for key in kept}, kept)
        # And the export takes them along
        exported = self.alex.get(f"{self.base}/export.json").json()["recipes"][0]
        self.assertEqual((exported["catalog_id"], exported["source_license"]), ("wb-de-1004", "CC BY-SA 4.0"))

    def test_the_same_draft_sent_twice_is_one_recipe(self):
        headers = {"Idempotency-Key": "recipe-draft-1"}
        first = self.alex.post(f"{self.base}/recipes", json=SHAKSHUKA, headers=headers)
        second = self.alex.post(f"{self.base}/recipes", json=SHAKSHUKA, headers=headers)
        self.assertEqual((first.status_code, second.status_code), (201, 200))
        self.assertEqual(second.headers["Idempotent-Replayed"], "true")
        self.assertEqual(first.json()["id"], second.json()["id"])
        self.assertEqual(len(self.alex.get(f"{self.base}/recipes").json()), 1)

    def test_preview_tells_what_is_new(self):
        self.create()
        preview = self.alex.post(
            f"{self.base}/recipes/parse", json={"lines": ["2 Esslöffel olivenöl", "", "1 Becher Schmand, kalt"]}
        ).json()
        self.assertEqual(
            [(p["amount"], p["unit"], p["product"], p["known"], p["note"]) for p in preview],
            [("2", "EL", "olivenöl", True, None), ("1", "Becher", "Schmand", False, "kalt")],
        )
        # Looking is not saving
        self.assertNotIn("Schmand", [p["name"] for p in self.alex.get(f"{self.base}/products").json()])
        self.assertNotIn("Becher", [u["name"] for u in self.alex.get(f"{self.base}/units").json()])

    def test_cooked(self):
        recipe = self.create()
        url = f"{self.base}/recipes/{recipe['id']}"
        self.sam.post(f"{url}/cooked", json={"servings": 2})
        cooked = self.alex.post(f"{url}/cooked").json()
        self.assertEqual((cooked["cooked_count"], cooked["last_cooked_on"]), (2, "2026-11-24"))
        self.assertEqual(self.alex.get(f"{self.base}/recipes").json()[0]["last_cooked_on"], "2026-11-24")

    def test_ingredients_go_to_the_shopping_list_scaled(self):
        recipe = self.create()
        url = f"{self.base}/recipes/{recipe['id']}/shopping"
        wanted = [i["id"] for i in recipe["ingredients"] if i["product"]["name"] in ("Tomaten", "Eier", "Salz")]
        added = self.alex.post(url, json={"servings": 6, "ingredient_ids": wanted})
        self.assertEqual(added.json(), {"added": 3})
        items = self.sam.get(f"{self.base}/shopping").json()["items"]
        self.assertEqual(
            [(i["amount"], i["unit"]["name"] if i["unit"] else None, i["product"]["name"]) for i in items],
            [("1200", "g", "Tomaten"), ("6", None, "Eier"), (None, None, "Salz")],
        )
        self.assertEqual({i["recipe"]["title"] for i in items}, {"Shakshuka"})
        # Once more for two portions: the same lines grow, "Salz" stays one line
        self.alex.post(url, json={"servings": 2, "ingredient_ids": wanted})
        items = self.sam.get(f"{self.base}/shopping").json()["items"]
        self.assertEqual([i["amount"] for i in items], ["1600", "8", None])


class PhotoTests(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.recipe = self.alex.post(f"{self.base}/recipes", json=SHAKSHUKA).json()
        self.url = f"{self.base}/recipes/{self.recipe['id']}"

    def upload(self, data: bytes, **headers):
        return self.alex.post(f"{self.url}/photos", content=data, headers={"Content-Type": "image/jpeg", **headers})

    def files(self) -> list[str]:
        return sorted(path.name for path in Path(get_photos_dir()).rglob("*") if path.is_file())

    def test_a_photo_is_stored_as_two_jpegs_and_served(self):
        added = self.upload(photo(3200, 2400, "PNG"))
        self.assertEqual(added.status_code, 201, added.text)
        info = added.json()
        self.assertEqual((info["width"], info["height"]), (1600, 1200))
        self.assertEqual(self.files(), sorted([info["file"], info["file"].replace(".jpg", ".s.jpg")]))
        recipe = self.sam.get(self.url).json()
        self.assertEqual([p["file"] for p in recipe["photos"]], [info["file"]])
        self.assertEqual(self.sam.get(f"{self.base}/recipes").json()[0]["photo"], info["file"])

        full = self.sam.get(f"{self.base}/photos/{info['file']}")
        self.assertEqual((full.status_code, full.headers["content-type"]), (200, "image/jpeg"))
        self.assertIn("immutable", full.headers["cache-control"])
        self.assertEqual(full.headers["x-content-type-options"], "nosniff")
        self.assertEqual(Image.open(io.BytesIO(full.content)).size, (1600, 1200))
        small = self.sam.get(f"{self.base}/photos/{info['file']}?size=small")
        self.assertEqual(Image.open(io.BytesIO(small.content)).size, (480, 360))

    def test_rotation_is_applied_and_the_position_is_not_kept(self):
        info = self.upload(photo(800, 600, exif_orientation=6)).json()
        self.assertEqual((info["width"], info["height"]), (600, 800))
        stored = Image.open(io.BytesIO(self.alex.get(f"{self.base}/photos/{info['file']}").content))
        self.assertEqual(dict(stored.getexif()), {})

    def test_what_is_not_a_photo_is_refused(self):
        for data in (b"", b"<svg xmlns='http://www.w3.org/2000/svg'/>", b"\xff\xd8\xff broken", photo(40, 30, "GIF")):
            with self.subTest(start=data[:12]):
                refused = self.upload(data)
                self.assertEqual((refused.status_code, refused.json()["detail"]["code"]), (422, "photo_invalid"))
        self.assertEqual(self.files(), [])

    def test_limits(self):
        with mock.patch.dict("os.environ", {"MAX_PHOTO_KB": "1"}):
            large = self.upload(photo(2000, 2000))
        self.assertEqual((large.status_code, large.json()["detail"]["code"]), (413, "photo_too_large"))
        for _ in range(5):
            self.assertEqual(self.upload(photo(40, 30)).status_code, 201)
        sixth = self.upload(photo(40, 30))
        self.assertEqual((sixth.status_code, sixth.json()["detail"]["code"]), (409, "photo_count"))

    def test_the_same_photo_sent_twice_is_attached_once(self):
        first = self.upload(photo(), **{"Idempotency-Key": "photo-0001"})
        second = self.upload(photo(), **{"Idempotency-Key": "photo-0001"})
        self.assertEqual((first.status_code, second.status_code), (201, 200))
        self.assertEqual(len(self.files()), 2)

    def test_deleting_removes_the_files(self):
        first, second = self.upload(photo()).json(), self.upload(photo(40, 30)).json()
        self.assertEqual(self.sam.delete(f"{self.url}/photos/{first['id']}").status_code, 204)
        self.assertEqual(len(self.files()), 2)
        self.assertEqual(self.alex.get(f"{self.base}/photos/{first['file']}").status_code, 404)
        self.assertEqual(self.alex.get(self.url).json()["photos"][0]["file"], second["file"])
        # With the recipe, and with the household
        self.alex.delete(self.url)
        self.assertEqual(self.files(), [])
        other = self.alex.post(f"{self.base}/recipes", json=SHAKSHUKA).json()
        self.alex.post(f"{self.base}/recipes/{other['id']}/photos", content=photo())
        self.assertEqual(len(self.files()), 2)
        self.assertEqual(self.alex.request("DELETE", self.base, json={"name": "Test household"}).status_code, 204)
        self.assertEqual(self.files(), [])

    def test_files_without_a_row_are_removed_after_an_hour(self):
        info = self.upload(photo()).json()
        directory = Path(get_photos_dir()) / str(self.gid)
        leftover = directory / f"{'0' * 32}.jpg"
        leftover.write_bytes(b"left by a crash")
        foreign = directory / "notes.txt"
        foreign.write_bytes(b"not written by the app")
        with self.env.SessionLocal() as db:
            self.assertEqual(photo_store.sweep(db), 0)
            self.assertEqual(photo_store.sweep(db, now=time.time() + 2 * 3600), 1)
        self.assertEqual(self.files(), sorted([info["file"], info["file"].replace(".jpg", ".s.jpg"), "notes.txt"]))

    def test_all_photos_as_a_zip_and_the_export(self):
        self.upload(photo())
        self.upload(photo(40, 30))
        archive = self.sam.get(f"{self.base}/photos.zip")
        self.assertEqual(archive.status_code, 200)
        names = zipfile.ZipFile(io.BytesIO(archive.content)).namelist()
        self.assertEqual(names, [f"recipe-{self.recipe['id']}-1.jpg", f"recipe-{self.recipe['id']}-2.jpg"])

        self.alex.post(f"{self.base}/shopping", json={"text": "2 l Milch"})
        export = self.sam.get(f"{self.base}/export.json")
        self.assertIn("attachment", export.headers["content-disposition"])
        data = export.json()
        self.assertEqual((data["format"], data["household"]["name"]), ("household-export/1", "Test household"))
        self.assertEqual([r["title"] for r in data["recipes"]], ["Shakshuka"])
        self.assertEqual(data["recipes"][0]["ingredients"][3]["amount"], "1/2")
        self.assertEqual([(i["amount"], i["product"]["name"]) for i in data["shopping_list"]], [("2", "Milch")])
        self.assertEqual(len(data["recipes"][0]["photos"]), 2)


if __name__ == "__main__":
    unittest.main()
