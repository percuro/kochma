# kochma

> **kochma** (KOCH-mah): Austrian for "let's cook".

A small, self-hosted web app for a household's kitchen: recipes, a meal plan, a shopping list and a pantry that know about each other. Plan the week from your recipes, get a shopping list that leaves out what is already there, tick things off in the shop without a connection, and let cooking take from the pantry what the recipe used.

> Status: **beta.** Recipes, the meal plan, the shopping list, the pantry, reminders and barcodes work, and updates are tested from the first release; see the roadmap for what follows.

## What is there

- **Recipes written the way you would write them down:** one ingredient per line ("200 g flour, sifted"); the app takes the lines apart into amount, unit and product and shows how it understood them. Portions scale exactly: a third of a cup for four is half a cup for six.
- **Discover recipes:** a few thousand recipes from Wikibooks (German and English) and the app's own collection ship with it. Suggestions suit your pantry and whoever eats with you and change every day; search finds the rest, also just breakfast or snacks. About 140 English breakfast and snack recipes come translated into German. Take over only what you choose, with its source and licence. Nothing leaves your server for it (except, optionally, fetching a recipe's picture from Wikimedia Commons). See [docs/discover.md](docs/discover.md).
- **Import from a web address:** paste the address of a recipe page, read the result through, save. The server reads the page itself; no outside service is involved.
- **Import from other recipe apps:** the export of Paprika, Nextcloud Cookbook, Mealie or Tandoor, read on your device, with photos. See [docs/importing.md](docs/importing.md).
- **Import from a photo or a text** (optional, with your own key for the Anthropic API): photograph a cookbook page or a handwritten card, add screenshots of a post or paste its caption, and a model fills in the form for you to check. It transcribes instead of guessing and says what it could not read. Without a key this part is hidden and nothing leaves your server.
- **Cooking mode:** one step at a time in large type, the screen stays on, times in the text become timers, ingredients for the portions you cook to tick off. At the end, say how it was: everyone rates for themselves, and the list finds what the household likes.
- **Photos**, stored as files next to the database, without the position data a phone puts into them.
- **A shopping list for the whole household:** sorted by the aisles of your shop, amounts of the same thing added up, filled from recipes with a tap. It keeps working without a connection and catches up afterwards; what someone else ticks appears within seconds; a line changed on two devices is never overwritten silently.
- **A pantry that counts exactly:** what is there, where and until when, in exact amounts. Put the shopping away with a tap, let cooking book out what the recipe used, take stock per shelf, undo any step. Below its minimum a product goes on the shopping list by itself, and each ingredient of a recipe says whether it is there. Works without a connection like the list. Scan a barcode to book a pack in: each code is taught once, with a suggestion from Open Food Facts. See [docs/pantry.md](docs/pantry.md).
- **A meal plan that knows the pantry:** a week of recipes, leftovers, something from the pantry (an apple as a snack) and free entries in your own meals of the day (breakfast, two snacks, lunch and dinner to start with, recipes that suit a meal first), moved by dragging or from a sheet. Each planned recipe says what is missing; "what can I cook?" ranks recipes by what is there and uses up what runs out soon; one button puts what the chosen days need on the list, minus the pantry and what is listed already. Cooking from the plan keeps the leftovers to plan for another day. Cook ahead on Sunday for the meals of the week, and freeze the rest. See [docs/meal-plan.md](docs/meal-plan.md).
- **Who eats with you:** members and people without a login (children), each with what they do not like or are allergic to, by food group (the 14 EU allergens, mushrooms, meat …) or product. Recipes say whom they do not suit, the list filters for "suits everyone", suggestions put such recipes further back, and planning one someone is allergic to asks first. See [docs/tastes.md](docs/tastes.md).
- **Reminders on your phone** (optional, per person): in the morning what runs out, in the evening what to thaw, soak or still buy for tomorrow.
- **Households with roles:** every person has their own login; admins invite others with a one-time link. A person can be in several households. A household moves to another instance with its export.
- **Keys for other apps:** Home Assistant shows what is for dinner, a shortcut puts milk on the list; a key can read and write the list, nothing else. See [docs/api.md](docs/api.md).
- **Login through your own provider** (optional): Authelia, Authentik, Pocket ID, Keycloak or any other OpenID Connect provider, next to passwords or instead of them. See [docs/oidc.md](docs/oidc.md).
- **Optional e-mail:** forgot password, confirmed addresses, invitations by mail. Without it, everything works with links.
- **Your data stays yours:** see and log out your devices, download what is stored about your account, or delete it.
- **Instance administration:** accounts, roles, invitation and password-reset links and a security log of logins and account changes, without seeing what a household keeps.
- **German and English**, light and dark, installable on iPhone, Android and desktop.
- **Small footprint:** one container, one SQLite file, no external services (Open Food Facts for unknown barcodes, pictures of catalogue recipes from Wikimedia Commons and the Anthropic API are optional).

## Roadmap

- **0.8** discover recipes (Wikibooks and an own collection) and save only what you choose; nutrition per portion from the German nutrient database (BLS); English recipes translated when they are saved
- **1.0** stable API and export formats, a demo instance, checks with screen readers

## Documentation

- [Self-hosting](docs/self-hosting.md): install, reverse proxy, updates, backup and restore
- [Configuration](docs/configuration.md): all environment variables
- [The pantry](docs/pantry.md): how it counts and books
- [The meal plan](docs/meal-plan.md): the week, what can be cooked, shopping for the plan, leftovers, cooking ahead
- [Who eats with us](docs/tastes.md): dislikes and allergies, food groups
- [Discovering recipes](docs/discover.md): suggestions, search, where the recipes come from and their licences
- [Importing recipes](docs/importing.md): from a web address, a photo, a text or another recipe app, and a whole household from another instance
- [Keys for other apps](docs/api.md): Home Assistant, iPhone shortcuts
- [Login through your own provider](docs/oidc.md)
- [Development](docs/development.md): running and testing from source
- [Design notes](docs/design.md): why it works the way it does
- [Design language](docs/design-language.md): the look, and the rules behind it
- [Accessibility](docs/accessibility.md)

## Sibling projects

[fahrma](https://github.com/percuro/fahrma), a cost tracker for shared cars, and [pomale](https://github.com/percuro/pomale), a habit tracker, are by the same author: hosted the same way, under the same license, and built with the same [design language](docs/design-language.md) in a different character. kochma started from fahrma's accounts and households.

## License

The recipe catalogue in `backend/app/data/catalog.jsonl.gz` is not covered by the license below: its recipes from Wikibooks and their German translations in `catalog/translations/` are under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) (Wikibooks contributors, named in each page's history), the own collection in `catalog/own/` under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). See [docs/discover.md](docs/discover.md).

Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE) with an [addendum](LICENSE-ADDENDUM.md):

- **Free** for personal use and for non-profit organisations, including clubs and associations, also when they host it for their members.
- **Commercial use requires a license**: for example offering it as a paid hosted service or using it inside a company. See [COMMERCIAL.md](COMMERCIAL.md).

Contributions are welcome under the [Contributor License Agreement](CLA.md); see [CONTRIBUTING.md](CONTRIBUTING.md).
