import unittest
from datetime import datetime, timedelta
from unittest import mock

from app.config import ConfigError
from app.errors import AppError
from app.models.web import WebFetch, WebLink
from app.services import safe_fetch, web_sources
from tests.support import GroupSetupMixin

NOW = datetime(2026, 12, 4, 8, 0)

# Written for these tests, shaped like what the sites send (no copy of a real feed)
RSS = """<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>Rezepte des Tages</title>
    <item>
      <title>Linsensuppe mit Zitrone</title>
      <link>https://www.kochseite.example/rezepte/123/linsensuppe.html</link>
      <description>&lt;p&gt;Ein langer Text, der nicht gespeichert wird.&lt;/p&gt;</description>
      <pubDate>Thu, 03 Dec 2026 06:00:00 +0100</pubDate>
      <media:content url="https://img.kochseite.example/suppe.jpg"/>
    </item>
    <item>
      <title>Die 10 liebsten Pl&amp;auml;tzchen</title>
      <link>https://www.kochseite.example/magazin/plaetzchen</link>
      <pubDate>Wed, 02 Dec 2026 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Fremdes Rezept</title>
      <link>https://other.example/rezepte/9/fremd.html</link>
    </item>
    <item>
      <title>Kaiserschmarrn &amp;amp; Zwetschkenröster</title>
      <link>https://kochseite.example/rezepte/456/kaiserschmarrn.html#kommentare</link>
      <pubDate>Tue, 01 Dec 2026 12:00:00 +0000</pubDate>
    </item>
  </channel>
</rss>""".encode()

ATOM = b"""<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Neue Rezepte</title>
  <entry>
    <title type="html">Tomaten&lt;b&gt;salat&lt;/b&gt;</title>
    <link rel="alternate" href="https://atom.example/rezepte/tomatensalat"/>
    <link rel="enclosure" href="https://atom.example/tomaten.jpg"/>
    <updated>2026-12-02T09:30:00Z</updated>
  </entry>
</feed>"""


def sitemap(*paths: str) -> bytes:
    urls = "".join(
        f"<url><loc>https://www.vegan.example{path}</loc><lastmod>2026-11-2{i}T12:00:00.000Z</lastmod></url>"
        for i, path in enumerate(paths)
    )
    return (
        f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>'
    ).encode()


def page(title: str) -> bytes:
    return f'<html><head><meta property="og:title" content="{title}"><title>x</title></head></html>'.encode()


class Sites:
    """Answers like the sites would; counts what was asked."""

    def __init__(self, pages: dict[str, bytes]):
        self.pages = pages
        self.asked: list[str] = []

    def __call__(self, url: str, max_bytes: int, accept: str) -> safe_fetch.Fetched:
        self.asked.append(url)
        if url not in self.pages:
            raise AppError(502, "fetch_failed", "The page could not be loaded: status 404")
        body = self.pages[url]
        if len(body) > max_bytes:
            raise AppError(422, "fetch_too_large", "The page is too large")
        return safe_fetch.Fetched(url, "application/xml", body, "utf-8")


KOCH = web_sources.Source(
    "koch", "Kochseite", "https://www.kochseite.example", "de", "feed", "https://feeds.example/koch.xml", r"^/rezepte/"
)
VEGAN = web_sources.Source(
    "vegan",
    "Vegan&Gut",
    "https://www.vegan.example",
    "de",
    "sitemap",
    "https://www.vegan.example/sitemap.xml",
    r"^/de/rezepte/[^/]+$",
)


class ReadingTests(unittest.TestCase):
    def test_a_feed_gives_titles_links_and_dates_of_recipes_on_the_site_only(self):
        kind, found = web_sources.parse(RSS)
        recipes = web_sources.recipes_of(KOCH, found)
        self.assertEqual(kind, "feed")
        self.assertEqual(
            [(r.title, r.url, r.published) for r in recipes],
            [
                (
                    "Linsensuppe mit Zitrone",
                    "https://www.kochseite.example/rezepte/123/linsensuppe.html",
                    datetime(2026, 12, 3, 5, 0),
                ),
                (
                    "Kaiserschmarrn & Zwetschkenröster",
                    "https://kochseite.example/rezepte/456/kaiserschmarrn.html",
                    datetime(2026, 12, 1, 12, 0),
                ),
            ],
        )

    def test_atom(self):
        kind, found = web_sources.parse(ATOM)
        self.assertEqual(
            (kind, found[0].title, found[0].url, found[0].published),
            ("feed", "Tomaten salat", "https://atom.example/rezepte/tomatensalat", datetime(2026, 12, 2, 9, 30)),
        )

    def test_a_sitemap_has_titles_from_the_address(self):
        kind, found = web_sources.parse(sitemap("/de/rezepte/cremiges-pilz-risotto", "/de/magazin/x", "/en/recipes/y"))
        recipes = web_sources.recipes_of(VEGAN, found)
        self.assertEqual(kind, "sitemap")
        self.assertEqual([(r.title, r.from_address) for r in recipes], [("Cremiges pilz risotto", True)])

    def test_what_is_no_feed_is_refused(self):
        for body in (b"<html><body>Hallo</body></html>", b"not xml at all", b"<sitemapindex/>"):
            with self.subTest(body=body), self.assertRaises(web_sources.Unreadable):
                web_sources.parse(body)

    def test_entities_are_not_expanded_without_end(self):
        bomb = b"""<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "aaaaaaaaaa">
        <!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">
        <!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;">
        <!ENTITY e "&d;&d;&d;&d;&d;&d;&d;&d;&d;&d;"><!ENTITY f "&e;&e;&e;&e;&e;&e;&e;&e;&e;&e;">
        <!ENTITY g "&f;&f;&f;&f;&f;&f;&f;&f;&f;&f;"><!ENTITY h "&g;&g;&g;&g;&g;&g;&g;&g;&g;&g;">]>
        <rss><channel><item><title>&h;</title><link>https://x.example/rezepte/1</link></item></channel></rss>"""
        with self.assertRaises(web_sources.Unreadable):
            web_sources.parse(bomb)

    def test_the_title_of_a_page_without_the_sites_name(self):
        self.assertEqual(
            web_sources.page_title(page("Cremiges Pilz-Risotto | Vegan&amp;Gut"), "Vegan&Gut"), "Cremiges Pilz-Risotto"
        )
        self.assertEqual(
            web_sources.page_title(b"<title>Linsen - einfach - Kochseite</title>", "Kochseite"), "Linsen - einfach"
        )
        self.assertIsNone(web_sources.page_title(b"<html></html>", "x"))

    def test_the_recipe_name_comes_first_and_seo_words_go(self):
        described = (
            b'<html><head><title>Stockbrot | Rezept | Einfach</title><script type="application/ld+json">'
            b'{"@type": "Recipe", "name": "Einfaches veganes Stockbrot", "recipeIngredient": ["500 g Mehl"]}'
            b"</script></head></html>"
        )
        self.assertEqual(web_sources.page_title(described, "Vegan&Gut"), "Einfaches veganes Stockbrot")
        self.assertEqual(
            web_sources.page_title(b"<title>Stockbrot | Rezept | Einfach</title>", "Vegan&Gut"), "Stockbrot"
        )

    def test_a_day_without_a_time(self):
        feed = RSS.replace(b"Thu, 03 Dec 2026 06:00:00 +0100", b"Thu, 03 Dec 2026 +0100")
        self.assertEqual(web_sources.parse(feed)[1][0].published, datetime(2026, 12, 3))

    def test_the_setting(self):
        sources = web_sources.parse_setting(" chefkoch, Meine Seite=http://localhost:8768/feed.xml ,")
        self.assertEqual([s.key for s in sources], ["chefkoch", "own-meine-seite"])
        self.assertEqual((sources[1].home, sources[1].kind), ("http://localhost:8768", "auto"))
        for wrong in ("kochbuch", "chefkoch,chefkoch", "Name=ftp://x", "=https://x.example/feed"):
            with self.subTest(wrong=wrong), self.assertRaises(ConfigError):
                web_sources.parse_setting(wrong)


class StoringTests(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.db = self.env.SessionLocal()

    def tearDown(self):
        self.db.close()
        super().tearDown()

    def urls(self, source: str) -> list[str]:
        return sorted(link.url for link in self.db.query(WebLink).filter(WebLink.source == source))

    def test_feed_links_stay_for_a_while_and_a_failure_keeps_them(self):
        outcome = web_sources.refresh_source(self.db, KOCH, NOW, Sites({KOCH.url: RSS}))
        self.assertEqual((outcome.ok, outcome.count), (True, 2))
        self.assertEqual(len(self.urls("koch")), 2)
        # The feed moves on: what it no longer names stays, until LINK_DAYS after it was last named
        later = NOW + timedelta(days=web_sources.LINK_DAYS - 1)
        web_sources.refresh_source(self.db, KOCH, later, Sites({KOCH.url: RSS.replace(b"linsensuppe", b"bohnen")}))
        self.assertEqual(len(self.urls("koch")), 3)
        web_sources.refresh_source(
            self.db,
            KOCH,
            NOW + timedelta(days=web_sources.LINK_DAYS + 1),
            Sites({KOCH.url: RSS.replace(b"linsensuppe", b"bohnen")}),
        )
        self.assertEqual(len(self.urls("koch")), 2)
        self.assertNotIn("https://www.kochseite.example/rezepte/123/linsensuppe.html", self.urls("koch"))
        # The site is down: the links stay, the failure is noted
        failed = web_sources.refresh_source(self.db, KOCH, NOW + timedelta(days=90), Sites({}))
        self.assertEqual((failed.ok, failed.error), (False, "The page could not be loaded: status 404"))
        self.assertEqual(len(self.urls("koch")), 2)
        self.assertFalse(self.db.get(WebFetch, "koch").ok)

    def test_a_document_without_recipes_or_too_large_is_a_failure(self):
        for body in (b"<rss><channel></channel></rss>", b"x" * (web_sources.MAX_DOCUMENT_BYTES + 1)):
            with self.subTest(size=len(body)):
                outcome = web_sources.refresh_source(self.db, KOCH, NOW, Sites({KOCH.url: body}))
                self.assertFalse(outcome.ok)

    def test_a_sitemap_replaces_its_links_and_titles_are_read_from_the_pages(self):
        first = "https://www.vegan.example/de/rezepte/cremiges-pilz-risotto"
        second = "https://www.vegan.example/de/rezepte/gruene-kloesse"
        sites = Sites(
            {
                VEGAN.url: sitemap("/de/rezepte/cremiges-pilz-risotto", "/de/rezepte/gruene-kloesse"),
                second: page("Grüne Klöße mit Rahmwirsing | Vegan&amp;Gut"),
            }
        )
        web_sources.refresh_source(self.db, VEGAN, NOW, sites)
        self.assertEqual(web_sources.check_titles(self.db, VEGAN, sites, limit=5), 2)
        titles = {link.url: (link.title, link.title_checked) for link in self.db.query(WebLink)}
        # The newest first; a page that cannot be read keeps the title from its address
        self.assertEqual(titles[second], ("Grüne Klöße mit Rahmwirsing", True))
        self.assertEqual(titles[first], ("Cremiges pilz risotto", True))
        self.assertEqual(web_sources.check_titles(self.db, VEGAN, sites), 0)
        # Read again, the sitemap does not undo the titles; what it no longer names is gone
        sites.pages[VEGAN.url] = sitemap("/de/rezepte/gruene-kloesse")
        web_sources.refresh_source(self.db, VEGAN, NOW + timedelta(days=1), sites)
        self.assertEqual(
            [(link.url, link.title) for link in self.db.query(WebLink)], [(second, "Grüne Klöße mit Rahmwirsing")]
        )

    def test_a_round_reads_what_is_due(self):
        sites = Sites({KOCH.url: RSS})
        with mock.patch.object(web_sources, "configured", return_value=[KOCH]):
            self.assertEqual(len(web_sources.run_round(self.db, NOW, sites)), 1)
            self.assertEqual(web_sources.run_round(self.db, NOW + timedelta(hours=2), sites), [])
            self.assertEqual(len(web_sources.run_round(self.db, NOW + timedelta(hours=3), sites)), 1)
            self.assertEqual(len(web_sources.run_round(self.db, NOW + timedelta(hours=3), sites, force=True)), 1)
        self.assertEqual(sites.asked, [KOCH.url] * 3)


class HouseholdTests(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        patcher = mock.patch.dict("os.environ", {"WEB_SOURCES": "Kochseite=https://feeds.example/koch.xml"})
        patcher.start()
        self.addCleanup(patcher.stop)
        self.key = "own-kochseite"
        db = self.env.SessionLocal()
        try:
            source = web_sources.configured()[0]
            # The own entry's home is the feed's host; without a pattern every link there counts
            feed = RSS.replace(b"www.kochseite.example", b"feeds.example").replace(
                b"https://kochseite.example", b"https://feeds.example"
            )
            web_sources.refresh_source(db, source, NOW, Sites({source.url: feed}))
        finally:
            db.close()

    def test_the_newest_first_found_by_words_and_marked_when_saved(self):
        self.assertTrue(self.alex.get("/v1/meta").json()["web_sources"])
        page = self.sam.get(f"{self.base}/web/links").json()
        self.assertEqual(
            [link["title"] for link in page["links"]],
            ["Linsensuppe mit Zitrone", "Die 10 liebsten Plätzchen", "Kaiserschmarrn & Zwetschkenröster"],
        )
        self.assertEqual((page["links"][0]["site"], page["more"]), ("Kochseite", False))
        found = self.sam.get(f"{self.base}/web/links", params={"q": "zwetschken"}).json()["links"]
        self.assertEqual([link["title"] for link in found], ["Kaiserschmarrn & Zwetschkenröster"])
        self.assertEqual(self.sam.get(f"{self.base}/web/links", params={"q": "100%"}).json()["links"], [])
        # Taken over (the import keeps the address): the link says where the recipe is now
        recipe = self.alex.post(
            f"{self.base}/recipes",
            json={"title": "Linsensuppe", "source_url": "http://feeds.example/rezepte/123/linsensuppe.html/"},
        ).json()
        saved = self.sam.get(f"{self.base}/web/links").json()["links"]
        self.assertEqual([link["saved_recipe_id"] for link in saved], [recipe["id"], None, None])

    def test_a_household_hides_a_site(self):
        sources = self.sam.get(f"{self.base}/web/sources").json()
        self.assertEqual([(s["key"], s["hidden"], s["links"], s["ok"]) for s in sources], [(self.key, False, 3, True)])
        self.assertEqual(self.sam.put(f"{self.base}/web/sources/{self.key}/hidden").status_code, 204)
        self.assertEqual(self.sam.get(f"{self.base}/web/links").json()["links"], [])
        self.assertTrue(self.alex.get(f"{self.base}/web/sources").json()[0]["hidden"])
        self.assertEqual(self.alex.delete(f"{self.base}/web/sources/{self.key}/hidden").status_code, 204)
        self.assertEqual(len(self.sam.get(f"{self.base}/web/links").json()["links"]), 3)
        self.assertEqual(self.sam.put(f"{self.base}/web/sources/chefkoch/hidden").status_code, 404)
        self.assertEqual(self.sam.get(f"{self.base}/web/links", params={"source": "chefkoch"}).status_code, 404)

    def test_only_an_instance_admin_reads_the_sites_now(self):
        self.assertEqual(self.sam.post("/v1/admin/web-sources/refresh").status_code, 403)
        with mock.patch.object(web_sources, "_fetch", Sites({})):
            outcome = self.alex.post("/v1/admin/web-sources/refresh").json()
        self.assertEqual([(o["source"], o["ok"]) for o in outcome], [(self.key, False)])
        status = self.alex.get("/v1/admin/web-sources").json()
        self.assertEqual((status[0]["links"], status[0]["ok"]), (3, False))

    def test_without_the_import_from_web_addresses_there_are_no_sites(self):
        with mock.patch.dict("os.environ", {"URL_IMPORT": "off"}):
            self.assertFalse(self.alex.get("/v1/meta").json()["web_sources"])
            self.assertEqual(self.alex.get(f"{self.base}/web/links").json()["links"], [])
