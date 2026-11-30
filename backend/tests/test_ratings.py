"""Ratings: one to five stars per person and recipe, their mean in the list, and the order of
"what can I cook?" among recipes the pantry covers equally."""

import unittest

from tests.kitchen_support import SHAKSHUKA
from tests.support import GroupSetupMixin


class RatingTest(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.recipe = self.alex.post(f"{self.base}/recipes", json=SHAKSHUKA).json()
        self.path = f"{self.base}/recipes/{self.recipe['id']}/rating"

    def test_a_new_recipe_has_no_rating(self):
        self.assertEqual(
            (self.recipe["rating"], self.recipe["rating_count"], self.recipe["my_rating"], self.recipe["ratings"]),
            (None, 0, None, []),
        )

    def test_each_person_rates_once_and_sees_the_mean(self):
        self.alex.put(self.path, json={"stars": 5})
        self.alex.put(self.path, json={"stars": 4})  # replaces the first
        answer = self.sam.put(self.path, json={"stars": 3})
        self.assertEqual(answer.status_code, 200, answer.text)
        self.assertEqual(answer.json()["rating"], 3.5)
        self.assertEqual(answer.json()["my_rating"], 3)
        self.assertEqual(
            [(r["name"], r["stars"]) for r in answer.json()["ratings"]],
            [("Alex", 4), ("Sam", 3)],
        )
        recipe = self.alex.get(f"{self.base}/recipes/{self.recipe['id']}").json()
        self.assertEqual((recipe["rating"], recipe["rating_count"], recipe["my_rating"]), (3.5, 2, 4))
        listed = self.sam.get(f"{self.base}/recipes").json()[0]
        self.assertEqual((listed["rating"], listed["rating_count"], listed["my_rating"]), (3.5, 2, 3))

    def test_taking_the_rating_back(self):
        self.alex.put(self.path, json={"stars": 2})
        self.sam.put(self.path, json={"stars": 4})
        answer = self.alex.delete(self.path)
        self.assertEqual(answer.status_code, 200, answer.text)
        self.assertEqual((answer.json()["rating"], answer.json()["my_rating"]), (4.0, None))
        # Twice is fine
        self.assertEqual(self.alex.delete(self.path).status_code, 200)

    def test_stars_outside_one_to_five_are_refused(self):
        for stars in (0, 6, "viele"):
            with self.subTest(stars=stars):
                self.assertEqual(self.alex.put(self.path, json={"stars": stars}).status_code, 422)

    def test_unknown_recipe(self):
        self.assertEqual(self.alex.put(f"{self.base}/recipes/9999/rating", json={"stars": 3}).status_code, 404)

    def test_deleting_the_recipe_deletes_its_ratings(self):
        self.alex.put(self.path, json={"stars": 5})
        self.alex.delete(f"{self.base}/recipes/{self.recipe['id']}")
        self.assertEqual(self.alex.get(f"{self.base}/export.json").json()["ratings"], [])

    def test_the_export_keeps_who_rated_what(self):
        self.alex.put(self.path, json={"stars": 5})
        exported = self.alex.get(f"{self.base}/export.json").json()["ratings"]
        self.assertEqual(exported, [{"recipe_id": self.recipe["id"], "name": "Alex", "stars": 5}])

    def test_a_deleted_account_keeps_its_rating_anonymously(self):
        self.sam.put(self.path, json={"stars": 2})
        deleted = self.sam.request("DELETE", "/v1/account", json={"password": "sicheres-passwort-123"})
        self.assertEqual(deleted.status_code, 204, deleted.text)
        ratings = self.alex.get(f"{self.base}/recipes/{self.recipe['id']}").json()["ratings"]
        self.assertEqual(len(ratings), 1)
        self.assertNotEqual(ratings[0]["name"], "Sam")

    def test_what_can_i_cook_prefers_the_better_rated_among_equals(self):
        other = self.alex.post(f"{self.base}/recipes", json={**SHAKSHUKA, "title": "Zweite Shakshuka"}).json()
        before = [item["recipe"]["id"] for item in self.alex.get(f"{self.base}/plan/suggestions").json()]
        self.assertEqual(before, [self.recipe["id"], other["id"]])
        self.alex.put(f"{self.base}/recipes/{other['id']}/rating", json={"stars": 5})
        self.alex.put(self.path, json={"stars": 2})
        after = self.alex.get(f"{self.base}/plan/suggestions").json()
        self.assertEqual([item["recipe"]["id"] for item in after], [other["id"], self.recipe["id"]])
        self.assertEqual(after[0]["recipe"]["rating"], 5.0)


if __name__ == "__main__":
    unittest.main()
