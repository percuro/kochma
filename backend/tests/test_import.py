"""Importing a recipe from a web address: what is read from a page, and which addresses are never fetched."""

import json
import unittest
from unittest import mock

import httpx

from app.errors import AppError
from app.services import recipe_import, safe_fetch
from tests.kitchen_support import lines, photo
from tests.support import GroupSetupMixin

RECIPE = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    "name": "Linsen&shy;suppe mit <b>Zitrone</b>",
    "description": "Wärmt &amp; macht satt.<br>Schnell gekocht.",
    "recipeYield": ["4", "4 Portionen"],
    "prepTime": "PT15M",
    "totalTime": "PT1H5M",
    "recipeCategory": "Suppe",
    "keywords": "vegan, Winter,  suppe",
    "image": [{"@type": "ImageObject", "url": "/bilder/suppe.jpg"}],
    "publisher": {"@type": "Organization", "name": "Kochseite"},
    "recipeIngredient": ["250 g rote Linsen", "1 &frac12; l Gemüsebrühe", "1 Zitrone, Saft", ""],
    "recipeInstructions": [
        {
            "@type": "HowToSection",
            "name": "Suppe",
            "itemListElement": [{"@type": "HowToStep", "text": "Linsen waschen."}],
        },
        {"@type": "HowToStep", "text": "<p>20 Minuten kochen.</p>"},
        "Mit Zitrone abschmecken.",
    ],
}


def page(*blocks, head: str = "") -> str:
    scripts = "".join(f'<script type="application/ld+json">{json.dumps(block)}</script>' for block in blocks)
    return f"<!doctype html><html><head><title>x</title>{head}{scripts}</head><body><p>…</p></body></html>"


class ReadPageTests(unittest.TestCase):
    def read(self, body: str, url: str = "https://kochseite.example/rezepte/linsensuppe") -> dict:
        return recipe_import.read_page(body, url)

    def test_a_recipe_block(self):
        draft = self.read(page(RECIPE))
        self.assertEqual(draft["title"], "Linsensuppe mit Zitrone")
        self.assertEqual(draft["description"], "Wärmt & macht satt.\nSchnell gekocht.")
        self.assertEqual((draft["servings"], draft["prep_minutes"], draft["cook_minutes"]), (4, 15, 50))
        self.assertEqual(draft["tags"], ["Suppe", "vegan", "Winter"])
        self.assertEqual(
            [line["text"] for line in draft["ingredients"]],
            ["250 g rote Linsen", "1 ½ l Gemüsebrühe", "1 Zitrone, Saft"],
        )
        self.assertEqual(draft["steps"], ["Linsen waschen.", "20 Minuten kochen.", "Mit Zitrone abschmecken."])
        self.assertEqual(draft["image_url"], "https://kochseite.example/bilder/suppe.jpg")
        self.assertEqual(
            (draft["source_url"], draft["source_name"]), ("https://kochseite.example/rezepte/linsensuppe", "Kochseite")
        )

    def test_the_recipe_inside_a_graph_and_among_other_blocks(self):
        breadcrumbs = {"@type": "BreadcrumbList", "itemListElement": []}
        graph = {
            "@context": "https://schema.org",
            "@graph": [{"@type": "WebSite"}, {**RECIPE, "@type": ["Recipe", "Thing"]}],
        }
        draft = self.read(page(breadcrumbs, graph, head='<meta property="og:site_name" content="Seite">'))
        self.assertEqual(draft["servings"], 4)

    def test_what_sites_get_wrong(self):
        sloppy = {
            "@type": "Recipe",
            "name": "Pfannkuchen",
            "recipeYield": "ergibt 12 Stück",
            "cookTime": "20 Minuten",
            "recipeInstructions": "Teig rühren.\n\nIn der Pfanne backen.",
            "ingredients": ["2 Eier"],
            "image": "javascript:alert(1)",
            "keywords": ["a" * 60, "süß"],
        }
        draft = self.read(page(sloppy, head='<meta property="og:site_name" content="Omas Küche">'))
        self.assertEqual((draft["servings"], draft["cook_minutes"], draft["image_url"]), (12, None, None))
        self.assertEqual(draft["steps"], ["Teig rühren.", "In der Pfanne backen."])
        self.assertEqual((draft["tags"], draft["source_name"]), (["süß"], "Omas Küche"))
        self.assertEqual(draft["ingredients"], [{"text": "2 Eier", "section": None}])

    def test_a_photo_described_elsewhere_on_the_page(self):
        graph = {
            "@graph": [
                {
                    "@type": "ImageObject",
                    "@id": "https://kochseite.example/r#primaryimage",
                    "url": "https://img.example/1.jpg",
                },
                {**RECIPE, "image": {"@id": "https://kochseite.example/r#primaryimage"}},
            ]
        }
        self.assertEqual(self.read(page(graph))["image_url"], "https://img.example/1.jpg")
        unknown = {**RECIPE, "image": {"@id": "https://kochseite.example/r#nothing"}}
        self.assertIsNone(self.read(page(unknown))["image_url"])

    def test_a_recipe_written_as_microdata(self):
        body = """<!doctype html><html><head><title>x</title></head><body>
          <ol><li itemprop="itemListElement" itemscope itemtype="https://schema.org/ListItem">
            <span itemprop="name">Startseite</span></li></ol>
          <article itemscope itemtype="https://schema.org/Recipe">
            <span itemprop="author" itemscope itemtype="https://schema.org/Person">
              <meta itemprop="name" content="LGV"></span>
            <meta itemprop="keywords" content="Huhn, Ofen" />
            <meta itemprop="recipeCategory" content="Hauptspeise" />
            <h1 itemprop="name" class="title"> Huhn mit Paradeisern </h1>
            <meta itemprop="totalTime" content="PT45M"/>
            <div itemscope itemtype="https://schema.org/AggregateRating" itemprop="aggregateRating">
              <meta itemprop="ratingValue" content="3.9" /></div>
            <img itemprop="image" src="/bild/17.jpg">
            <meta itemprop="recipeYield" content="2" />
            <meta itemprop="recipeIngredient" content="4 H&uuml;hnerkeulen" />
            <meta itemprop="recipeIngredient" content="1 Zehe(n) Knoblauch" />
            <span itemprop="recipeIngredient">2 EL <b>Oliven&ouml;l</b></span>
            <div itemprop="recipeInstructions"><ol><li>Zwiebel w&uuml;rfeln.<li>Alles 40 Minuten braten.</ol></div>
            <div class="comment"><span itemprop="creator"><meta itemprop="name" content="meggy47" /></span></div>
          </article></body></html>"""
        draft = self.read(body, "https://kochseite.example/huhn-rezept-1")
        self.assertEqual((draft["title"], draft["servings"], draft["cook_minutes"]), ("Huhn mit Paradeisern", 2, 45))
        self.assertEqual(
            [line["text"] for line in draft["ingredients"]], ["4 Hühnerkeulen", "1 Zehe(n) Knoblauch", "2 EL Olivenöl"]
        )
        self.assertEqual(draft["steps"], ["Zwiebel würfeln.", "Alles 40 Minuten braten."])
        self.assertEqual(draft["image_url"], "https://kochseite.example/bild/17.jpg")
        self.assertEqual(draft["tags"], ["Hauptspeise", "Huhn", "Ofen"])
        # JSON-LD wins where a page has both
        both = page(RECIPE).replace("<body>", "<body>" + body.split("<body>")[1].split("</body>")[0])
        self.assertEqual(self.read(both)["title"], "Linsensuppe mit Zitrone")

    def test_a_list_of_recipes_is_not_a_recipe(self):
        overview = {
            "@type": "Recipe",
            "name": "Schnelles Abendessen: Blitz-Rezepte",
            "image": "https://img.example/1.jpg",
        }
        with self.assertRaises(AppError) as raised:
            self.read(page(overview))
        self.assertEqual(raised.exception.code, "import_no_recipe")
        # Steps alone, or ingredients alone, are enough to work with
        self.assertEqual(self.read(page({**overview, "recipeInstructions": "Kochen."}))["steps"], ["Kochen."])
        self.assertEqual(len(self.read(page({**overview, "recipeIngredient": ["1 Ei"]}))["ingredients"]), 1)

    def test_a_page_without_a_recipe(self):
        for body in (
            "",
            "<html><body>Hallo</body></html>",
            page({"@type": "Article", "name": "x"}),
            page({"@type": "Recipe"}),
        ):
            with self.subTest(body=body[:40]):
                with self.assertRaises(AppError) as raised:
                    self.read(body)
                self.assertEqual(raised.exception.code, "import_no_recipe")
        broken = '<script type="application/ld+json">{"@type": "Recipe", </script>' + page(RECIPE)
        self.assertEqual(self.read(broken)["servings"], 4)


PUBLIC = "93.184.216.34"


def resolver(table: dict[str, list[str]]):
    return lambda host, port: table.get(host, [])


class SafeFetchTests(unittest.TestCase):
    def fetch(self, url: str, handler, hosts: dict[str, list[str]], max_bytes: int = 10_000):
        return safe_fetch.fetch(
            url,
            max_bytes=max_bytes,
            accept="text/html",
            resolver=resolver(hosts),
            transport=httpx.MockTransport(handler),
        )

    def refused(self, url: str, hosts: dict[str, list[str]], code: str = "fetch_refused"):
        def never(request):
            raise AssertionError(f"must not be requested: {request.url}")

        with self.assertRaises(AppError) as raised:
            self.fetch(url, never, hosts)
        self.assertEqual(raised.exception.code, code)

    def test_the_request_goes_to_the_checked_address(self):
        seen = []

        def handler(request: httpx.Request):
            seen.append((str(request.url), request.headers["host"], request.extensions.get("sni_hostname")))
            return httpx.Response(200, text="<html>ok</html>", headers={"content-type": "text/html; charset=utf-8"})

        fetched = self.fetch("https://Recipes.Example/a?b=1", handler, {"recipes.example": [PUBLIC]})
        self.assertEqual(seen, [(f"https://{PUBLIC}/a?b=1", "recipes.example", "recipes.example")])
        self.assertEqual(
            (fetched.body, fetched.content_type, fetched.charset), (b"<html>ok</html>", "text/html", "utf-8")
        )

    def test_addresses_inside_are_never_fetched(self):
        inside = ["127.0.0.1", "10.1.2.3", "192.168.0.10", "172.17.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0"]
        inside += ["::1", "fe80::1", "fd12::1", "::ffff:127.0.0.1"]
        for address in inside:
            with self.subTest(address=address):
                self.refused("https://intern.example/", {"intern.example": [address]})
        # One inside address among public ones is enough
        self.refused("https://mixed.example/", {"mixed.example": [PUBLIC, "10.0.0.1"]})
        for url in ("http://127.0.0.1/", "http://[::1]/", "http://localhost/", "http://2130706433/", "http://0x7f.1/"):
            with self.subTest(url=url):
                hosts = {"127.0.0.1": ["127.0.0.1"], "::1": ["::1"], "localhost": ["127.0.0.1"]}
                hosts |= {"2130706433": ["127.0.0.1"], "0x7f.1": ["127.0.0.1"]}
                self.refused(url, hosts)

    def test_addresses_that_are_not_plain_web_addresses(self):
        hosts = {"recipes.example": [PUBLIC]}
        for url in ("ftp://recipes.example/", "file:///etc/passwd", "https://user:pw@recipes.example/", "gopher://x/"):
            with self.subTest(url=url):
                self.refused(url, hosts)
        self.refused("https://recipes.example:8443/", hosts)
        self.refused("http://recipes.example:22/", hosts)
        self.refused("https://unknown.example/", hosts, code="fetch_failed")
        self.refused("https:///nohost", hosts)

    def test_a_redirect_is_checked_like_the_first_address(self):
        def handler(request: httpx.Request):
            if request.headers["host"] == "recipes.example":
                return httpx.Response(302, headers={"location": "http://router.example/admin"})
            raise AssertionError("the redirect target must not be requested")

        with self.assertRaises(AppError) as raised:
            self.fetch(
                "https://recipes.example/", handler, {"recipes.example": [PUBLIC], "router.example": ["192.168.1.1"]}
            )
        self.assertEqual(raised.exception.code, "fetch_refused")

    def test_redirects_are_followed_to_public_addresses_a_few_times(self):
        def handler(request: httpx.Request):
            if request.url.path == "/final":
                return httpx.Response(200, text="done")
            return httpx.Response(301, headers={"location": "/final"})

        fetched = self.fetch("http://recipes.example/start", handler, {"recipes.example": [PUBLIC]})
        self.assertEqual((fetched.body, fetched.url), (b"done", "http://recipes.example/final"))

        def loop(request: httpx.Request):
            return httpx.Response(302, headers={"location": "/again"})

        with self.assertRaises(AppError) as raised:
            self.fetch("http://recipes.example/", loop, {"recipes.example": [PUBLIC]})
        self.assertEqual(raised.exception.code, "fetch_failed")

    def test_size_status_and_connection_errors(self):
        hosts = {"recipes.example": [PUBLIC]}
        with self.assertRaises(AppError) as raised:
            self.fetch(
                "https://recipes.example/", lambda r: httpx.Response(200, content=b"x" * 2000), hosts, max_bytes=1000
            )
        self.assertEqual(raised.exception.code, "fetch_too_large")
        with self.assertRaises(AppError) as raised:
            self.fetch("https://recipes.example/", lambda r: httpx.Response(403), hosts)
        self.assertEqual((raised.exception.code, raised.exception.status_code), ("fetch_failed", 502))

        def down(request):
            raise httpx.ConnectError("refused")

        with self.assertRaises(AppError) as raised:
            self.fetch("https://recipes.example/", down, hosts)
        self.assertEqual(raised.exception.code, "fetch_failed")

    def test_a_host_the_operator_allows(self):
        seen = []

        def handler(request: httpx.Request):
            seen.append(str(request.url))
            return httpx.Response(200, text="ok")

        with mock.patch.dict("os.environ", {"IMPORT_ALLOWED_HOSTS": "rezepte.lan, other.lan"}):
            self.fetch("http://rezepte.lan:8080/r/1", handler, {"rezepte.lan": ["192.168.1.20"]})
            self.refused("http://nas.lan/", {"nas.lan": ["192.168.1.30"]})
        self.assertEqual(seen, ["http://192.168.1.20:8080/r/1"])


class ImportApiTests(GroupSetupMixin, unittest.TestCase):
    def fetched(self, body: bytes, content_type: str = "text/html", url: str = "https://kochseite.example/linsensuppe"):
        return mock.patch.object(safe_fetch, "fetch", return_value=safe_fetch.Fetched(url, content_type, body, "utf-8"))

    def test_import_fills_a_draft_and_saves_nothing(self):
        with self.fetched(page(RECIPE).encode()) as fetch:
            draft = self.sam.post(f"{self.base}/recipes/import-url", json={"url": "kochseite.example/linsensuppe"})
        self.assertEqual(draft.status_code, 200, draft.text)
        self.assertEqual(fetch.call_args.args[0], "https://kochseite.example/linsensuppe")
        self.assertEqual(self.alex.get(f"{self.base}/recipes").json(), [])
        # The draft is what the form sends back, read through
        data = draft.json()
        image = data.pop("image_url")
        saved = self.sam.post(f"{self.base}/recipes", json=data)
        self.assertEqual(saved.status_code, 201, saved.text)
        self.assertEqual(
            lines(saved.json()),
            [
                ("250", "g", "rote Linsen", None, None),
                ("3/2", "l", "Gemüsebrühe", None, None),
                ("1", None, "Zitrone", "Saft", None),
            ],
        )
        self.assertEqual(saved.json()["source_name"], "Kochseite")

        with self.fetched(photo(1000, 500, "WEBP"), "image/webp") as fetch:
            added = self.sam.post(f"{self.base}/recipes/{saved.json()['id']}/photos/from-url", json={"url": image})
        self.assertEqual(added.status_code, 201, added.text)
        self.assertEqual(fetch.call_args.args[0], "https://kochseite.example/bilder/suppe.jpg")
        self.assertEqual((added.json()["width"], added.json()["height"]), (1000, 500))

    def test_a_page_read_in_the_browser_fetches_nothing(self):
        captured = {"url": "https://kochseite.example/linsensuppe", "html": page(RECIPE)}
        with mock.patch.object(safe_fetch, "fetch") as fetch:
            draft = self.sam.post(f"{self.base}/recipes/import-page", json=captured)
        self.assertEqual(draft.status_code, 200, draft.text)
        fetch.assert_not_called()
        self.assertEqual(
            (draft.json()["title"], draft.json()["source_url"]), ("Linsensuppe mit Zitrone", captured["url"])
        )
        self.assertEqual(draft.json()["image_url"], "https://kochseite.example/bilder/suppe.jpg")
        nothing = self.sam.post(f"{self.base}/recipes/import-page", json={**captured, "html": "<p>x</p>"})
        self.assertEqual((nothing.status_code, nothing.json()["detail"]["code"]), (422, "import_no_recipe"))
        other = self.sam.post(f"{self.base}/recipes/import-page", json={**captured, "url": "javascript:alert(1)"})
        self.assertEqual(other.status_code, 422)

    def test_errors_have_codes_the_interface_translates(self):
        with self.fetched(b"<html>nothing here</html>"):
            none = self.alex.post(f"{self.base}/recipes/import-url", json={"url": "https://example.org/"})
        self.assertEqual((none.status_code, none.json()["detail"]["code"]), (422, "import_no_recipe"))
        # Without the replacement the real check runs: the server's own address is refused
        local = self.alex.post(f"{self.base}/recipes/import-url", json={"url": "http://127.0.0.1:8000/api/health"})
        self.assertEqual((local.status_code, local.json()["detail"]["code"]), (422, "fetch_refused"))
        recipe = self.alex.post(f"{self.base}/recipes", json={"title": "x"}).json()
        with self.fetched(b"<html>not an image</html>"):
            invalid = self.alex.post(
                f"{self.base}/recipes/{recipe['id']}/photos/from-url", json={"url": "https://example.org/a.jpg"}
            )
        self.assertEqual((invalid.status_code, invalid.json()["detail"]["code"]), (422, "photo_invalid"))
        with mock.patch.dict("os.environ", {"URL_IMPORT": "off"}):
            off = self.alex.post(f"{self.base}/recipes/import-url", json={"url": "https://example.org/"})
            self.assertEqual((off.status_code, off.json()["detail"]["code"]), (404, "import_off"))
            self.assertFalse(self.alex.get("/v1/meta").json()["url_import"])
        self.assertTrue(self.alex.get("/v1/meta").json()["url_import"])


if __name__ == "__main__":
    unittest.main()
