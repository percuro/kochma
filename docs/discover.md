# Discovering recipes

Under **Recipes → Discover** a household finds recipes it does not have yet: a few thousand from the cookbooks of Wikibooks, in German and English, and the app's own collection. Nothing of the catalogue belongs to the household until it takes a recipe over. Taking over opens the recipe in the ordinary form, to read through and change, and saving makes the ingredient lines the household's own products like any typed recipe.

## For you

The suggestions change every day and differ between households. They weigh:

- **what is in the pantry now**: how many of a recipe's lines are there (salt, pepper, water and oil are not counted). One and many count alike, so "1 Karotte" finds the carrots in the pantry;
- **who eats with you**: a recipe someone is allergic to is not suggested at all; one someone does not like comes further back and says so ([docs/tastes.md](tastes.md)). The catalogue's lines are sorted into food groups the way the household's products are, from the whole line ("Huhn, Lamm oder anderes Fleisch" counts as poultry and meat);
- **the language**: recipes in the household's language come first, the others are marked (EN or DE). A recipe translated for the catalogue stands in for its original: a German household sees the translation, any other the original. The household's language is set when it is made (the language of the interface at the time) and changed by an admin under Household → Settings;
- recipes with a picture and those of the own collection a little.

Both views can be narrowed to **breakfast**, **snacks** or **main dishes**. English recipes say so through their Wikibooks categories; German ones through theirs (bread and rolls count as breakfast, cakes and biscuits as snacks) and a few words of the title (Müsli, Rührei, Omelett …). A recipe taken over keeps what it suits, so the plan offers it for that meal.

A recipe already taken over is no longer suggested; the catalogue links to the saved one. **Not for us** takes a recipe out of the household's suggestions; it can be found by search and suggested again from its page.

## Search

Words of the title, the ingredients and the tags, each also as the start of a word ("apfel" finds "Apfelstrudel"), in all languages or one.

## Other sites

When the operator names sites with `WEB_SOURCES` ([docs/configuration.md](configuration.md#recipes-on-other-sites)), a third view **Other sites** lists their newest recipes: the title, the site and the date, newest first, with a search in the titles and a chip for each site. **Take over** loads the recipe from its page through the ordinary [import from a web address](configuration.md#import-from-a-web-address) and opens the form, as if the address had been pasted; **View on the site** opens the page itself. A recipe the household saved from such an address says so and opens the saved one. **Choose sites** hides a site for the whole household.

| Key | Site | What the server reads | Language |
|---|---|---|---|
| `chefkoch` | chefkoch.de | the feed "Rezept des Tages" (about 24) | German |
| `eatsmarter` | eatsmarter.de | the feed "Rezepte des Tages" (10) | German |
| `essen-und-trinken` | essen-und-trinken.de | the site's feed, recipes only (about 17 of 25) | German |
| `zuckerjagdwurst` | zuckerjagdwurst.com | the sitemap, German recipes only (about 1,050) | German |
| `allrecipes` | allrecipes.com | the publisher's feed, recipes only (about 40 of 50) | English |
| `seriouseats` | seriouseats.com | the publisher's feed, recipes only (about 35 of 50) | English |

**Only links are kept:** the title, the address and the date, which a feed or a sitemap tells anyone. Descriptions, pictures and the recipes themselves stay on the sites; their texts and photos belong to them. The list has no pictures for that reason: the server would have to copy them, or the browser fetch them from the site, which would tell the site who looks. A recipe and its photo come from the site only when someone takes it over, and then belong to the household like any recipe imported from an address; the recipe keeps its address as the source.

**How often:** the server reads a feed every 3 hours and a sitemap once a day, one request per site; it does not ask on behalf of a household or a person. A feed names only its newest recipes, so a link from a feed stays 60 days after the feed last named it, and the list grows into the last weeks of each site. A sitemap names all recipes: what it no longer names goes. A sitemap names no titles; the server makes one from the address ("vegane-sommer-tartelettes" → "Vegane sommer tartelettes") and then reads the right one from the pages, 20 a round, the newest first. When a site cannot be read, its links stay; the administration (Administration → Other sites) shows when each site was last read and how, and reads all of them at once with **Read now**.

**Sites that block servers:** some sites refuse requests from the addresses of hosting providers, whatever the user agent says. Measured on 4 December 2026 from a rented server: chefkoch.de refused everything (feed and pages, 403); allrecipes.com and seriouseats.com sent their feeds but refused the recipe pages, so the list fills but taking over fails; eatsmarter.de, essen-und-trinken.de and zuckerjagdwurst.com answered everything. From a home connection all six answered. The app does not disguise itself to get past such a block. When taking over fails this way, the row says so and leads to taking the recipe over **from the browser**: open it with **View on the site** and hand it to the app with a bookmarklet or an iPhone shortcut ([how](configuration.md#sites-that-refuse-the-server)); the import from a text or a screenshot works too, when the instance has a model. Try a site from your server before naming it: an administration that shows "not reachable" for a site, or the command below, tells.

`python -m app.cli.web_sources fetch <key>` shows what the server would read from a site, without saving anything (`--titles 5` also reads titles from the pages of a sitemap).

## Where the recipes come from, and their licences

| Source | Licence | What is kept with a saved recipe |
|---|---|---|
| [Wikibooks Kochbuch](https://de.wikibooks.org/wiki/Kochbuch) (German, about 590 recipes) and [Wikibooks Cookbook](https://en.wikibooks.org/wiki/Cookbook:Table_of_Contents) (English, about 3,700) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | the page as source, "Wikibooks contributors" with a link to the page's history, the licence |
| Pictures of these recipes, from [Wikimedia Commons](https://commons.wikimedia.org/) | each its own (CC BY, CC BY-SA, CC0, public domain) | the author, the licence and the picture's page, shown below the photo |
| The app's own collection | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | "From the … collection" and the licence |

**Translations:** about 140 English breakfast and snack recipes ship translated into German (`catalog/translations/de/`), with metric amounts and °C. A translation is an adaptation under the same licence: it keeps the original's page, its authors and CC BY-SA 4.0, and adds the note "Aus dem Englischen übersetzt"; the translation itself is CC BY-SA 4.0 too. Taking over either one counts for both.

The recipe page shows this under the recipe and keeps it when the recipe is changed. The household export carries it along, and moving a household keeps the credits of its pictures. When you pass on a recipe from Wikibooks, or a changed one, name the source and the licence the same way; that is what CC BY-SA asks.

The catalogue ships with the image (`backend/app/data/catalog.jsonl.gz`, about 2 MB; in the image a search index of about 16 MB is built from it). Looking for recipes sends nothing to anyone. Pictures are the exception: the server fetches a picture from `upload.wikimedia.org` the first time someone looks at it and keeps it next to the photos (`PHOTOS_DIR/.catalog`); the browser never asks Wikimedia. A household can have 300 pictures fetched per hour.

- `CATALOG=off` hides the catalogue.
- `CATALOG_IMAGES=off` shows it without pictures, so the instance never contacts Wikimedia.

## How the catalogue is made

Wikibooks recipes are wiki text written by many hands. `python -m app.cli.catalog fetch <folder>` downloads them politely through the MediaWiki API (one request at a time, with a pause, a user agent naming the app) together with the licences of their pictures, into a folder outside the repository. `python -m app.cli.catalog build <folder>` reads them: the facts from the recipe template or the old overview table, ingredients and steps from the headings and lists below them ("Zutaten für den Teig" becomes the section "Teig"), tips as notes. A page that has no list of ingredients or no steps is left out rather than guessed at (about 4 % of them); pictures under a licence that does not allow showing them are left out. The same input gives the same file, byte for byte, so a new version of the catalogue shows in the diff as what changed.

Translations are one TOML file per English recipe in `catalog/translations/de/`; the build pairs each with its original and reports translations whose original has changed on Wikibooks since (by its revision) and those whose number of lines or steps differs from it.

The own collection is one TOML file per recipe in `catalog/own/` (see [catalog/README.md](../catalog/README.md)). A recipe is shown only once it is reviewed; `CATALOG_DRAFTS=on` shows the ones not yet reviewed too, for the instance that reviews them.
