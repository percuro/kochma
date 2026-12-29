"""Reminders by push: in the morning what runs out, in the evening what tomorrow's recipes need.

The test clock's today is Tuesday, 24 November 2026; the household is in Vienna (UTC+1).
"""

import unittest
from datetime import UTC, datetime
from unittest import mock

from app.models.group import Group
from app.models.push import SentNotification
from app.services import notification_service
from tests.test_push import PushMixin

TODAY = "2026-11-24"
TOMORROW = "2026-11-25"


def at(hour: int, minute: int = 0, day: int = 24) -> datetime:
    """A moment on the household's clock in Vienna, as UTC."""
    return datetime(2026, 11, day, hour - 1, minute, tzinfo=UTC)


class ReminderMixin(PushMixin):
    def setUp(self):
        super().setUp()
        with self.db() as db:
            db.get(Group, self.gid).timezone = "Europe/Vienna"
            db.commit()
        self.locations = {item["name"]: item["id"] for item in self.alex.get(f"{self.base}/locations").json()}

    def bought(self, text: str, base: str | None = None, **fields) -> dict:
        response = self.alex.post(f"{base or self.base}/pantry/purchase", json={"text": text, **fields})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def due(self, now: datetime) -> list:
        with self.db() as db:
            return notification_service.run_due(db, now)

    def send(self, now: datetime) -> list[dict]:
        """Run a round and deliver it; the messages alex's device received in it."""
        self.stub.sent.clear()
        with self.db() as db:
            items = notification_service.run_due(db, now)
            if items:
                notification_service.push.deliver(db, items)
        return self.stub.messages(self.alex_device)

    def settings(self, client, **changes) -> None:
        current = client.get("/v1/account/notifications").json()["settings"]
        response = client.put("/v1/account/notifications", json={**current, **changes})
        self.assertEqual(response.status_code, 200, response.text)


class MorningTest(ReminderMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.bought("200 g Spinat", best_before=TODAY)
        self.bought("1 l Milch", best_before=TOMORROW)
        self.bought("250 g Topfen", best_before="2026-11-20")
        self.bought("1 kg Reis", best_before="2026-12-10")

    def test_what_runs_out_today_and_tomorrow(self):
        [message] = self.send(at(9, 30))
        self.assertEqual(message["title"], "Bald aufbrauchen")
        self.assertEqual(message["body"], "Heute: Spinat. Morgen: Milch. Abgelaufen: Topfen.")
        self.assertEqual(message["url"], f"/g/{self.gid}/pantry")
        # Sam too, each once
        self.assertEqual(len(self.stub.messages(self.sam_device)), 1)
        self.assertEqual(self.send(at(9, 31)), [])
        self.assertEqual(self.stub.sent, [])

    def test_only_within_three_hours_of_the_hour_in_the_households_time(self):
        self.assertEqual(self.due(at(8, 59)), [])
        self.assertEqual(self.due(at(12, 0)), [])
        self.assertEqual(len(self.due(at(11, 59))), 2)

    def test_an_hour_of_ones_own_and_switched_off(self):
        self.settings(self.alex, morning_hour=7)
        self.settings(self.sam, expiring=False)
        self.assertEqual(len(self.send(at(7, 5))), 1)
        self.assertEqual(self.stub.messages(self.sam_device), [])
        self.assertEqual(self.send(at(9, 5)), [])
        self.assertEqual(self.stub.sent, [])

    def test_nothing_to_say_is_not_said_and_not_claimed(self):
        for product in self.alex.get(f"{self.base}/pantry").json()["products"]:
            if product["present"]:
                self.alex.post(f"{self.base}/pantry/consume", json={"product_id": product["product"]["id"]})
        self.assertEqual(self.due(at(9)), [])
        # Something that runs out comes in later in the morning: still said
        self.bought("1 Becher Joghurt", best_before=TODAY)
        [message] = self.send(at(10))
        self.assertEqual(message["body"], "Heute: Joghurt.")

    def test_a_late_hour_is_not_sent_twice_over_midnight(self):
        self.settings(self.alex, morning_hour=23)
        self.settings(self.sam, expiring=False)
        self.assertEqual(len(self.send(at(23, 10))), 1)
        self.assertEqual(self.send(at(1, 0, day=25)), [])

    def test_someone_in_two_households_is_told_which(self):
        other = self.alex.post("/v1/groups", json={"name": "Ferienhaus", "language": "de"}).json()
        with self.db() as db:
            db.get(Group, other["id"]).timezone = "Europe/Vienna"
            db.get(Group, other["id"]).uses_pantry = True
            db.commit()
        self.bought("1 Packung Butter", base=f"/v1/groups/{other['id']}", best_before=TODAY)
        messages = self.send(at(9))
        self.assertEqual(
            sorted(m["title"] for m in messages), ["Bald aufbrauchen · Ferienhaus", "Bald aufbrauchen · Test household"]
        )
        # Sam is not in the other household: only the first
        [only] = self.stub.messages(self.sam_device)
        self.assertEqual(only["title"], "Bald aufbrauchen")

    def test_english_and_without_push(self):
        self.subscribe(self.alex, self.alex_device, locale="en")
        with self.db() as db:
            alex = db.get(notification_service.User, self.alex_id)
            alex.locale = None
            db.commit()
        [message] = self.send(at(9))
        self.assertEqual(message["title"], "Use soon")
        self.assertEqual(message["body"], "Today: Spinat. Tomorrow: Milch. Past its date: Topfen.")
        with self.db() as db:
            db.query(SentNotification).delete()
            db.commit()
        with mock.patch.dict("os.environ", {"PUSH": "off"}):
            self.assertEqual(self.due(at(9)), [])


class EveningTest(ReminderMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        recipe = {
            "title": "Gulasch",
            "servings": 4,
            "prep_ahead": "Bohnen einweichen",
            "ingredients": [{"text": "500 g Rindfleisch"}, {"text": "2 Zwiebeln"}, {"text": "Salz"}],
            "steps": [],
        }
        response = self.alex.post(f"{self.base}/recipes", json=recipe)
        self.assertEqual(response.status_code, 201, response.text)
        self.recipe = response.json()
        self.assertEqual(self.recipe["prep_ahead"], "Bohnen einweichen")
        self.beef = self.bought("500 g Rindfleisch", location_id=self.locations["Tiefkühler"])["product_id"]
        # Onions were there and are used up: known to be missing
        onions = self.bought("2 Zwiebeln")["product_id"]
        self.assertEqual(self.alex.post(f"{self.base}/pantry/consume", json={"product_id": onions}).status_code, 200)
        response = self.alex.post(
            f"{self.base}/plan/entries", json={"day": TOMORROW, "kind": "recipe", "recipe_id": self.recipe["id"]}
        )
        self.assertEqual(response.status_code, 201, response.text)
        self.entry = response.json()

    def tomorrow(self) -> list[dict]:
        return self.alex.get(f"{self.base}/plan").json()["tomorrow"]

    def test_thaw_the_own_note_and_what_is_missing(self):
        [plan] = self.tomorrow()
        self.assertEqual(
            (plan["title"], plan["thaw"], plan["prep_ahead"], plan["missing"]),
            ("Gulasch", ["Rindfleisch"], "Bohnen einweichen", ["Zwiebeln"]),
        )
        self.assertEqual(self.send(at(17, 59)), [])
        [message] = self.send(at(18, 10))
        self.assertEqual(message["title"], "Für morgen")
        self.assertEqual(message["body"], "Gulasch: Rindfleisch auftauen; Bohnen einweichen; fehlt: Zwiebeln")
        self.assertEqual(message["url"], f"/g/{self.gid}/plan")
        self.assertEqual(self.send(at(19)), [])

    def test_enough_outside_the_freezer_and_on_the_list(self):
        self.bought("500 g Rindfleisch", location_id=self.locations["Kühlschrank"])
        self.alex.post(f"{self.base}/shopping", json={"text": "2 Zwiebeln"})
        [plan] = self.tomorrow()
        self.assertEqual((plan["thaw"], plan["missing"]), ([], []))
        [message] = self.send(at(18))
        self.assertEqual(message["body"], "Gulasch: Bohnen einweichen")

    def test_settings_choose_the_parts(self):
        self.settings(self.alex, prep=False)
        self.settings(self.sam, prep=False, missing=False)
        [message] = self.send(at(18))
        self.assertEqual(message["body"], "Gulasch: fehlt: Zwiebeln")
        self.assertEqual(self.stub.messages(self.sam_device), [])

    def test_nothing_for_a_cooked_entry_or_a_plain_recipe(self):
        self.alex.post(f"{self.base}/plan/entries/{self.entry['id']}/done", json={"done": True})
        self.assertEqual(self.tomorrow(), [])
        self.assertEqual(self.due(at(18)), [])
        plain = self.alex.post(
            f"{self.base}/recipes", json={"title": "Brot", "ingredients": [{"text": "Wasser"}], "steps": []}
        ).json()
        self.alex.post(f"{self.base}/plan/entries", json={"day": TOMORROW, "kind": "recipe", "recipe_id": plain["id"]})
        self.assertEqual(self.tomorrow(), [])

    def test_only_members_get_it(self):
        other = self.alex.post("/v1/groups", json={"name": "Ferienhaus", "language": "de"}).json()
        self.assertEqual(self.sam.get(f"/v1/groups/{other['id']}/plan").status_code, 404)
        self.send(at(18))
        self.assertEqual(len(self.stub.messages(self.sam_device)), 1)


if __name__ == "__main__":
    unittest.main()
