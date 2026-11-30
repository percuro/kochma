# Importing recipes

Four ways lead into the recipe collection. Except for the other apps, the result opens in the recipe form to be read through; nothing is saved before that.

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
