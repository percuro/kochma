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
