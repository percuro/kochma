# Changelog

## 0.2.0-rc.2 (2026-11-30)

- **Sharing from an iPhone or iPad:** the configuration guide shows how to build the shortcut that puts the app into the share sheet.
- `python -m app.cli.ai_try` reads a photo or a text with the instance's key the way an import does and shows the draft, the tokens and the time, to try a key or compare models.
- A link shared into the app opens the text tab even when the answer arrives before the app knows that reading texts is set up.
- After linking an account with the login provider, the profile shows the result instead of keeping the section folded.

## 0.2.0-rc.1 (2026-11-30)

Recipes from photos and texts.

- **Import from a photo or a text**, read by Claude with a key the operator brings (`ANTHROPIC_API_KEY`): a cookbook page, a handwritten card, screenshots of a post or a pasted caption become a draft in the form. The model transcribes instead of guessing; what it could not read with certainty is listed above the form, and several recipes in one go offer a choice. A photo the recipe was read from can become its picture. Without a key this part is hidden and nothing leaves the instance.
- Settings of the instance: `AI_MODEL`, `AI_EFFORT`, and `AI_IMPORTS_PER_DAY` (30 per household by default). The instance notes the tokens each import used, not its content.
- **Posts on social platforms:** a TikTok link fetches the caption into the text field; for platforms that give a server nothing (Instagram) the app asks for the caption or screenshots and keeps the link as the source.
- **Share target:** installed on Android, the app takes a link or a text from "Share" in other apps (`/share`).
- New table `ai_usage` (migration `0002`).

## 0.1.0-rc.2 (2026-11-30)

The import, tried against real recipe sites.

- Reads recipes that a page describes as microdata (attributes in the page) as well as JSON-LD.
- Finds the photo where a page only refers to it (`"image": {"@id": …}`).
- A page that only lists recipes is no longer taken over as an empty recipe.
- Lines as recipe sites write them: "1 Zwiebel(n)", "1 Zehe/n Knoblauch", "3 Zweig(e) Oregano" lose the optional plural; "a few sprigs", "etwas Öl" have no amount, the word goes to the note.

## 0.1.0-rc.1 (2026-11-30)

The first version with a kitchen in it: recipes and a shared shopping list.

- **Recipes** are written as lines ("200 g flour, sifted", "1 onion, diced", a line ending with a colon is a heading). The server takes them apart into amount, unit, product and note, and the form shows how it understood them and which products are new. Amounts are exact fractions, so portions scale without rounding errors.
- **Units** come from a built-in catalogue in the household's language (German or English); a unit a recipe brings along (cups, ounces) is added on first use.
- **Import from a web address:** reads the recipe a page describes as schema.org/Recipe into the form, with its photo. The fetch is protected against addresses inside the server's own network; `URL_IMPORT=off` turns it off.
- **Cooking mode:** step by step, screen kept on, timers from the times a step mentions, ingredients for the chosen portions. A recipe remembers when it was last cooked.
- **Photos:** up to five per recipe, re-encoded by the server and stored as files in `PHOTOS_DIR` (`/data/photos`). Back them up with the database.
- **Shopping list:** typed lines, amounts of the same product added up, sorted by aisles in an order the household sets; a product remembers its aisle. Works offline through a queue on the device, follows changes of others within seconds, and reports a line changed elsewhere instead of overwriting it.
- **Products** shared by recipes and the list, with merging of two names for the same thing. They are what the pantry will count.
- **Export:** everything a household keeps as one JSON document, the photos as a ZIP.
- The product name has one source, `brand.json`; nothing an installation stores carries it.

The foundation is taken from [fahrma](https://github.com/percuro/fahrma) 0.12.0 and reduced to what every household app needs: accounts, households with roles and one-time invitations, login through an OpenID Connect provider, optional e-mail, Web Push subscriptions, the security log and the audit log, limits per instance, backups. The look "aubergine" is the third character of the design language shared with fahrma and pomale.
