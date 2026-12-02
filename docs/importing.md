# Importing recipes

Recipes from the catalogue that ships with the app (Wikibooks and the own collection) are found under **Discover**; see [docs/discover.md](discover.md). Four more ways lead into the recipe collection. Except for the other apps, the result opens in the recipe form to be read through; nothing is saved before that.

## From a web address

Paste the address of a recipe page. The server reads the description recipe sites publish for search engines (schema.org/Recipe) and the page's photo. See [Import from a web address](configuration.md#import-from-a-web-address) for what the server does and does not fetch.

## From a photo or a text

With a key for the Anthropic API set up by whoever runs the instance: photographs of a cookbook page or a handwritten card, screenshots of a post, or a pasted text. See [Recipes from photos and texts](configuration.md#recipes-from-photos-and-texts).

## From another recipe app

Choose the export file of the other app. It is read **on your device**; only the recipes you choose go to the server, one by one, each with its photo, the way they would be saved from the form. Recipes whose title is in the collection already are listed but not chosen. Stopping halfway and taking them again creates nothing twice. Ingredient lines go through the same reading as typed ones, so units and products are recognised the same way.

| App | Where to find the export | What comes along |
|---|---|---|
| **Paprika** | *Export* in the app (all or chosen recipes): a `.paprikarecipes` file; a single `.paprikarecipe` works too | title, description, portions, times, ingredients, directions, notes, source, categories as tags, photo |
| **Nextcloud Cookbook** | In Nextcloud Files, download the recipe folder (by default *Recipes*) as a zip; each recipe is a folder with `recipe.json` | title, description, portions, times, ingredients, steps (sections as a first line), keywords and category as tags, source, `full.jpg` |
| **Mealie** | *Data Management* → *Recipes*: select the recipes, *Export*, then download the zip from the list of exports there | title, description, portions, times, ingredients with their sections, steps, notes, tags and categories, source, photo |
| **Tandoor** | *Export* → format *Default*: a zip with one zip per recipe | title, description, portions, working and waiting time, ingredients with their headers, steps, keywords as tags, photo |

What the app has no field for is left out: ratings, nutrition, comments, the other app's units and food database. A recipe longer than the app takes (more than 200 ingredients, 100 steps, 20 tags, or a very long text) is shortened and marked so in the list. A file of another kind is refused with a message, and recipes in an export that cannot be read are counted, not guessed at.

## A household from another instance

To move a household (to your own server, or from a friend's instance to yours), download its export there under **Household → Export**: the data as `.json` and, if it has photos, `photos.zip`. On the new instance, under **New household** (on the start page, or **Create another household** in the profile), choose **Take over a household from an export** and pick the `.json` file. The app shows what it holds; add `photos.zip` if you have it, then **Create household**.

- The household is new, with you as its admin. Bring the others in with a link afterwards; their old accounts are not part of the file.
- Recipes, products and units (with the food groups said for them), barcodes, the pantry with its journal, the shopping list, the meals and the plan (with what is cooked ahead for which meal) come along. What someone did (cooked, booked, put on the list) is kept under your name.
- People without a login come along with what they avoid.
- Ratings and what members avoid stay behind: they belong to the people, not to the household.
- The photos are read on your device and uploaded one by one, so a big archive is no problem; a broken connection does not add a photo twice. Photos cannot be added later through the import; add them to the recipes by hand if you skipped them.
- Files of 0.5 and later can be imported. A file that refers to something it does not contain is refused, and nothing is created.

