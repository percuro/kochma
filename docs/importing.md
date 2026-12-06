# Importing recipes

A recipe is added on the recipes page, in one field: **paste a link or a text, or choose a photo**. The app reads the recipe and saves it at once; it opens with a notice on top that says what was unclear and offers **Edit**, **Discard** (deletes it again, without asking) and **Looks right**. Nothing has to be confirmed in a form first. **By hand** opens the empty form: title, ingredients and steps on top, everything else under "More details".

## A link

Paste the address of a recipe page; Enter or **Add** reads it. The server reads the description recipe sites publish for search engines (schema.org/Recipe) and takes the page's photo along. See [Import from a web address](configuration.md#import-from-a-web-address) for what the server does and does not fetch. A site that refuses the server says so; its recipe is [taken over from the browser](configuration.md#taking-a-recipe-over-from-the-browser) with a bookmark or a shortcut, which saves it the same way.

## A photo or a text

With a key for the Anthropic API set up by whoever runs the instance: photographs of a cookbook page or a handwritten card, screenshots of a post, or a pasted text (a link in the text is kept as the source). Several photos chosen together count as one recipe across pages. When a photo or a text holds several recipes, the app asks which to keep, or saves all. The photo a recipe was read from is not kept; add a picture of the dish under Edit. Without a key the field takes links only, and a pasted text opens the form with its first line as the title. See [Recipes from photos and texts](configuration.md#recipes-from-photos-and-texts).

What another app shares into this one (Android's share sheet, the iPhone shortcut) goes the same way: the recipe is saved and opens.

## From other sites

When the operator names sites with `WEB_SOURCES` ([docs/configuration.md](configuration.md#recipes-on-other-sites)), the recipes page gets a second view, **From other sites**, that lists their newest recipes: the title, the site and the date, newest first, with a search in the titles and a chip for each site. **Take over** loads the recipe from its page through the ordinary [import from a web address](configuration.md#import-from-a-web-address) and saves it, as if the address had been pasted into the field; **View on the site** opens the page itself. A recipe the household saved from such an address says so and opens the saved one. **Choose sites** hides a site for the whole household.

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

## From another recipe app

Under **More → Recipes from another app**.

Choose the export file of the other app. It is read **on your device**; only the recipes you choose go to the server, one by one, each with its photo, the way they would be saved from the form. Recipes whose title is in the collection already are listed but not chosen. Stopping halfway and taking them again creates nothing twice. Ingredient lines go through the same reading as typed ones, so units and products are recognised the same way.

| App | Where to find the export | What comes along |
|---|---|---|
| **Paprika** | *Export* in the app (all or chosen recipes): a `.paprikarecipes` file; a single `.paprikarecipe` works too | title, description, portions, times, ingredients, directions, notes, source, categories as tags, photo |
| **Nextcloud Cookbook** | In Nextcloud Files, download the recipe folder (by default *Recipes*) as a zip; each recipe is a folder with `recipe.json` | title, description, portions, times, ingredients, steps (sections as a first line), keywords and category as tags, source, `full.jpg` |
| **Mealie** | *Data Management* → *Recipes*: select the recipes, *Export*, then download the zip from the list of exports there | title, description, portions, times, ingredients with their sections, steps, notes, tags and categories, source, photo |
| **Tandoor** | *Export* → format *Default*: a zip with one zip per recipe | title, description, portions, working and waiting time, ingredients with their headers, steps, keywords as tags, photo |

What the app has no field for is left out: ratings, nutrition, comments, the other app's units and food database. A recipe longer than the app takes (more than 200 ingredients, 100 steps, 20 tags, or a very long text) is shortened and marked so in the list. A file of another kind is refused with a message, and recipes in an export that cannot be read are counted, not guessed at.

## A recipe someone shared

A recipe shared by link from an instance of this app (its address ends in `/s/…`) is a web address like any other: paste it into the field on the recipes page, and the recipe is saved with its first photo. The other way round, a link you share can be imported by any recipe app that reads schema.org recipes from a web address, which most do. See [Recipes shared by a link](configuration.md#recipes-shared-by-a-link).

## A household from another instance

To move a household (to your own server, or from a friend's instance to yours), download its export there under **Household → Export**: the data as `.json` and, if it has photos, `photos.zip`. On the new instance, under **New household** (on the start page, or **Create another household** in the profile), choose **Take over a household from an export** and pick the `.json` file. The app shows what it holds; add `photos.zip` if you have it, then **Create household**.

- The household is new, with you as its admin. Bring the others in with a link afterwards; their old accounts are not part of the file.
- Recipes, products and units (with the food groups said for them), barcodes, the pantry with its journal, the shopping list, the meals and the plan (with what is cooked ahead for which meal) come along. What someone did (cooked, booked, put on the list) is kept under your name.
- People without a login come along with what they avoid.
- Ratings and what members avoid stay behind: they belong to the people, not to the household.
- The photos are read on your device and uploaded one by one, so a big archive is no problem; a broken connection does not add a photo twice. Photos cannot be added later through the import; add them to the recipes by hand if you skipped them.
- Files of 0.5 and later can be imported. A file that refers to something it does not contain is refused, and nothing is created.

## Recipes saved from Wikibooks

Until 0.8.0-rc.8 the app shipped a catalogue of recipes from the cookbooks of Wikibooks. It is gone; what a household saved from it stays. Such a recipe keeps what [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) asks to be named: the page as source, "Wikibooks contributors" with a link to the page's history, the licence, and for a translated one the note that it was translated. A picture from Wikimedia Commons keeps its author, its licence and its page, shown below the photo. The recipe page shows this under the recipe and keeps it when the recipe is changed; the household export carries it along. When you pass on such a recipe, or a changed one, name the source and the licence the same way.
