"""Barcodes: a household teaches a code once, Open Food Facts suggests what an unknown one is."""

import json
import unittest
from unittest import mock

from app.services import barcode_service, safe_fetch
from tests.support import GroupSetupMixin
from tests.test_accounts import code as error_code

BUTTER = "4000000000105"


class OpenFoodFactsStub:
    """Stands in for safe_fetch.fetch: answers with a product, 'unknown', or fails."""

    def __init__(self, product: dict | None = None, error: Exception | None = None, not_found_status: int = 404):
        self.product = product
        # Open Food Facts answers an unknown code with 404; a mirror might with 200
        self.not_found_status = not_found_status
        self.error = error
        self.calls: list[tuple[str, str]] = []
        self._patch = mock.patch.object(safe_fetch, "fetch", self.fetch)

    def fetch(self, url: str, *, max_bytes: int, accept: str, user_agent: str = "", statuses=(200,), **_):
        self.calls.append((url, user_agent))
        if self.error is not None:
            raise self.error
        answer = 200 if self.product else self.not_found_status
        if answer not in statuses:
            raise safe_fetch._failed(f"status {answer}")
        body = {"status": 1, "product": self.product} if self.product else {"status": 0}
        return safe_fetch.Fetched(url, "application/json", json.dumps(body).encode(), None, answer)

    def __enter__(self):
        self._patch.start()
        return self

    def __exit__(self, *exc):
        self._patch.stop()


class BarcodeTest(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        barcode_service.lookup_limiter.reset()
        self.env_patch = mock.patch.dict("os.environ", {"BARCODE_LOOKUP": ""})
        self.env_patch.start()

    def tearDown(self):
        self.env_patch.stop()
        super().tearDown()

    def get(self, code: str, client=None) -> dict:
        response = (client or self.alex).get(f"{self.base}/barcodes/{code}")
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def teach(self, code: str, **body) -> dict:
        response = self.alex.put(f"{self.base}/barcodes/{code}", json=body)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_check_digit_and_upc(self):
        self.assertEqual(error_code(self.alex.get(f"{self.base}/barcodes/4000000000106"), 422), "barcode_invalid")
        self.assertEqual(self.alex.get(f"{self.base}/barcodes/12345abc").status_code, 422)
        with OpenFoodFactsStub():
            # UPC-A is kept and looked up as EAN-13
            self.assertEqual(self.get("036000291452")["code"], "0036000291452")
            self.assertEqual(self.get("96385074")["code"], "96385074")

    def test_teach_once_then_known_without_asking(self):
        saved = self.teach(BUTTER, name="Butter", pack="250 g")
        self.assertEqual((saved["product"]["name"], saved["amount"], saved["unit"]["name"]), ("Butter", "250", "g"))
        with OpenFoodFactsStub() as stub:
            known = self.get(BUTTER)
        self.assertEqual(stub.calls, [])
        self.assertTrue(known["known"])
        self.assertEqual((known["product"]["id"], known["amount"]), (saved["product"]["id"], "250"))
        # The same product again (by id), a pack counted in pieces
        eggs = self.teach("9001234500008", name="Eier", pack="6")
        self.assertEqual((eggs["amount"], eggs["unit"]), ("6", None))
        again = self.teach("9001234500008", product_id=eggs["product"]["id"], pack="10 Stück")
        self.assertEqual((again["amount"], again["unit"]["name"]), ("10", "Stück"))
        listed = self.alex.get(f"{self.base}/barcodes").json()
        self.assertEqual([row["code"] for row in listed], [BUTTER, "9001234500008"])
        # Without a pack size: the amount is asked when booking
        self.assertEqual(self.teach(BUTTER, name="Butter")["amount"], None)

    def test_refuses_what_is_not_a_pack_or_not_a_product(self):
        response = self.alex.put(f"{self.base}/barcodes/{BUTTER}", json={"name": "Butter", "pack": "ein bisschen"})
        self.assertEqual(error_code(response, 422), "pack_invalid")
        both = self.alex.put(f"{self.base}/barcodes/{BUTTER}", json={"name": "Butter", "product_id": 1})
        self.assertEqual(both.status_code, 422)
        self.assertEqual(self.alex.put(f"{self.base}/barcodes/{BUTTER}", json={}).status_code, 422)
        foreign = self.alex.put(f"{self.base}/barcodes/{BUTTER}", json={"product_id": 9999})
        self.assertEqual(foreign.status_code, 404)

    def test_a_suggestion_from_open_food_facts(self):
        self.alex.post(f"{self.base}/shopping", json={"text": "Vollmilch"})
        product = {
            "product_name": "Whole milk",
            "product_name_de": "Vollmilch",
            "brands": "Ja! Natürlich, Rewe",
            "product_quantity": "1000",
            "product_quantity_unit": "ml",
        }
        with OpenFoodFactsStub(product) as stub:
            found = self.get(BUTTER)
        [(url, agent)] = stub.calls
        self.assertEqual(url.split("?")[0], f"https://world.openfoodfacts.org/api/v2/product/{BUTTER}.json")
        self.assertRegex(agent, r"^\w+/\d+\.\d+\.\d+\S* \(self-hosted\)$")
        self.assertFalse(found["known"])
        self.assertEqual(found["lookup"], "found")
        suggestion = found["suggestion"]
        self.assertEqual(
            (suggestion["name"], suggestion["brand"], suggestion["pack"]), ("Vollmilch", "Ja! Natürlich", "1000 ml")
        )
        # The household has a product of that name already
        self.assertEqual(suggestion["product"]["name"], "Vollmilch")
        # Nothing is kept until the household confirms
        self.assertEqual(self.alex.get(f"{self.base}/barcodes").json(), [])

    def test_unknown_failed_off_and_limited(self):
        with OpenFoodFactsStub():
            self.assertEqual(self.get(BUTTER)["lookup"], "not_found")
        with OpenFoodFactsStub(not_found_status=200):
            self.assertEqual(self.get(BUTTER)["lookup"], "not_found")
        failure = safe_fetch._failed("timeout")
        with OpenFoodFactsStub(error=failure):
            self.assertEqual(self.get(BUTTER)["lookup"], "failed")
        with (
            OpenFoodFactsStub({"product_name": "Butter"}) as stub,
            mock.patch.dict("os.environ", {"BARCODE_LOOKUP": "off"}),
        ):
            self.assertEqual(self.get(BUTTER)["lookup"], "off")
            self.assertFalse(self.alex.get("/v1/meta").json()["barcode_lookup"])
        self.assertEqual(stub.calls, [])
        with OpenFoodFactsStub({"product_name": "Butter"}) as stub:
            for _ in range(barcode_service.lookup_limiter.account_limit):
                self.get(BUTTER)
            self.assertEqual(self.get(BUTTER)["lookup"], "limited")

    def test_a_mirror(self):
        with (
            OpenFoodFactsStub() as stub,
            mock.patch.dict("os.environ", {"BARCODE_LOOKUP_URL": "https://off.example.org/"}),
        ):
            self.get(BUTTER)
        self.assertTrue(stub.calls[0][0].startswith(f"https://off.example.org/api/v2/product/{BUTTER}.json?"))

    def test_each_household_has_its_own_codes(self):
        self.teach(BUTTER, name="Butter", pack="250 g")
        other = self.sam.post("/v1/groups", json={"name": "WG", "language": "de"}).json()
        response = self.sam.get(f"/v1/groups/{other['id']}/barcodes/{BUTTER}")
        self.assertFalse(response.json()["known"])
        self.assertEqual(self.sam.get(f"/v1/groups/{other['id']}/barcodes").json(), [])
        self.assertEqual(self.sam.request("DELETE", f"/v1/groups/{other['id']}/barcodes/{BUTTER}").status_code, 404)

    def test_merge_delete_and_export(self):
        butter = self.teach(BUTTER, name="Butter", pack="250 g")["product"]["id"]
        other = self.teach("9001234500008", name="Teebutter")["product"]["id"]
        merged = self.alex.post(f"{self.base}/products/{other}/merge", json={"into": butter})
        self.assertEqual(merged.status_code, 200, merged.text)
        codes = {row["code"]: row["product"]["id"] for row in self.alex.get(f"{self.base}/barcodes").json()}
        self.assertEqual(codes, {BUTTER: butter, "9001234500008": butter})
        exported = self.alex.get(f"{self.base}/export.json").json()["product_codes"]
        self.assertEqual({row["code"] for row in exported}, {BUTTER, "9001234500008"})
        self.assertEqual(self.alex.request("DELETE", f"{self.base}/products/{butter}").status_code, 204)
        self.assertEqual(self.alex.get(f"{self.base}/barcodes").json(), [])
        self.teach(BUTTER, name="Butter")
        self.assertEqual(self.alex.request("DELETE", f"{self.base}/barcodes/{BUTTER}").status_code, 204)
        self.assertFalse(self.get(BUTTER)["known"])


if __name__ == "__main__":
    unittest.main()
