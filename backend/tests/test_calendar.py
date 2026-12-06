"""The meal plan as a calendar feed, and the key that opens it and nothing else."""

import logging
import re
import unittest

from fastapi.testclient import TestClient

from app.main import app
from app.services import calendar_service
from app.services.token_service import token_rate_limiter
from app.web import HideKeys
from tests.kitchen_support import SHAKSHUKA
from tests.support import GroupSetupMixin

EXPECTED = r"""BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//{app}//Meal plan//DE
CALSCALE:GREGORIAN
METHOD:PUBLISH
NAME:Essensplan (Test household)
X-WR-CALNAME:Essensplan (Test household)
REFRESH-INTERVAL;VALUE=DURATION:PT1H
X-PUBLISHED-TTL:PT1H
BEGIN:VEVENT
UID:plan-3@{host}
DTSTAMP:<stamp>
SEQUENCE:0
DTSTART;VALUE=DATE:20261110
DTEND;VALUE=DATE:20261111
SUMMARY:Abendessen: Vor zwei Wochen
TRANSP:TRANSPARENT
END:VEVENT
BEGIN:VEVENT
UID:plan-1@{host}
DTSTAMP:<stamp>
SEQUENCE:1
DTSTART;VALUE=DATE:20261124
DTEND;VALUE=DATE:20261125
SUMMARY:Abendessen: Shakshuka
DESCRIPTION:3 Portionen\nmit Brot\; scharf\, bitte
URL:{origin}/g/{gid}/recipes/{recipe}
TRANSP:TRANSPARENT
END:VEVENT
BEGIN:VEVENT
UID:plan-2@{host}
DTSTAMP:<stamp>
SEQUENCE:0
DTSTART;VALUE=DATE:20261125
DTEND;VALUE=DATE:20261126
SUMMARY:Auswärts bei Oma und Opa\, danach ein langer Spaziergang um den Se
 e – mit Jause
TRANSP:TRANSPARENT
END:VEVENT
END:VCALENDAR
"""


class CalendarTest(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        token_rate_limiter.reset()
        self.other_app = TestClient(app)
        self.recipe = self.alex.post(f"{self.base}/recipes", json=SHAKSHUKA).json()
        self.dinner = self.alex.get(f"{self.base}/meal-slots").json()[-1]

    def plan(self, **fields) -> dict:
        response = self.alex.post(f"{self.base}/plan/entries", json=fields)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def key(self, scopes=("calendar",)) -> str:
        created = self.alex.post(
            "/v1/account/tokens", json={"label": "Kalender", "group_id": self.gid, "scopes": list(scopes)}
        )
        self.assertEqual(created.status_code, 201, created.text)
        return created.json()["token"]

    def test_every_meal_is_an_all_day_event(self):
        entry = self.plan(day="2026-11-24", slot_id=self.dinner["id"], kind="recipe", recipe_id=self.recipe["id"])
        changed = self.alex.patch(
            f"{self.base}/plan/entries/{entry['id']}",
            json={"servings": 3, "note": "mit Brot; scharf, bitte", "version": entry["version"]},
        )
        self.assertEqual(changed.status_code, 200, changed.text)
        long_note = "Auswärts bei Oma und Opa, danach ein langer Spaziergang um den See – mit Jause"
        self.plan(day="2026-11-25", kind="note", note=long_note)
        self.plan(day="2026-11-10", slot_id=self.dinner["id"], kind="note", note="Vor zwei Wochen")
        # Outside two weeks back and eight weeks ahead
        self.plan(day="2026-11-09", kind="note", note="Zu lange her")
        self.plan(day="2027-01-20", kind="note", note="Zu weit weg")

        response = self.alex.get(f"{self.base}/plan.ics")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.headers["content-type"], "text/calendar; charset=utf-8")
        body = response.content.decode("utf-8")
        # RFC 5545: lines end with CRLF and have at most 75 octets
        self.assertNotIn("\n", body.replace("\r\n", ""))
        self.assertTrue(all(len(line.encode("utf-8")) <= 75 for line in body.split("\r\n")))
        expected = EXPECTED.format(
            app=calendar_service.config.APP_NAME,
            host=calendar_service.urlsplit(calendar_service.config.get_public_url()).hostname,
            origin=calendar_service.config.get_public_url(),
            gid=self.gid,
            recipe=self.recipe["id"],
        )
        got = re.sub(r"DTSTAMP:\d{8}T\d{6}Z", "DTSTAMP:<stamp>", body.replace("\r\n", "\n"))
        self.assertEqual(got, expected)

    def test_an_empty_plan_is_an_empty_calendar_in_the_households_language(self):
        self.alex.patch(self.base, json={"language": "en"})
        body = self.alex.get(f"{self.base}/plan.ics").text
        self.assertIn("NAME:Meal plan (Test household)", body)
        self.assertNotIn("BEGIN:VEVENT", body)
        self.assertTrue(body.endswith("END:VCALENDAR\r\n"))

    def test_a_calendar_key_in_the_address_opens_the_feed_and_nothing_else(self):
        self.plan(day="2026-11-24", kind="note", note="Suppe")
        key = self.key()
        feed = self.other_app.get(f"{self.base}/plan.ics", params={"key": key})
        self.assertEqual(feed.status_code, 200, feed.text)
        self.assertIn("SUMMARY:Suppe", feed.text)
        # As a header it works too
        self.assertEqual(
            self.other_app.get(f"{self.base}/plan.ics", headers={"Authorization": f"Bearer {key}"}).status_code, 200
        )
        # Nowhere else is a key in the address looked at, and this key opens nothing else
        for path in ("/today", "/plan", "/shopping", "/pantry"):
            in_address = self.other_app.get(f"{self.base}{path}", params={"key": key})
            self.assertEqual((in_address.status_code, in_address.json()["detail"]["code"]), (401, "not_authenticated"))
            as_header = self.other_app.get(f"{self.base}{path}", headers={"Authorization": f"Bearer {key}"})
            self.assertEqual((as_header.status_code, as_header.json()["detail"]["code"]), (403, "token_missing_scope"))

    def test_other_keys_and_wrong_keys_do_not_open_the_feed(self):
        reader = self.key(scopes=("read", "shopping"))
        refused = self.other_app.get(f"{self.base}/plan.ics", params={"key": reader})
        self.assertEqual((refused.status_code, refused.json()["detail"]["code"]), (403, "token_missing_scope"))
        wrong = self.other_app.get(f"{self.base}/plan.ics", params={"key": "ak_wrong"})
        self.assertEqual((wrong.status_code, wrong.json()["detail"]["code"]), (401, "token_invalid"))
        self.assertEqual(self.other_app.get(f"{self.base}/plan.ics").status_code, 401)
        # Another household's feed stays closed
        other = self.alex.post("/v1/groups", json={"name": "Zweiter"}).json()
        elsewhere = self.other_app.get(f"/v1/groups/{other['id']}/plan.ics", params={"key": self.key()})
        self.assertEqual((elsewhere.status_code, elsewhere.json()["detail"]["code"]), (403, "token_other_group"))

    def test_a_revoked_key_closes_the_calendar(self):
        key = self.key()
        token_id = self.alex.get("/v1/account/tokens").json()[0]["id"]
        self.assertEqual(self.alex.delete(f"/v1/account/tokens/{token_id}").status_code, 204)
        self.assertEqual(self.other_app.get(f"{self.base}/plan.ics", params={"key": key}).status_code, 401)

    def test_the_key_stays_out_of_the_access_log(self):
        record = logging.LogRecord(
            "uvicorn.access",
            logging.INFO,
            "",
            0,
            '%s - "%s %s HTTP/%s" %d',
            ("127.0.0.1:1", "GET", "/api/v1/groups/1/plan.ics?key=ak_secret&x=1", "1.1", 200),
            None,
        )
        self.assertTrue(HideKeys().filter(record))
        self.assertEqual(record.getMessage(), '127.0.0.1:1 - "GET /api/v1/groups/1/plan.ics?key=…&x=1 HTTP/1.1" 200')
