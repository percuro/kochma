"""Reading Wikibooks recipe pages and putting the catalogue together."""

import gzip
import json
import tempfile
import unittest
from pathlib import Path

from app.catalog import build, store, wikitext

STRUDEL = """__NOTOC__
{{:Kochbuch/ Navigationsleiste/ Ebenen}}
{{:Kochbuch/_Vorlage/_RezeptBox
|Bild                = Wiener_Apfelstrudel.jpg|miniatur|rechts
|Portionen           = 6 - 8 Portionen<!-- Anzahl -->
|Zubereitungszeit    = ca. 1,5 - 2 h
|Zeit bis Servierung = 3 h
|Vegetarisch         = Ja
}}
'''Apfelstrudel''' ist eine [[w:Mehlspeise|Mehlspeise]] aus Wien.<ref>Quelle</ref>

== Zutaten für den Teig ==
* 250 g [[Kochbuch/ Mehl|Mehl]]
* 1 Prise Salz
* 125 ml lauwarmes Wasser

== Zutaten für die Fülle ==
* 1 kg Äpfel
* 1-2 KL [[Kochbuch/ Zimt|Zimt]]
: oder mehr

==Zubereitung==
* Aus Mehl, Salz und Wasser einen glatten Teig kneten.
* Den Teig 30 Minuten rasten lassen.

=== Fülle ===
# Äpfel schälen und blättrig schneiden.

== Tipps/Anmerkungen ==
* Mit Vanillesoße servieren.

== Weblinks ==
* [https://example.org Ein Link]

''von: [[Benutzer:Jemand|Jemand]]''
[[Kategorie:Kochbuch/ Alle Rezepte|Apfelstrudel]]
[[Kategorie:Kochbuch/ Gebäck und Kuchen]]
"""

OLD_TABLE = """{| width="300px"
!colspan="2"|Überblick
|-----
||Rezeptmenge für:
||6 Personen
|-----
||Zeitbedarf:
||20-30 Minuten
|}

== Zutaten ==
* 1 Dose Mais
* 5 Eier

== Salatsoße ==
* 500 g Mayonnaise
* ½ Becher Sahne

== Zubereitung ==
Die Eier hart kochen und alles in eine Schüssel schichten.

Einen Tag durchziehen lassen.
"""

PANCAKES = """{{recipesummary | category = Pancake recipes | Yield = 12–14 pancakes | servings = 3
| time = 15 minutes | difficulty = 2 | Image = [[Image:Banana on pancake.jpg|300px]]}}
{{recipe}}
== Ingredients ==
* 120 [[Cookbook:Gram|g]] (1 [[Cookbook:Cup|cup]]) [[Cookbook:Flour|wheat flour]]
* {{frac|1|2}} cup milk
* 1 egg

== Procedure ==
# In a large bowl, mix the dry ingredients.
# Stir in milk and egg and fry in a hot pan.

== Notes, tips, and variations ==
* Add blueberries.
"""


class WikitextTests(unittest.TestCase):
    def test_a_german_recipe_with_a_box(self):
        recipe = wikitext.parse(
            {
                "pageid": 7,
                "revid": 99,
                "title": "Kochbuch/ Apfelstrudel",
                "content": STRUDEL,
                "categories": ["Kategorie:Kochbuch/ Alle Rezepte", "Kategorie:Kochbuch/ Gebäck und Kuchen"],
            },
            "de",
        )
        self.assertEqual(recipe["id"], "wb-de-7")
        self.assertEqual(recipe["title"], "Apfelstrudel")
        self.assertEqual(recipe["description"], "Apfelstrudel ist eine Mehlspeise aus Wien.")
        self.assertEqual((recipe["servings"], recipe["prep_minutes"], recipe["cook_minutes"]), (6, 90, 90))
        self.assertEqual(
            recipe["ingredients"],
            [
                {"text": "250 g Mehl", "section": "Teig"},
                {"text": "1 Prise Salz", "section": "Teig"},
                {"text": "125 ml lauwarmes Wasser", "section": "Teig"},
                {"text": "1 kg Äpfel", "section": "Fülle"},
                {"text": "1-2 KL Zimt oder mehr", "section": "Fülle"},
            ],
        )
        self.assertEqual(
            recipe["steps"],
            [
                "Aus Mehl, Salz und Wasser einen glatten Teig kneten.",
                "Den Teig 30 Minuten rasten lassen.",
                "Fülle: Äpfel schälen und blättrig schneiden.",
            ],
        )
        self.assertEqual(recipe["notes"], "Tipps/Anmerkungen\n• Mit Vanillesoße servieren.")
        self.assertEqual(recipe["tags"], ["vegetarisch", "Gebäck und Kuchen"])
        self.assertEqual(recipe["image_name"], "Wiener Apfelstrudel.jpg")
        self.assertEqual(recipe["url"], "https://de.wikibooks.org/wiki/Kochbuch/_Apfelstrudel")
        self.assertEqual(
            recipe["credit_url"], "https://de.wikibooks.org/w/index.php?title=Kochbuch/_Apfelstrudel&action=history"
        )
        self.assertEqual((recipe["license"], recipe["revision"]), ("CC BY-SA 4.0", 99))

    def test_the_old_table_and_an_unusual_heading(self):
        recipe = wikitext.parse({"pageid": 1, "title": "Kochbuch/ Schichtsalat", "content": OLD_TABLE}, "de")
        self.assertEqual((recipe["servings"], recipe["prep_minutes"]), (6, 20))
        self.assertEqual(
            [(line["text"], line["section"]) for line in recipe["ingredients"]],
            [
                ("1 Dose Mais", None),
                ("5 Eier", None),
                ("500 g Mayonnaise", "Salatsoße"),
                ("½ Becher Sahne", "Salatsoße"),
            ],
        )
        self.assertEqual(
            recipe["steps"],
            ["Die Eier hart kochen und alles in eine Schüssel schichten.", "Einen Tag durchziehen lassen."],
        )

    def test_an_english_recipe(self):
        recipe = wikitext.parse(
            {
                "pageid": 5,
                "title": "Cookbook:Pancakes (North American)",
                "content": PANCAKES,
                "categories": ["Category:Pancake recipes", "Category:Vegetarian recipes"],
            },
            "en",
        )
        self.assertEqual(recipe["title"], "Pancakes (North American)")
        self.assertEqual((recipe["servings"], recipe["prep_minutes"]), (3, 15))
        self.assertEqual(
            [line["text"] for line in recipe["ingredients"]], ["120 g (1 cup) wheat flour", "1/2 cup milk", "1 egg"]
        )
        self.assertEqual(len(recipe["steps"]), 2)
        self.assertEqual(recipe["tags"], ["vegetarian", "Pancake"])
        self.assertEqual(recipe["image_name"], "Banana on pancake.jpg")
        self.assertEqual(recipe["url"], "https://en.wikibooks.org/wiki/Cookbook:Pancakes_(North_American)")

    def test_pages_that_are_no_recipe(self):
        for content, reason in (
            ("#WEITERLEITUNG [[Kochbuch/ Strudel]]", "redirect"),
            ("Ein Text über Äpfel.\n\n== Geschichte ==\nLang her.", "no ingredients"),
            ("== Zutaten ==\n* 1 Apfel\n* 1 Birne\n\n== Zubereitung ==\n* Essen.", "no steps"),
        ):
            with self.subTest(reason=reason), self.assertRaises(wikitext.Skip) as caught:
                wikitext.parse({"pageid": 1, "title": "Kochbuch/ X", "content": content}, "de")
            self.assertEqual(str(caught.exception), reason)

    def test_facts(self):
        self.assertEqual(wikitext.minutes("1 hour 20 minutes"), 80)
        self.assertEqual(wikitext.minutes("über Nacht"), None)
        self.assertEqual(wikitext.minutes("2 Tage"), 2880)
        self.assertEqual(wikitext.servings("vier Personen"), 4)
        self.assertEqual(wikitext.servings("12–14 pancakes"), 12)
        self.assertIsNone(wikitext.servings("viele"))


class BuildTests(unittest.TestCase):
    def test_own_recipes_pictures_and_the_index(self):
        with tempfile.TemporaryDirectory() as folder:
            raw, own = Path(folder) / "raw", Path(folder) / "own"
            raw.mkdir()
            own.mkdir()
            page = {"pageid": 7, "revid": 1, "title": "Kochbuch/ Apfelstrudel", "content": STRUDEL}
            (raw / "de.jsonl").write_text(json.dumps(page) + "\n", encoding="utf-8")
            (raw / "images.json").write_text(
                json.dumps(
                    {
                        "Wiener Apfelstrudel.jpg": {
                            "thumb": "https://upload.wikimedia.org/x/800px-Strudel.jpg",
                            "page": "https://commons.wikimedia.org/wiki/File:Wiener_Apfelstrudel.jpg",
                            "license": "CC BY-SA 4.0",
                            "artist": '<a href="//x">Burkhard Mücke</a>',
                        }
                    }
                ),
                encoding="utf-8",
            )
            (own / "palatschinken.toml").write_text(
                'title = "Palatschinken"\nlang = "de"\nservings = 4\n'
                'ingredients = ["# Teig", "250 ml Milch", "2 Eier", "# Zum Füllen", "Marillenmarmelade"]\n'
                'steps = ["Alles verrühren.", "Dünn herausbacken."]\n',
                encoding="utf-8",
            )
            recipes, report = build.collect(raw, own)
            self.assertEqual([recipe["id"] for recipe in recipes], ["own-palatschinken", "wb-de-7"])
            self.assertEqual(report["with_picture"], 1)
            strudel = recipes[1]
            self.assertEqual(strudel["image"]["credit"], "Burkhard Mücke")
            self.assertEqual(strudel["image"]["license"], "CC BY-SA 4.0")
            palatschinken = recipes[0]
            self.assertEqual(palatschinken["license"], "CC0 1.0")
            self.assertFalse(palatschinken["reviewed"])
            self.assertEqual(
                [(line["text"], line["section"]) for line in palatschinken["ingredients"]],
                [("250 ml Milch", "Teig"), ("2 Eier", "Teig"), ("Marillenmarmelade", "Zum Füllen")],
            )

            out = Path(folder) / "catalog.jsonl.gz"
            build.write(recipes, out)
            first = out.read_bytes()
            build.write(recipes, out)
            self.assertEqual(out.read_bytes(), first, "the same input gives the same file")
            self.assertEqual(len(gzip.decompress(first).splitlines()), 2)

            index = Path(folder) / "catalog.sqlite"
            self.assertEqual(store.build(store.read_jsonl(out), index), 2)
            import sqlite3

            db = sqlite3.connect(index)
            hits = db.execute("SELECT rowid FROM search WHERE search MATCH 'apfel*'").fetchall()
            self.assertEqual(len(hits), 1)
            names = {row[0] for row in db.execute("SELECT name_key FROM ingredients")}
            self.assertIn("milch", names)
            self.assertIn("mehl", names)
            groups = dict(db.execute("SELECT name_key, groups FROM ingredients"))
            self.assertEqual(groups["eier"], "eggs")
            db.close()

    def test_translations_take_the_original_s_source_and_licence(self):
        with tempfile.TemporaryDirectory() as folder:
            raw, own, de = Path(folder) / "raw", Path(folder) / "own", Path(folder) / "de"
            raw.mkdir()
            de.mkdir()
            page = {
                "pageid": 9,
                "revid": 42,
                "title": "Cookbook:Porridge",
                "content": PANCAKES,
                "categories": ["Category:Breakfast recipes", "Category:Recipes"],
            }
            (raw / "en.jsonl").write_text(json.dumps(page) + "\n", encoding="utf-8")
            (de / "wb-en-9.toml").write_text(
                'from = "wb-en-9"\nrevision = 41\ntitle = "Haferbrei"\n'
                'ingredients = ["90 g Haferflocken"]\nsteps = ["Köcheln lassen."]\n',
                encoding="utf-8",
            )
            (de / "wb-en-77.toml").write_text(
                'from = "wb-en-77"\ntitle = "x"\ningredients = []\nsteps = []\n', encoding="utf-8"
            )
            recipes, report = build.collect(raw, own, de)
            original, translated = recipes
            self.assertEqual(original["meals"], ["breakfast"])
            self.assertEqual(
                (translated["id"], translated["lang"], translated["translated_from"]), ("wb-en-9-de", "de", "wb-en-9")
            )
            self.assertEqual(translated["meals"], ["breakfast"], "taken from the original when the file says none")
            for key in ("url", "license", "credit", "credit_url", "revision"):
                self.assertEqual(translated[key], original[key])
            self.assertEqual(translated["note"], "Aus dem Englischen übersetzt")
            self.assertEqual(report["translated"]["stale"], ["wb-en-9"], "translated from revision 41, now 42")
            self.assertEqual(report["translated"]["missing"], ["wb-en-77"])
            self.assertIn("translate again", build.report_text(report))

            (de / "wb-en-9.toml").write_text('from = "wb-en-8"\ntitle = "x"\ningredients = []\nsteps = []\n')
            with self.assertRaises(ValueError):
                build.collect(raw, own, de)


class MealTests(unittest.TestCase):
    def test_meals_from_categories_and_titles(self):
        self.assertEqual(wikitext.meals(["Kategorie:Kochbuch/ Gebäck und Kuchen"], "Apfelkuchen"), ["snack"])
        self.assertEqual(
            wikitext.meals(["Category:Breakfast recipes", "Category:Main course recipes"], "Hash"),
            ["breakfast", "main"],
        )
        self.assertEqual(wikitext.meals(["Kategorie:Kochbuch/ Alle Rezepte"], "Apfelmüsli"), ["breakfast"])
        self.assertEqual(wikitext.meals([], "Gulasch"), [])


if __name__ == "__main__":
    unittest.main()
