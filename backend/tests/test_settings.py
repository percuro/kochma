import unittest

from tests.support import GroupSetupMixin


class ProfileTests(GroupSetupMixin, unittest.TestCase):
    def test_locale_set_and_reset(self):
        self.assertIsNone(self.alex.get("/v1/auth/me").json()["locale"])
        me = self.alex.patch("/v1/auth/me", json={"locale": "en"}).json()
        self.assertEqual(me["locale"], "en")
        # Changing only the name keeps the language
        me = self.alex.patch("/v1/auth/me", json={"display_name": "Alexandra"}).json()
        self.assertEqual((me["display_name"], me["locale"]), ("Alexandra", "en"))
        self.assertIsNone(self.alex.patch("/v1/auth/me", json={"locale": None}).json()["locale"])
        self.assertEqual(self.alex.patch("/v1/auth/me", json={"locale": "fr"}).status_code, 422)


class GroupSettingsTests(GroupSetupMixin, unittest.TestCase):
    def test_timezone_defaults_and_validation(self):
        group = self.alex.get(self.base).json()
        self.assertIsNone(group["timezone"])
        self.assertEqual(group["effective_timezone"], "UTC")
        self.assertEqual(group["today"], "2026-11-24")
        group = self.alex.patch(self.base, json={"timezone": "Europe/Berlin"}).json()
        self.assertEqual((group["timezone"], group["effective_timezone"]), ("Europe/Berlin", "Europe/Berlin"))
        response = self.alex.patch(self.base, json={"timezone": "Mars/Base"})
        self.assertEqual(response.json()["detail"]["code"], "timezone_invalid")
        self.assertIsNone(self.alex.patch(self.base, json={"timezone": None}).json()["timezone"])
        self.assertEqual(self.sam.patch(self.base, json={"timezone": "Europe/Berlin"}).status_code, 403)


if __name__ == "__main__":
    unittest.main()
