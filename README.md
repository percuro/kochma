# kochma

> **kochma** (KOCH-mah): Austrian for "let's cook".

A small, self-hosted web app for a household's kitchen: recipes, a meal plan, a shopping list and a pantry that know about each other. Plan the week from your recipes, get a shopping list that leaves out what is already there, tick things off in the shop without a connection, and let cooking take from the pantry what the recipe used.

> Status: **1.1.0**, the first release. What other apps use (the day at a glance, the shopping list and the calendar feed with a key), the settings, the export of a household and the data volume stay compatible until 2.0; see [Stability](docs/api.md#stability).

## What is there

- **Recipes written the way you would write them down:** one ingredient per line ("200 g flour, sifted"); the app takes the lines apart into amount, unit and product and shows how it understood them. Portions scale exactly: a third of a cup for four is half a cup for six.
- **Adding a recipe in one step:** paste the address of a recipe page into the one field on the recipes page; the recipe is read and saved at once, and changing or discarding it is one tap away. The server reads the page itself; no outside service is involved.
- **Import from other recipe apps:** the export of Paprika, Nextcloud Cookbook, Mealie or Tandoor, read on your device, with photos. See [docs/importing.md](docs/importing.md).
- **From a photo or a text** (optional, with your own key for the Anthropic API): choose a photo of a cookbook page or a handwritten card, screenshots of a post, or paste its caption into the same field. A model transcribes instead of guessing and says what it could not read. Without a key this part is hidden and nothing leaves your server.
- **Cooking mode:** one step at a time in large type on the whole screen, the screen stays on, times in the text become timers, ingredients for the portions you cook to tick off. At the end, say how it was: everyone rates for themselves, and the list finds what the household likes. A line for next time ("less salt") stays with the recipe and is shown before you cook it again.
- **Photos**, stored as files next to the database, without the position data a phone puts into them.
- **A shopping list for the whole household:** sorted by the aisles of your shop (each shop you go to with its own way through them), amounts of the same thing added up, filled from recipes with a tap. What you buy every week goes on it by itself. What you have bought before is one tap away, a copied list goes on it in one step, and the screen stays on in the shop. It keeps working without a connection and catches up afterwards; what someone else ticks appears within seconds; a line changed on two devices is never overwritten silently.
- **A pantry that counts exactly** (switched on when you want it, like costs and nutrition values): what is there, where and until when, in exact amounts. Put the shopping away with a tap, let cooking book out what the recipe used, take stock per shelf, undo any step. Below its minimum a product goes on the shopping list by itself, and each ingredient of a recipe says whether it is there. See it as a list or as tiles with a picture for each product (an emoji from its name, or your own photo). Works without a connection like the list. Scan a barcode to book a pack in: each code is taught once, with a suggestion from Open Food Facts. See [docs/pantry.md](docs/pantry.md).
- **A meal plan that knows the pantry:** a week of recipes, leftovers, something from the pantry (an apple as a snack) and free entries in your own meals of the day (breakfast, two snacks, lunch and dinner to start with, recipes that suit a meal first), moved by dragging or from a sheet. Each planned recipe says what is missing; "what can I cook?" ranks recipes by what is there and uses up what runs out soon; one button puts what the chosen days need on the list, minus the pantry and what is listed already. Cooking from the plan keeps the leftovers to plan for another day. Cook ahead on Sunday for the meals of the week, and freeze the rest. See [docs/meal-plan.md](docs/meal-plan.md).
- **A week in one go:** "Suggest" fills the free meals of the week from your own recipes by fixed rules: nothing someone is allergic to, what runs out soon first, what the pantry covers, what you rated well, what was not on the table for a while. Each recipe says why it is there; swap one, leave a day free, then take the week over. Or repeat an earlier week. With a key for the Anthropic API, a wish in your own words ("light and quick this week") moves recipes forward or out; the rules still plan.
- **Nutrition values without typing:** each recipe says what a portion holds (energy, fat, carbohydrate, fibre, protein, salt), estimated from its ingredients with the German food composition table (BLS 4.0), which the app ships. It names what it could not count. See [docs/nutrition.md](docs/nutrition.md).
- **What it costs:** write down what you paid when you put the shopping away, and a recipe says what a portion costs, the plan what the week costs against your budget, and the list what is still to buy. A week can be suggested cheaply. See [The pantry](docs/pantry.md#prices-and-costs).
- **Who eats with you:** members and people without a login (children), each with what they do not like or are allergic to, by food group (the 14 EU allergens, mushrooms, meat …) or product. Recipes say whom they do not suit, the list filters for "suits everyone", suggestions put such recipes further back, and planning one someone is allergic to asks first. See [docs/tastes.md](docs/tastes.md).
- **Reminders on your phone** (optional, per person): in the morning what runs out, in the evening what to thaw, soak or still buy for tomorrow.
- **Households with roles:** every person has their own login; admins invite others with a one-time link. A person can be in several households. A household moves to another instance with its export.
- **Out of the app:** share a recipe by a link that opens without an account and that any recipe app can import; subscribe to the meal plan in your calendar; print a recipe, the week or the shopping list.
- **Keys for other apps:** Home Assistant shows what is for dinner, a shortcut puts milk on the list; a key can read and write the list, nothing else. See [docs/api.md](docs/api.md).
- **Login through your own provider** (optional): Authelia, Authentik, Pocket ID, Keycloak or any other OpenID Connect provider, next to passwords or instead of them. See [docs/oidc.md](docs/oidc.md).
- **Optional e-mail:** forgot password, confirmed addresses, invitations by mail. Without it, everything works with links.
- **Your data stays yours:** see and log out your devices, download what is stored about your account, or delete it.
- **Instance administration:** accounts, roles, invitation and password-reset links and a security log of logins and account changes, without seeing what a household keeps.
- **German and English**, light and dark, installable on iPhone, Android and desktop.
- **A demo mode** for trying it without an account: one shared login, two sample households, reset every hour. See [A public demo](docs/configuration.md#a-public-demo).
- **Small footprint:** one container, one SQLite file, no external services (Open Food Facts for unknown barcodes, the Anthropic API and the feeds of recipe sites are optional).

## Roadmap

- **1.0:** a stable API and export format, a demo mode, checks with a screen reader
- **1.1:** a week suggested in one go, a note from cooking, "Apfel" and "Äpfel" as one product · several shops with their own order of aisles, and things bought regularly · the plan as a calendar feed, printing, a recipe shared by link · nutrition values from the German food composition table BLS · prices, what a recipe and a week cost, a budget · the pantry as tiles with a picture for each product
- **1.2** (planned): portions per person, the nutrition of a week, what is in season, a shop receipt read into the pantry
- **Later:** ideas and wishes are collected in the issues; nothing is promised yet

## Documentation

- [Self-hosting](docs/self-hosting.md): install, reverse proxy, updates, backup and restore
- [Configuration](docs/configuration.md): all environment variables
- [The pantry](docs/pantry.md): how it counts and books
- [The meal plan](docs/meal-plan.md): the week, what can be cooked, shopping for the plan, leftovers, cooking ahead
- [Who eats with us](docs/tastes.md): dislikes and allergies, food groups
- [Nutrition values](docs/nutrition.md): where they come from, how a recipe is counted, what is left out
- [Importing recipes](docs/importing.md): from a web address, a photo, a text or another recipe app, new recipes of other sites, and a whole household from another instance
- [Keys for other apps](docs/api.md): Home Assistant, iPhone shortcuts
- [Login through your own provider](docs/oidc.md)
- [Development](docs/development.md): running and testing from source
- [Design notes](docs/design.md): why it works the way it does
- [Design language](docs/design-language.md): the look, and the rules behind it
- [Accessibility](docs/accessibility.md)

## Sibling projects

[fahrma](https://github.com/percuro/fahrma), a cost tracker for shared cars, and [pomale](https://github.com/percuro/pomale), a habit tracker, are by the same author: hosted the same way, under the same license, and built with the same [design language](docs/design-language.md) in a different character. kochma started from fahrma's accounts and households. With [vorzimma](https://github.com/percuro/vorzimma), a start page for the household, the everyday things of all of them are done in one place: [how to set up the suite](https://github.com/percuro/vorzimma/blob/main/docs/suite.md).

## License

Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE) with an [addendum](LICENSE-ADDENDUM.md):

- **Free** for personal use and for non-profit organisations, including clubs and associations, also when they host it for their members.
- **Commercial use requires a license**: for example offering it as a paid hosted service or using it inside a company. See [COMMERCIAL.md](COMMERCIAL.md).

Contributions are welcome under the [Contributor License Agreement](CLA.md); see [CONTRIBUTING.md](CONTRIBUTING.md).

The nutrition values come from the Bundeslebensmittelschlüssel (BLS) 4.0 of the Max Rubner-Institut, of which the app ships an extract under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); the license above does not cover it. See [Nutrition values](docs/nutrition.md#where-the-values-come-from).
