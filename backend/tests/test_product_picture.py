"""The picture of a product in the pantry: an emoji from its name, one the household chose, a photo of its own."""

import io
import time
import unittest
import zipfile
from pathlib import Path

from PIL import Image

from app.config import get_photos_dir
from app.services import nutrition_data, photo_store, product_picture
from tests.kitchen_support import photo
from tests.support import GroupSetupMixin


class EmojiListTests(unittest.TestCase):
    def test_every_name_of_the_list_is_a_food_the_app_knows(self):
        """A name that is not the first of a line of the names list would never be found."""
        first = {entry.name for _, _, entry in nutrition_data.read_names()}
        self.assertEqual(sorted(set(product_picture._by_food()) - first), [])

    def test_every_picture_is_an_emoji(self):
        for emoji in set(product_picture._by_food().values()) | {product_picture.LEFTOVERS}:
            self.assertTrue(product_picture.is_emoji(emoji), emoji)

    def test_what_is_text_or_markup_is_no_emoji(self):
        for text in ("", "a", "Ei", "1", " ", "<b>", "🥑 ", "🥑a", "‍", "️", "🥑" * 17):
            self.assertFalse(product_picture.is_emoji(text), repr(text))
        for emoji in ("🥑", "🌶️", "☕", "🧑‍🍳", "🍋‍🟩"):
            self.assertTrue(product_picture.is_emoji(emoji), emoji)


class PictureTests(GroupSetupMixin, unittest.TestCase):
    def bought(self, text: str) -> int:
        answer = self.alex.post(f"{self.base}/pantry/purchase", json={"text": text})
        self.assertEqual(answer.status_code, 200, answer.text)
        return answer.json()["product_id"]

    def picture(self, product_id: int) -> dict:
        return self.alex.get(f"{self.base}/pantry/products/{product_id}").json()["picture"]

    def files(self) -> list[str]:
        return sorted(path.name for path in Path(get_photos_dir()).rglob("*") if path.is_file())

    def upload(self, product_id: int, data: bytes, client=None):
        return (client or self.alex).put(
            f"{self.base}/products/{product_id}/photo", content=data, headers={"Content-Type": "image/jpeg"}
        )

    def test_the_name_gives_the_emoji_in_either_number_and_with_a_plain_word_in_front(self):
        for text, emoji in (
            ("250 g Butter", "🧈"),
            ("2 Avocados", "🥑"),
            ("1 kg Erdäpfel", "🥔"),
            ("3 Zwiebeln", "🧅"),
            ("1 Bund frische Petersilie", "🌿"),
            ("200 g Feta", "🧀"),
        ):
            self.assertEqual(self.picture(self.bought(text)), {"emoji": emoji, "chosen": False, "photo": None}, text)

    def test_a_name_that_is_no_food_of_the_list_or_has_no_honest_emoji_has_none(self):
        # Parts of words do not count ("Butterkeks" is no butter), and there is no emoji for oil or leek
        for text in ("1 Packung Butterkekse", "1 l Rapsöl", "2 Stangen Lauch", "1 Packung Hack (vegan)"):
            self.assertIsNone(self.picture(self.bought(text))["emoji"], text)

    def test_the_whole_pantry_carries_the_pictures(self):
        self.bought("250 g Butter")
        pantry = self.alex.get(f"{self.base}/pantry").json()
        self.assertEqual([p["picture"]["emoji"] for p in pantry["products"]], ["🧈"])

    def test_the_household_chooses_another_emoji_and_goes_back_to_the_name(self):
        biscuits = self.bought("1 Packung Butterkekse")
        answer = self.sam.put(f"{self.base}/products/{biscuits}/picture", json={"emoji": "🍪"})
        self.assertEqual(answer.status_code, 200, answer.text)
        self.assertEqual(answer.json()["picture"], {"emoji": "🍪", "chosen": True, "photo": None})
        butter = self.bought("250 g Butter")
        self.alex.put(f"{self.base}/products/{butter}/picture", json={"emoji": "🧊"})
        self.assertEqual(self.picture(butter)["emoji"], "🧊")
        back = self.alex.put(f"{self.base}/products/{butter}/picture", json={"emoji": None}).json()["picture"]
        self.assertEqual(back, {"emoji": "🧈", "chosen": False, "photo": None})
        # A picture is no booking: a stocktaking under way stays good
        self.assertEqual(self.alex.get(f"{self.base}/pantry/products/{butter}").json()["version"], 1)

    def test_what_is_no_emoji_is_refused(self):
        butter = self.bought("250 g Butter")
        for text in ("Butter", "<img>", "🧈 !", ""):
            answer = self.alex.put(f"{self.base}/products/{butter}/picture", json={"emoji": text})
            self.assertEqual(answer.status_code, 422, text)
        self.assertEqual(self.picture(butter)["emoji"], "🧈")

    def test_an_own_photo_is_stored_served_replaced_and_removed(self):
        butter = self.bought("250 g Butter")
        answer = self.upload(butter, photo(3200, 2400, "PNG"), self.sam)
        self.assertEqual(answer.status_code, 200, answer.text)
        file = answer.json()["picture"]["photo"]
        self.assertEqual(self.files(), sorted([file, file.replace(".jpg", ".s.jpg")]))
        # The emoji stays known beside the photo: it shows while the photo cannot be loaded
        self.assertEqual(self.picture(butter), {"emoji": "🧈", "chosen": False, "photo": file})
        small = self.alex.get(f"{self.base}/photos/{file}?size=small")
        self.assertEqual((small.status_code, small.headers["content-type"]), (200, "image/jpeg"))
        self.assertEqual(Image.open(io.BytesIO(small.content)).size, (480, 360))
        self.assertEqual(self.upload(butter, b"not a photo").status_code, 422)
        self.assertEqual(self.picture(butter)["photo"], file)

        other = self.upload(butter, photo(400, 400)).json()["picture"]["photo"]
        self.assertNotEqual(other, file)
        self.assertEqual(self.files(), sorted([other, other.replace(".jpg", ".s.jpg")]))
        self.assertEqual(self.alex.get(f"{self.base}/photos/{file}").status_code, 404)

        gone = self.alex.delete(f"{self.base}/products/{butter}/photo")
        self.assertEqual((gone.status_code, gone.json()["picture"]["photo"]), (200, None))
        self.assertEqual(self.files(), [])

    def test_the_photo_of_a_product_is_not_swept_away_and_goes_with_the_product(self):
        butter = self.bought("250 g Butter")
        file = self.upload(butter, photo()).json()["picture"]["photo"]
        with self.env.SessionLocal() as db:
            self.assertEqual(photo_store.sweep(db, now=time.time() + 2 * 3600), 0)
        self.assertEqual(len(self.files()), 2)
        # Used up and deleted under "Products and units": the file goes too
        self.alex.post(f"{self.base}/pantry/consume", json={"product_id": butter})
        self.alex.patch(f"{self.base}/products/{butter}", json={"tracked": False})
        deleted = self.alex.delete(f"{self.base}/products/{butter}")
        self.assertEqual(deleted.status_code, 204, deleted.text)
        self.assertEqual(self.files(), [])
        self.assertEqual(self.alex.get(f"{self.base}/photos/{file}").status_code, 404)

    def test_merging_keeps_the_picture_of_the_product_that_stays_or_takes_the_other_one(self):
        cream = self.bought("1 Becher Schlagobers")
        other = self.bought("1 Becher Obers zum Schlagen")
        self.alex.put(f"{self.base}/products/{other}/picture", json={"emoji": "🍦"})
        file = self.upload(other, photo()).json()["picture"]["photo"]
        merged = self.alex.post(f"{self.base}/products/{other}/merge", json={"into": cream})
        self.assertEqual(merged.status_code, 200, merged.text)
        self.assertEqual(self.picture(cream), {"emoji": "🍦", "chosen": True, "photo": file})
        self.assertEqual(len(self.files()), 2)

    def test_the_photos_of_products_are_in_the_zip_and_the_export_says_so(self):
        butter = self.bought("250 g Butter")
        self.bought("1 kg Mehl")
        self.alex.put(f"{self.base}/products/{butter}/picture", json={"emoji": "🧊"})
        self.upload(butter, photo())
        archive = zipfile.ZipFile(io.BytesIO(self.alex.get(f"{self.base}/photos.zip").content))
        self.assertEqual(archive.namelist(), [f"product-{butter}.jpg"])
        products = {p["name"]: p for p in self.alex.get(f"{self.base}/export.json").json()["products"]}
        self.assertEqual((products["Butter"]["emoji"], products["Butter"]["photo"]), ("🧊", True))
        self.assertEqual((products["Mehl"]["emoji"], products["Mehl"]["photo"]), (None, False))
