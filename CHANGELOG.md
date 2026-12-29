# Changelog

From 1.1.0, the first release, the parts that other apps, scripts and operators rely on stay compatible within a major version: the day at a glance, the shopping list and the calendar feed with a key, the form of errors, the settings, the export of a household and the data volume ([Stability](docs/api.md#stability)). A change that breaks one of them waits for the next major version; what is to go away is marked as deprecated first.

## 1.9.0 (2026-12-29)

Tried as 1.9.0-rc.1 in the author's household; since then only the version has changed.

- **One invitation for all apps:** an admin of a household who connects vorzimma can let it invite others into this household. Whoever gets an invitation in vorzimma then comes to a single page here: it says which household it is and what vorzimma may do, makes the account and connects, in one go. Before, that was a link of its own, an account and connecting, one after the other. See [docs/api.md](docs/api.md#inviting-somebody-from-there).
- **An invitation with an account that is there:** opened with the login provider, a link into a household no longer says that this login already belongs to an account; it joins with that account.
- After logging in with the provider, the page that was asked for opens, not always the start page.
- **The same words in all apps of the household,** and one way to share a link, as a QR code too.
- A long press on the app's icon opens the shopping list or the ways to add a recipe (Android and desktop).
- **Start with less:** a new household begins with plan, recipes and the shopping list. Pantry, costs and nutrition values are switched on under *More* when they are wanted. Households that are there keep all three; an admin can switch off what nobody uses. Nothing is deleted by it, and the export stays complete.
- **The shopping list suggests** what the household has bought before: often bought things as soon as the field is in use, matching ones while typing, one tap each.
- **Several things at once:** a pasted list, or one spoken with commas, is shown first and goes on the list as separate items.
- **Calmer in the shop:** from the first tick on the screen stays on, and costs and printing step back.
- **A photo at the item:** "this one", for whoever goes shopping. It belongs to the product and is there the next time too.
- **The app opens where it was used last.** An invitation ends on the shopping list; on a phone with a word on how the app gets onto the home screen.
- When the pantry has everything the week needs, the plan says so in one line instead of a list.
- **Siri and Home Assistant:** a page under *More* leads through it step by step, with the address of the own list to copy.
- Migration 0019 adds the three switches and how often a product was bought (counted from the pantry's journal to start with). Going back to 1.8 is only possible with a backup.
- Fixed: an admin who was removed from a household and came back with a link was an admin again. Now they are an ordinary member, and an admin decides about the rest.
- Fixed: when somebody else logs in on a shared device, the notifications of the person before no longer arrive there.

## 1.8.1 (2026-12-28)

- Fixed: *Connect* said that the household was not found when this device still remembered the account from before the household was made, until the page was loaded again. The same for new keys and calendar links.
- No migration.

## 1.8.0 (2026-12-28)

- **Connected with a tap:** with `VORZIMMA_URL` set, vorzimma, the household's overview, no longer needs a key copied over. It opens kochma, kochma says in words what vorzimma may do and for which household, and after *Connect* it goes back. The connection is listed in the profile under the keys for other apps and can be ended there or in vorzimma.
- **Meals from vorzimma:** connected like this, vorzimma may also plan, swap and cancel meals from the household's recipes and take lines off the shopping list. Changing recipes, the pantry, the household and the account stay closed. Keys made by hand can do what they could before, no more.
- The stable API is unchanged. How connecting works: [docs/api.md](docs/api.md#connecting-vorzimma).
- Fixed: in Safari, a tap on a link that leads out of the app could be undone by the app loading itself again.
- Fixed: a key that was withdrawn but is still in use elsewhere could lock out the valid keys that come from the same address, for a quarter of an hour at a time.
- Updated packages, among them FastAPI 0.168, SQLAlchemy 2.1.10, cryptography 51, Python 3.13.18 in the image, React Query and Vite 8.4. What every page needs is now a file of its own, so an update of the app loads less anew.
- No migration.

## 1.7.0 (2026-12-23)

- **Settings that say what is set:** profile, household, administration and *More* are groups of rows, each with its present state: the language, how many devices are logged in, the weekly budget, when the other sites were last read. A row opens a sheet with that one thing; a choice of a few is saved at once. Everything that could be set before still can.
- **One row per person:** in the household and in the administration, what can be done for someone is in their sheet, no longer as a row of buttons beside every name. Removing and deleting are the last thing in it and say what follows.
- **Addresses for settings:** every sheet has its own (`/profile?open=notifications`), so a reload keeps it and another page can lead there. After confirming with a login provider the same sheet is open again.
- **Fixed:** when the session ended while a dialog was open, the login lay behind it and could not be used. It lies in front now.
- Design language v9.
- The API is unchanged. No migration.

## 1.6.0 (2026-12-21)

- **A new look, light and dark:** design language v8. Panes of glass on the warm white of the cookbook or on dark aubergine, a navigation that floats, rows in groups, sheets that a finger pulls down again. The serif headings, the aubergine and saffron for the one card that matters stay. Light, dark or as the device: in the profile, as before.
- **The plan opens with the next meal:** steam over what is cooked next, with the way into cooking, and the other meals of today below it. It stays on top when another week is shown.
- **Pantry for this week:** what the meals still to come need against the pantry, each line with a level and the words *there*, *not enough* or *missing*, the missing ones first. A button leads to shopping for the plan, which puts them on the list.
- **Recipes as photos:** the list shows them large, side by side, a recipe without one with its first letter; on the page of a recipe the name stands on a pane over the photo.
- **Shopping:** rows in groups by aisle; the whole row ticks a line off.
- **Cooking mode** in larger type, readable from an arm's length and further on a tablet.
- **API:** a line of `POST …/plan/shopping/preview` also says `stock_state` (enough, short, missing, unknown, or nothing for a product the pantry keeps no count of). Only added.
- No migration.

## 1.5.0 (2026-12-21)

- **The meals of several days for other apps:** `GET /api/v1/groups/{id}/days?from=&to=` answers with the planned meals of up to 62 days, past ones too. vorzimma, the household's overview, shows the week and the month with it. A key that may read can read it as well, also one created before; it sees nothing that every member of the household does not see in the app. Only added: earlier answers stay as they were. See [docs/api.md](docs/api.md).
- No migration.

## 1.4.0 (2026-12-20)

- **The day for other apps, also for tomorrow:** `GET /api/v1/groups/{id}/today?date=` answers for tomorrow: its meals, the shopping list, and what runs out by the day after. Any other day is refused (`date_out_of_range`). vorzimma, the household's overview, shows tomorrow in the evening with it.
- **When in the day a meal is:** every meal in that answer says `daytime`: morning, midday or evening, as far as the household's meals tell (a breakfast, the first of several main meals, the others); a snack has none. vorzimma sorts the day with it.
- Only added: keys and answers of earlier versions stay valid. See [docs/api.md](docs/api.md).
- No migration.

## 1.3.0 (2026-12-18)

- **Fixed:** opened with `?via=provider` by someone already signed in, the start page stayed blank: taking the parameter off the address undid the start's redirect. The marks of another app now leave the address before the app starts.
- **The way back to vorzimma:** with `VORZIMMA_URL` set, a tab that vorzimma opened (`from=home` in the address) shows *vorzimma* with an arrow before the word mark, a link to that address. It stays while the tab stays in kochma, also through a login at the provider. Opened on its own, kochma shows no such link, and the address of the link only ever comes from the setting. See [Opened from another app](docs/oidc.md#opened-from-another-app-viaprovider).
- Design language v5.
- No migration.

## 1.2.0 (2026-12-16)

- **Opened from another app, logged in:** with `?via=provider` in the address, kochma starts the login at the provider right away instead of showing its login page, and comes back to the page that was asked for. vorzimma, the household's overview, opens kochma this way. A failed login ends on the login page with its message, once. See [Login through your own provider](docs/oidc.md#opened-from-another-app-viaprovider).
- A login at the provider now always comes back to the page it started from, not to the start page.

## 1.1.0 (2026-12-15)

The first release. Everything below this section led up to it in release candidates on one instance with real data; this is what kochma is now, in short.

- **Recipes** written the way you would write them down, one ingredient per line, taken apart into amount, unit and product; portions scale exactly. A recipe comes from a web address pasted into one field, from another recipe app (Paprika, Nextcloud Cookbook, Mealie, Tandoor), from a page in your browser, or, with your own key for the Anthropic API, from a photo or a text.
- **Cooking mode** on the whole screen, one step at a time with the ingredients it names, timers from the text; at the end everyone rates for themselves and a note waits for next time.
- **A meal plan** with your own meals of the day, leftovers, cooking ahead and freezing; a week suggested from your own recipes by fixed rules, or repeated; what a planned recipe still needs goes on the list with one tap.
- **A shopping list** for the household, sorted by the aisles of each shop you go to, with things bought regularly, working without a connection.
- **A pantry** that counts exactly, books out what cooking used, scans barcodes, and shows itself as a list or as tiles with a picture for each product.
- **Who eats with you**, with dislikes and allergies by food group or product; **nutrition values** from the German food composition table (BLS 4.0); **prices**, what a recipe and a week cost, and a weekly budget.
- **Out of the app:** a recipe shared by a link without an account, the plan as a calendar feed, printing; keys for Home Assistant and shortcuts.
- **For operators:** one container and one SQLite file, login through your own OpenID Connect provider, optional e-mail and push reminders, a demo mode, signed images.

What stays compatible until 2.0 is described in [Stability](docs/api.md#stability): the day at a glance, the shopping list and the calendar feed with a key, the form of errors, the settings, the export of a household and the data volume. Updates are tested from this release on.

Since 1.1.0-rc.9: the end-to-end tests of barcodes and of other sites also run in CI.

## 1.1.0-rc.9 (2026-12-07)

Polish before 1.1.0, and what other apps can rely on from then.

- **Whole amounts without cents:** "€ 90" instead of "€ 90.00"; "€ 1.29" stays as it was. Fields to type an amount still show both digits.
- **Planning for another week shows that week:** whatever is planned or moved to a day outside the week on screen (on a Sunday, "Tomorrow" is next week), the plan turns to that week afterwards, so the new entry is in sight.
- **Moving an entry of the plan** picks the day like adding one does: Today, Tomorrow and the days of the week to tap, "Another day" for a date; the meal is chosen the same way.
- **Pictures in more places:** the small picture of a product (its emoji, its photo or its first letter) now also stands in the pantry list, on the shopping list and in "Products and units". It is not part of the text of a line: copying the shopping list gives the names only.
- **Buttons of a sheet on a phone:** where a sheet keeps "Remove" apart from the rest (an entry of the plan, a product), its buttons no longer squeeze their words on a narrow screen; they wrap, with "Remove" on the right, and "Close" keeps some space to them. Long names in "Products and units" are hyphenated instead of broken anywhere.
- **Cooking:** under a step stand the ingredients it names, with their amounts ("Ingredients for this step"), found by whole words in the singular or the plural. A step that names none shows nothing extra.
- **Food groups:** "Peperoni", "Pfefferoni", "grüne Pepperoni" and "Chili oder Pepperoni" count as chili, no longer as pork ("Pepperoni" on its own stays the sausage); "Oberschale", "Unterschale", "Schulterscherzel" and "Beinscheibe" count as beef.
- **Faster:** exporting a household asks the database twice for all recipes instead of twice for each; the app loads about 20 kB less at the start (sign-in, setup and the sheets of the plan come when they are needed).
- For other apps: **the calendar feed is stable** (`GET …/plan.ics` with a key that has the right `calendar`, also as `?key=`), alongside the day at a glance and the shopping list. The stable part of the API is recorded as of 1.1 (`backend/tests/fixtures/openapi-1.1.json`), and an export of this version is kept as a file every later version must import. Products in `GET …/shopping` and in the products of the kitchen carry their `picture` (optional field, as in the pantry).
- For operators: no new setting, no database migration.

## 1.1.0-rc.8 (2026-12-07)

A review of everything new in 1.1: fixes, and code that no longer did anything taken out.

- **Nutrition values:** "green pepper" and "yellow pepper" were counted as black pepper, "schwarze Bohnen", "rote Bohnen" and "black beans" as white beans. Green and yellow bell peppers now have values of their own, red beans count as kidney beans, black beans as the garden beans they are.
- **The shopping list** asks for the cost of its open lines only when the list changed, no longer every few seconds while it is open.
- **Bought regularly:** what someone set up who has since left the household is still put on the list, now in the name of a member.
- **Prices:** a price field no longer takes more than the server does (100,000.00); before, putting away a whole cart failed on one such line.
- Four errors had no text of their own and showed the English message of the server (an unknown currency, no emoji, an unknown food, an unknown site).
- For other apps: the recipes of the household export no longer carry the address of a shared recipe (a working public link in a file kept anywhere) nor its cook notes (they are in `cook_log` as before). Importing a household keeps to the limits of the app: at most 12 shops, regular purchases every 7, 14 or 28 days. The calendar feed writes `DTSTAMP` as the time the feed was made, as RFC 5545 asks when `METHOD` is present. The internal route `GET …/recipes/{id}/consumption` is gone; cooking works out what it takes in the browser.
- For operators: no new setting, no database migration.

## 1.1.0-rc.7 (2026-12-06)

The pantry at a glance.

- **The pantry as tiles:** a switch "List / Tiles" at the top of the pantry, remembered on each device. A tile shows a product's picture, its name and how much is there; what runs out within a week says so, what is urgent (two days, below its minimum) is marked, and the gauge shows as in the list. The tiles are grouped by place like the list; a tap opens the product.
- **A picture for every product, without loading anything:** an emoji from the product's name (🧈 for "Butter", 🥔 for "Erdäpfel" and "potatoes"; about 180 foods, by whole names in the singular or the plural as everywhere else), otherwise its first letter on a colour of its own. There is no emoji where none is honestly the food (oil, leek, plums).
- **Your own choice:** on a product's page, "Picture": choose another emoji from a palette or type any, or take a photo of your own, which comes before the emoji. Photos are stored like those of recipes (made smaller, without position data).
- For other apps: the household export carries the chosen emoji and whether a product has a photo (`household-export/1`, new optional fields `emoji` and `photo` of a product); `photos.zip` holds such photos as `product-<id>.jpg`, and importing a household brings them along. New routes (`…/products/{id}/picture`, `…/products/{id}/photo`) are internal.
- For operators: no new setting.
- Database migration `0018`.

## 1.1.0-rc.6 (2026-12-06)

Two fixes from trying it on a phone.

- **A date in the pantry says what it is, and can be taken away:** wherever something gets a date (an entry of a product, booking in, putting the shopping away, scanning), "Keeps until" stands in front of the field, and a date that is set has a button to remove it. On an iPhone an empty date field showed nothing at all, and the "Reset" of its picker returns to what the field held when it opened, so a date once set could not be removed.
- When putting the shopping away, the date is the last field of a line, below place and price.
- **The field for a new recipe:** its hint is shorter ("Link or text …") and no longer breaks into a second line that is cut off.

## 1.1.0-rc.5 (2026-12-06)

Prices and a budget. The last of five steps towards 1.1.

- **Prices come from putting the shopping away:** each line has a field for what was paid, to fill or to leave. The price stays with the booking and becomes the product's price, "€ 1.29 for 1 kg". It also works without a connection, like the rest of putting away. On a product's page in the pantry the price can be said by hand, for an amount in any unit that converts, and the journal shows what was paid when.
- **What a portion costs:** the line under a recipe's ingredients now starts with the cost of a portion, as soon as one of its products has a price. Behind it: the cost of the whole recipe, "5 of 6 ingredients with a price", and each ingredient without a price by name with a link to where to give one. Onions bought by the kilo and used by the piece are converted with what an onion typically weighs, as for the nutrition values. Salt to taste, spices and teaspoons of anything are not missed.
- **What the week costs:** the plan says what the recipes of the week cost for the portions planned, against a weekly budget if the household has one, and says when the week is over it.
- **What is still to buy:** under the open lines of the shopping list, what they will cost by the last prices; a line without an amount counts as what was bought last time.
- **A cheap week:** "Suggest" has a switch that puts forward what costs less per portion than the household's recipes usually do; such a recipe says so.
- **Currency and budget** are set with the household (twelve currencies, the euro to start with).
- Costs are only mentioned once a household has said what anything costs. Nothing is looked up anywhere: no offers, no shops' prices.
- The demo households have prices and a budget from the start.
- Fixed: "peppers" in an English recipe counted as the spice for the nutrition values; it is the vegetable now.
- For other apps: the household export carries prices (`household-export/1`, new optional fields `price_cents` and `price_amount` of a product, `price_cents` of a booking, `currency` and `weekly_budget_cents` of the household). New routes (`…/recipes/{id}/cost`, `…/shopping/cost`, `…/products/{id}/price`) and the new fields of the plan are internal.
- For operators: no new setting.
- Database migration `0017`.

## 1.1.0-rc.4 (2026-12-06)

Nutrition values. The fourth of five steps towards 1.1.

- **What a portion holds:** under the ingredients of a recipe, one line: energy, protein, fat and carbohydrate per portion. Behind it the eight values of a food label (with saturates, sugars, fibre and salt). Estimated from the ingredients, never typed in, without a model and without the network.
- **From the German food composition table:** the app ships an extract of the Bundeslebensmittelschlüssel 4.0 (Max Rubner-Institut, CC BY 4.0): 7,140 foods with German and English names. See [Nutrition values](docs/nutrition.md) for the source, the licence and what the extract changes.
- **Most products are a food without doing anything:** about 250 foods a kitchen names ("Zwiebel", "onions", "Schlagobers") are known by name, in the singular and the plural, with what a piece, a bunch or a spoonful of them weighs. For the rest, choose the food once under More → Products and units (search the table), or say that a product counts as nothing. The filter "Without nutrition" lists what is still open.
- **It says what it left out:** "5 of 6 ingredients counted", and each ingredient that could not be counted by name with the reason (no food chosen, no amount, weight of the unit unknown) and a link to where to say it. A product's own conversions ("1 pack = 250 g") come before typical weights.
- The demo recipes show values from the start.
- For other apps: the household export carries the food a household chose for a product (`household-export/1`, new optional fields `nutrition_set` and `nutrition_code`). New routes (`…/recipes/{id}/nutrition`, `…/nutrition/foods`, `…/products/{id}/nutrition`) are internal.
- For operators: no new setting. The image grows by about 0.2 MB.
- Database migration `0016`.

## 1.1.0-rc.3 (2026-12-06)

Out of the app. The third of five steps towards 1.1.

- **The plan in your calendar:** in the profile, under "Keys for other apps", create an address and subscribe to it in the calendar of your phone or computer. Every planned meal is an all-day event ("Abendessen: Gulasch"), two weeks back to eight weeks ahead, with portions, note and a link to the recipe. The address holds a key that opens this feed and nothing else; revoke it in the profile like any key. See [The plan in a calendar](docs/api.md#the-plan-in-a-calendar).
- **Print:** "Print" at the end of a recipe (for the portions chosen), under the week (a table with a line per day) and under the shopping list (what is still to buy, in two columns, with a ring to tick). Black on white in the dark appearance too, without buttons and navigation.
- **Share a recipe by link:** "Share by link" at the end of a recipe gives it an address that shows the recipe and its photos to anyone who has it, without an account; portions can be changed there, and it prints. Notes, ratings, notes from cooking and everything else of the household stay inside. The page carries the recipe as schema.org data, so other recipe apps and other instances import it from the address. Any member takes the link back. `RECIPE_SHARING=off` turns sharing off; a demo never shares. See [Recipes shared by a link](docs/configuration.md#recipes-shared-by-a-link).
- For operators: with a login in front of the app (forward auth), let `/s/` and `/api/v1/shared/` through if shared links are to work for others. The server leaves `?key=` out of its access log; a reverse proxy may log the calendar address.
- For other apps: a new scope `calendar` for keys and `GET …/plan.ics`; both join the stable parts with 1.1.0. The other new routes (`…/recipes/{id}/share`, `/api/v1/shared/…`) are internal.
- Fixed: lists to choose from (a recipe for the plan, ingredients for the shopping list) showed unchosen lines grey and thin since 1.1.0-rc.2.
- Database migration `0015`.

## 1.1.0-rc.2 (2026-12-06)

Shopping the way one really shops. The second of five steps towards 1.1.

- **Several shops:** under More → "Shops and aisles", give each shop you go to a name, put the aisles into the order of its way and untick those it does not have. On the shopping list, tap the shop you stand in: the list follows its way, and what it does not sell stands apart under "Not at …". The choice is kept per device and works without a connection. A product still has one aisle; a household without shops keeps the one order it had.
- **Bought regularly:** on a line of the list, choose "Buy regularly" (every week, every 2 or 4 weeks), or type it under More → "Bought regularly". On its day the line goes on the list by itself, unless the product is waiting there already; a pause holds it back over the holidays. The app looks every ten minutes, in the household's time zone.
- The demo households have two shops and two things bought regularly.
- For other apps: the household export carries `stores` and `staples` (`household-export/1`, new optional fields). New routes (`…/stores`, `…/staples`) are internal. The shopping list with a key is unchanged: it stays in the order it was written, and the aisles decide how it is shown.
- Database migration `0014`.

## 1.1.0-rc.1 (2026-12-06)

The week in one go. The first of five steps towards 1.1; what 1.0 promised stays as it is.

- **Suggest a week:** "Suggest" on the plan proposes a recipe for each free meal of the week shown, for the meals you choose. Fixed rules decide, the same every time: never what someone is allergic to or what is planned already; forward what uses up food that runs out soon, what the pantry covers, what the household rated well, what was not cooked for long and, on working days, what is quick; back what was on the table lately and what somebody does not like. Each recipe says what spoke for it. Swap any of them, leave a day free, then take the week over; nothing is saved before. See [Suggest a week](docs/meal-plan.md#suggest-a-week).
- **A wish in words** (with a key for the Anthropic API): "light and quick this week", "no meat". A model names the recipes the wish asks for and those it speaks against; the rules still plan, and an allergy cannot be overruled. It sees titles, tags, ingredient names, times, ratings and when a recipe was last cooked, no people and no amounts. Under one US cent for a small collection; a wish counts towards `AI_IMPORTS_PER_DAY`. See [A wish for the week](docs/configuration.md#a-wish-for-the-week).
- **Repeat a week:** the recipes of one of the last four weeks on the same weekdays, where the meal is still free.
- **A note from cooking:** at "done", a line for next time. It stays with the recipe, the latest on top, and cooking mode shows it before the first step. Works without a connection like the rest of cooking.
- **One apple, three apples:** a line that names a product of the household in the other number means that product ("3 Äpfel" is the recipe's "Apfel"; German and English endings, with an umlaut where German has one). Lines show the form that suits their amount. Products from before that are such a pair are marked "Twice" under Products and units and merge with one tap. See [The pantry](docs/pantry.md).
- The message of the daily limit speaks of requests to the model instead of recipes read.
- For other apps: recipes and shopping list lines carry `singular` and `plural` in `product` where known (new, optional); the household export carries them and the notes from cooking (`household-export/1`, new optional fields). New routes (`…/plan/proposal`, `…/plan/proposal/repeat`, `…/plan/proposal/wish`, `…/recipes/{id}/cook-notes/{id}`) are internal.
- Database migration `0013`.

## 1.0.0-rc.2 (2026-12-05)

Calmer pages: the same app with less on the screen.

- **The pantry** says how many days are left once a date is a week away ("1 day left", "runs out today"), and a short date before that ("until 25 Dec", "until May 2027"). The gauge appears only where it tells something: against a minimum, or once part of what was bought is used. "No minimum" is no longer repeated on every line.
- **Recipes:** adding is one line, the field and "+". Photos, writing by hand, another app and the browser are behind "Other ways". The explanation shows while typing. A recipe without a photo shows its first letter instead of the same pot on every line.
- **The plan:** the week and "Shop" share one line. The card for today holds every meal of the day, the next one large, and a "+" for today; the week below starts tomorrow (today comes back while an entry is dragged). Each entry names its meal above the title; leftovers say until which weekday they keep and lose the extra "Leftovers" badge.
- **The shopping list:** round ticks, a quiet pencil, and what is in the cart as one line between the open and the done lines.
- The demo's shopping list is sorted by the aisles of the shop.

## 1.0.0-rc.1 (2026-12-05)

The first release candidate of 1.0: what is promised to stay, a demo, and a look at the app through a screen reader.

- **Stable within 1.x:** `GET …/today`, the shopping list with a key (`GET`, `POST`, `PATCH`), `GET /api/health`, keys and their scopes, the form of errors and their codes, the settings of [Configuration](docs/configuration.md), the household export `household-export/1` and the data volume. Tests compare the API with a frozen description of 1.0, the settings with their documentation, and import a complete export of 1.0. The OpenAPI description (`API_DOCS=true`) marks every operation `x-stability: stable` or `internal`.
- **Not frozen:** the week (`…/plan`) and the pantry (`…/pantry`) can still be read with a key, but they answer with what the app's own pages show and may change with the app. Use `…/today` for what has to keep working.
- `kind` of a meal in `…/today` is described as one of `recipe`, `leftovers`, `product` and `note` (it always was one of them).
- **A demo mode** (`DEMO_MODE=on`): one shared account whose login page names it, two sample households in English and German with recipes written for it (CC0), a week planned around today, a pantry, a shopping list and two children without an account; everything starts afresh every full hour. What would spoil the account for the next visitor or show a visitor's pictures to everyone is not offered and refused (password, e-mail, name, keys, push, new or imported households, invitations, photos); push, barcode lookups, e-mail, a provider and the model are off. See [A public demo](docs/configuration.md#a-public-demo).
- **Screen readers:** the marker of folded sections ("▸") is no longer read out, and the recipe list pauses before "not for …". Tests hold what a screen reader gets on the shopping list, while cooking, when planning and in the recipe list; a checklist for VoiceOver on the iPhone is in [Manual checks](docs/manual-checks.md).
- The image tag is `:1`.
- Settings of the removed recipe catalogue (`CATALOG`, `CATALOG_IMAGES`, `CATALOG_DRAFTS`) only bring a warning in the log.

## 0.9.0-rc.2 (2026-12-05)

The recipe page, cooking and planning, tidied.

- **Cooking takes the whole screen:** the app's bars are away, a slim head names the recipe and offers "Stop", and Back and Next stay at the bottom of the screen, in reach of a thumb, however long the step is. The ingredients sit right under the step.
- **Planning:** the days at hand are chips to tap ("Today", "Tomorrow", "Mon 7."), another date is behind "Other day"; the meal is a row of chips instead of a list to open; what is planned (recipe, pantry, leftovers, other) is one switch. "Plan" stays in view at the foot of the sheet instead of under the list of recipes.
- **The recipe page** has two actions on top, Cook and Plan. "To the shopping list" is where the ingredients are. A long list of tags shows the first four and "+n".
- Rows of choices no longer break into a second line; they scroll sideways (tabs of "Products and units" and the administration, the filters of the product list).
- The product list fits a product, its aisle and the pencil into one line on a phone.

## 0.9.0-rc.1 (2026-12-05)

Shorter ways: a recipe is added in one step, and everything else of a household is behind one tab.

- **Adding a recipe:** the recipes page has one field. Paste a link or a text, or choose photos, and the recipe is read and **saved at once**; it opens with a notice that says what was unclear and offers Edit, Discard (deletes it again) and "Looks right". Before, a link took the import page, a tab, the form and saving. "By hand" opens the empty form. Several recipes in one text or photo ask which to keep, or save all.
- **Sharing into the app, the bookmark and the iPhone shortcut** go the same way: the recipe is saved and opens. A post shared with its caption is read from the caption.
- **From other sites:** "Take over" saves the recipe directly.
- **The recipe form is shorter:** title, ingredients, portions and steps; description, times, tags, photos, notes and source are under "More details", open when they hold something. Save stays in reach at the bottom of the screen.
- **A fifth tab, "More":** who eats with the household, meals, products and units, aisles, storage places, stocktaking, importing from another app, members and data, other households, the profile and logging out, one tap each. The profile icon is gone inside a household; the links to settings left the corners of Plan, Shopping and Pantry.
- **The import page** keeps what the field does not do: the export of another recipe app and taking a page over from the browser. Old links to its tabs lead to the field.
- Reading a recipe from a photo no longer offers that photo as the recipe's picture (a page of a book is rarely the dish); add one under Edit.

## 0.8.0-rc.9 (2026-12-05)

Vegan mince is not mince, and the recipe catalogue is gone.

- **Dislikes and allergies read words, not letters.** "Veganes Hack" was marked for people who avoid meat, and so were "Kidneybohnen" (offal), "Fleischtomaten", "minced garlic", "coconut meat" and "Schafskäse" (lamb); "Erdbeeren" counted as alcohol and "pomegranate" as milk. The rules that sort a product into food groups are rebuilt: a name that says vegan, vegetarian, plant-based, meatless or substitute is never meat or fish (a vegan one neither milk nor eggs), seasonings are not what they are for, and "this or that" is sorted part by part. They are checked against a list of about a thousand names with the groups each must have. Products a household sorted by hand keep their groups; everything else changes at once, without anything to do.
- **Someone who avoids a product is not shown its substitute:** avoiding "Hackfleisch" no longer marks "veganes Hackfleisch".
- **A recipe says why, and a wrong guess is put right with a tap:** "Flo does not like: Rinderhack (meat)". Tapping the product opens "counts as" with its food groups; changing them holds for every recipe of the household.
- **"150 g Sojagranulat oder 500 g veganes Hack":** something else to take instead, with an amount of its own, becomes a note of the line, so the product is the first one. "Butter oder Margarine" stays one name. For lines saved from now on.
- **The recipe catalogue is removed:** the recipes from Wikibooks, their translations, the suggestions, the search and "not for us" (`CATALOG`, `CATALOG_IMAGES` and `CATALOG_DRAFTS` no longer mean anything; the image is about 19 MB smaller and the server no longer contacts Wikimedia). Recipes a household saved from it stay, with their source, authors and licence as CC BY-SA asks.
- **From other sites** moved onto the recipes page, as its second view ("Our recipes · From other sites"), where the operator named sites with `WEB_SOURCES`. Old links to Discover lead there.
- The API's taste conflicts (`tastes` of a recipe) carry `details`: for each product the avoided food groups it counts as and the avoided products it is taken for. `items` is unchanged.

## 0.8.0-rc.8 (2026-12-04)

Brighter and friendlier.

- **Colours (design language v2):** a bright warm white instead of cream, white cards, softer borders and corners, a slightly lighter aubergine. Today's card on the plan is saffron with an aubergine button. The dark scheme is lifted off black.
- **Light or dark on this device:** Profile → Appearance: like the device, light or dark. It applies at once and is kept in this browser only.
- **Recipes without a photo** have a tile in a colour of their own (saffron, herb, aubergine, sky) instead of grey; the same recipe always gets the same colour.
- **Chips are pills.** A choice of a few is one row of equal parts.
- **Who eats with us:** the warning sign in "allergy" was drawn as large as the button and pushed the word out of it (since 0.7). Each food group is now one row "eats it · dislikes · allergy"; a dislike shows in yellow, an allergy in red, besides the word.
- **Meals:** "Add" no longer gets narrower than its word.

## 0.8.0-rc.7 (2026-12-04)

After a design review on a phone.

- **Amounts no longer cover names:** in the cooking view's "Take from the pantry", "Shop for the plan", putting away and stocktaking, the amount field grew over the whole line and hid the product's name (since 0.3). It now keeps the width of an amount and goes below the name when there is no room. "Shop for the plan" no longer runs a line's name into its details ("Karottenbraucht"); an amount like "2 Stangen" fits its column.
- **Shopping list:** the field to add takes the width of the line, with "+" and the scanner as buttons beside it; lines are closer together, so more of the list fits the screen in the shop; a line ticked stays where it was for a moment, struck through, instead of jumping away under the thumb. "Everything done" and the cart are one notice.
- **Pantry:** the same field; where it goes and how long it keeps show once something is typed.
- **Recipe:** the household's stars sit next to the time on top ("★ 4"); rating and changing it are at the end of the recipe (the cooking view still asks after "Done"), and taking a rating back is a link instead of a button.
- **Plan:** the days of this week that are over fold into one line ("Show past days · Mon–Thu · 4 entries"); they unfold on a tap and while an entry is dragged.

## 0.8.0-rc.6 (2026-12-04)

- **What someone avoids marks more of the recipes that have it.** Until now a product someone avoids only counted where a recipe line was exactly that product: "Öl zum Braten" marked a line "Öl zum Braten", but not "2 EL Öl (zum Braten)". Now a line counts also when its name holds the avoided name as whole words ("Öl" in "Öl für die Pfanne") or its product and note together are that name. Parts of compound words still do not count ("Öl" is not "Olivenöl"). See [docs/tastes.md](docs/tastes.md#what-someone-avoids).
- **What a line is for becomes its note:** "2 EL Öl zum Braten" is 2 tablespoons of the product "Öl", noted "zum Braten" (likewise "zum Bestäuben", "zur Deko", "to serve", "for frying"), so it is the same oil as on the shopping list and in the pantry. Lines saved earlier keep their products; Household → Products and units merges "Öl zum Braten" into "Öl".
- **Food groups:** "Öl zum Braten" and "Rapsöl zum Anbraten" are no longer meat (from "Braten"), "Butterschmalz" no longer gluten and pork (from "Malz" and "Schmalz"); "Gänseschmalz" and "Entenschmalz" are poultry.
- **Recipes on a phone:** the heading is no longer covered by the buttons "Discover" and "Import", which now sit in a row below it; on a recipe, "To the shopping list" no longer touches the ingredients' heading, and "avoided by" stands on its own line below the ingredient's note.

## 0.8.0-rc.5 (2026-12-04)

- **Reading a recipe from photos works again with large photos.** Uploads (the import with the model, recipe photos, a household export) are exempt from the 1 MB limit of other requests and have their own; as served under `/api` the exemption never applied, so a request over 1 MB was refused with "The request is too large (at most 1024 KB)", or, because the server answered before reading the upload, Safari showed "No connection to the server".

## 0.8.0-rc.4 (2026-12-04)

Recipes on other sites.

- **Discover → Other sites** lists the newest recipes of well-known sites as links: the title, the site and the date, with a search in the titles and a chip for each site. **Take over** loads the recipe through the import from a web address and opens the form; **View on the site** opens the page. A recipe saved from such an address is marked and opens the saved one; **Choose sites** hides a site for the household. See [docs/discover.md](docs/discover.md#other-sites).
- **The operator chooses the sites** with `WEB_SOURCES` (none by default): `chefkoch`, `eatsmarter`, `essen-und-trinken`, `zuckerjagdwurst` (its sitemap, about 1,050 German recipes), `allrecipes`, `seriouseats`, or a feed or sitemap of one's own (`Name=https://…`). Only titles, addresses and dates are kept, never texts or pictures of the sites. The server reads a feed every 3 hours and a sitemap once a day; links from feeds stay 60 days. Administration → Other sites shows how each was last read and reads them now. `python -m app.cli.web_sources fetch <key>` tries a site without saving anything. Some sites block requests from servers in data centres (from a rented server: chefkoch.de entirely, the recipe pages of allrecipes.com and seriouseats.com); taking over from such a site then says so and leads to the next point.
- **Taking a recipe over from the browser,** for sites that refuse the server: a bookmarklet (computer) or a shortcut in Safari's share sheet (iPhone) hands the recipe of the open page to the app, which reads it without fetching the page again. Import → Web address → "The site refuses the server?" shows both with the instance's address and the steps. New `POST /groups/{id}/recipes/import-page`. See [docs/configuration.md](docs/configuration.md#sites-that-refuse-the-server).
- The household export holds the sites a household hid (optional field `web_sources_hidden`).
- New tables `web_links`, `web_fetches`, `web_source_hidden` (migration `0011`).

## 0.8.0-rc.3 (2026-12-03)

- **The household's language can be changed** under Household → Settings (admins). It was set once, from the language the interface had when the household was made, and then decided the names of new meals, units, aisles and places, and whether translated catalogue recipes show. Changing it renames what still has the app's name (the meals of 0.8.0-rc.2 included, and "Leftovers: …"); what the household named itself stays. `PATCH /groups/{id}` takes `language`.
- **A product someone avoids can be typed by hand:** a name the household has no product for yet is added as a new one ("Add “raisins”"), Enter in the search takes the name instead of saving the person without it, and what is still in the search when saving counts too. Until now only a product picked from the list was kept, and a typed name was lost without a word. The API takes `product_name` next to `product_id` and `food_group`.

## 0.8.0-rc.2 (2026-12-03)

Breakfast and snacks in the plan.

- **Five meals a day:** a new household starts with breakfast, a morning snack, lunch, an afternoon snack and dinner. The update gives every household breakfast and the two snacks, unless it has a meal of that kind already (found by its name: "Frühstück", "Jause", "Snack" …); its own meals keep their names and order. Each meal has a kind (breakfast, main meal, snack, other), set in the meals' page.
- **Recipes that suit the meal come first** when planning; a recipe says in its form which meals it suits. Without a fitting recipe of its own, the plan links to the catalogue's ideas for breakfast or snacks. The day's "+" opens the first meal of the day that has nothing yet.
- **Something from the pantry in the plan:** an apple, 150 g yoghurt. The entry says when the pantry has not enough, marking it eaten books it out, and shopping for the plan and "for tomorrow" count it. `GET …/today` gives its amount and unit.
- **Discover by meal:** suggestions and search can be narrowed to breakfast, snacks or main dishes; the catalogue knows them from the Wikibooks categories (and, in German, a few words of the title).
- **About 140 English breakfast and snack recipes translated into German** (metric, °C), kept in `catalog/translations/de/` under CC BY-SA 4.0 like their originals; a German household sees the translation instead of the original, a saved one notes "Aus dem Englischen übersetzt".
- The recipe list now carries what a recipe suits; the household export holds the kinds of the meals, the meals a recipe suits and the amounts of products in the plan (optional fields, older files still import).
- New columns `meal_slots.kind`, `recipes.meals`, `plan_entries.amount`, `plan_entries.unit_id` (migration `0010`).
- **The model that reads photos and texts is Sonnet 5.5 by default** (`AI_MODEL`, until now Opus 5.5). In the first test against the real API (14 recipes, 10 of them from photos) it read as well as Opus 5.5 at about 40 % of the cost and in about half the time: around 1.5 US cents a recipe. An instance that set `AI_MODEL` keeps its model. Measured costs are in [docs/configuration.md](docs/configuration.md#recipes-from-photos-and-texts).
- A dialog that starts with a day or a choice (planning a meal) opens with its title in focus: on an iPhone the date picker covered the dialog as soon as it opened.
- An import with the model whose key has no credit left says so ("the instance's credit for the model is used up") instead of "the model could not work with this", which sounded like the recipe's fault. Found with the first request against the real API.

## 0.8.0-rc.1 (2026-12-02)

Discover recipes: a catalogue ships with the app.

- **Discover:** about 4,300 recipes from the cookbooks of Wikibooks (590 German, 3,700 English) ship in the image, prepared ahead and searched on the server without asking anyone. **For you** suggests recipes that suit the household: what is in the pantry now (one and many count alike), nothing someone is allergic to, what someone does not like further back and marked, the household's language first; different every day and for every household. **Search** finds words of the title, the ingredients and the tags, also as the start of a word, in one language or both. A recipe opens as a preview with what of it is in the pantry and whom it does not suit; **Take over** fills the ordinary form, **Not for us** takes it out of the suggestions. See [docs/discover.md](docs/discover.md).
- **Licences kept with the recipe:** a recipe taken over keeps its source, licence (CC BY-SA 4.0 for Wikibooks, with a link to the page's history for its authors) and a note for changes; a picture keeps its author and licence from Wikimedia Commons. The recipe page shows both, the household export carries them, and moving a household keeps the credits of its pictures.
- **Pictures** of catalogue recipes are fetched by the server from `upload.wikimedia.org` the first time they are looked at and kept next to the photos; the browser never asks Wikimedia. `CATALOG_IMAGES=off` shows the catalogue without them, `CATALOG=off` hides it.
- **An own collection** (CC0, one TOML file per recipe in `catalog/own/`) goes into the same catalogue; recipes not yet reviewed show only with `CATALOG_DRAFTS=on`. It is still empty.
- The catalogue is built by `python -m app.cli.catalog` from the MediaWiki API (fetch politely, then build deterministically); pages without a list of ingredients or without steps are left out rather than guessed at. The image builds a search index from it (SQLite FTS5, about 16 MB).
- New table `catalog_dismissals`, new columns `recipes.source_license`, `source_credit`, `source_note`, `catalog_id` and `recipe_photos.credit`, `license`, `source_url` (migration `0009`).

## 0.7.0-rc.1 (2026-12-01)

Who eats with you, cooking ahead, products and units in order.

- **Who eats with us:** members and people without a login (children), each with what they do not like or must not eat: food groups (the 14 EU allergens, and meat with its parts, mushrooms, onions, garlic, coriander, olives, chili, alcohol; "vegetarian" in one tap) or single products. A recipe says whom it does not suit and which lines, the list marks it and filters for "suits everyone", "what can I cook?" puts allergies last and dislikes further back, and planning a recipe someone is allergic to asks first. Products belong to food groups by their name until the household says otherwise. Allergies go with the account when it is deleted and are part of the own data download. See [docs/tastes.md](docs/tastes.md).
- **Cooking ahead:** a planned recipe is cooked on one day for later meals of the next week and for the freezer. Shopping counts the cooking day, the later meals are its leftovers; cooking mode keeps their portions, those for meals further away than leftovers keep go into the freezer (90 days). The evening before says how much to cook ahead and which frozen leftovers to take out. Cooking mode can send leftovers into the freezer in general. See [docs/meal-plan.md](docs/meal-plan.md#cooking-ahead-meal-prep).
- **Products and units** under Household: products with search, filters ("without aisle", "in no recipe"), food groups, merging and deleting (moved from the aisles page); units of the household's own (counting or with a size in g/ml), renamed with plurals, deleted when unused, two counting units merged into one. A renamed unit of the app is still found by its usual spellings.
- Merging two products now also moves leftovers planned for them, and leftovers can no longer be renamed, merged or deleted by hand (they belong to their recipe).
- Own stars no longer flicker back for a moment after they were sent: the sent rating stays until the recipe is read again.
- The profile's sign-in section opens when the link to the provider has just been made; the account could come from the device's cache without it and the section stayed closed.
- The household export holds the people without a login and what they avoid, the food groups said for products, and what is cooked ahead for which meal; files of 0.5 and 0.6 still import.
- Measured with 400 recipes and two people who avoid several groups (`backend/tests/bench.py`, median against 0.6 on the same machine): the recipe list 23 → 40 ms, "what can I cook?" 175 → 212 ms; a single recipe and the other pages as before. A household without dislikes pays nothing.
- New tables `eaters`, `dislikes`, `product_food_groups`, new columns `products.food_groups_set`, `plan_entries.prep_entry_id` and `plan_entries.freeze` (migration `0008`; every member becomes an eater of their household).

## 0.6.0-rc.1 (2026-12-01)

Beta: tested updates, faster lists, keys for other apps, ratings, dragging in the plan, moving a household.

- **Keys for other apps:** in the profile, a key for one household that may read it and/or write its shopping list, for Home Assistant or an iPhone shortcut ("put milk on the list") without a login. Shown once, stored as a hash, revocable, optionally expiring; nothing else is reachable with it. `GET …/today` gives today's meals, the open list and what runs out today or tomorrow in one small answer. See [docs/api.md](docs/api.md).
- **Ratings per person:** one to five stars on the recipe and at the end of cooking (also without a connection), everyone's stars and their mean on the recipe, the mean in the list, the filter "well rated". "What can I cook?" puts the better liked first among equals.
- **Dragging in the plan:** with a mouse, an entry is dragged to another day; the drop is marked by a frame and a word and announced. The sheet does the same by keyboard and touch.
- **Moving a household:** a household's export (and its photos.zip) becomes a new household on another instance, with the importing person as admin. Ratings stay behind. See [docs/importing.md](docs/importing.md). The export holds a few more details for this (unit keys, leftovers, the journal's entries); files of 0.5 still import.
- **Updates are tested** from the first release and from the previous one, with data, in a container (`e2e/upgrade/`), and the migrations alone with a household of 0.1 in the unit tests.
- **Faster** with 400 recipes and a full pantry (median on the same machine, `backend/tests/bench.py`): the recipe list 150 → 14 ms (read as plain rows), a recipe 30 → 9 ms and "what can I cook?" 241 → 89 ms (the pantry counted once and only for what is needed), the week 59 → 31 ms, the pantry 46 → 23 ms. SQLite waits less for the disk (`synchronous=NORMAL` with WAL). The app starts with about 85 kB less code: only the language it shows, and the pantry as a page of its own. Pages switched within 15 seconds do not ask the server again.
- **Accessibility:** arrow keys move between the steps of cooking; the sheets, the end of cooking, putting away, sharing and the page of an unknown household are checked by axe in both schemes.
- New tables `recipe_ratings` and `api_tokens` (migrations `0006`, `0007`).

## 0.5.0-rc.2 (2026-11-30)

- A barcode Open Food Facts does not know now says so ("Open Food Facts does not know this code") instead of "could not be reached": its API answers an unknown code with 404, which the lookup took for a failure. Checked against the real service.

## 0.5.0-rc.1 (2026-11-30)

Reminders, barcodes, recipes from other apps.

- **Reminders by push**, per person and switched on in the profile, at hours of one's own in the household's time zone: in the morning what runs out today or tomorrow, in the evening for tomorrow's recipes what to take out of the freezer, the recipe's own note for the day before and what is missing and not on the list. Each goes out once and only with something to say.
- **For tomorrow** under today's card in the plan: the same, with a way to shop for tomorrow. Recipes have a new field for the day before ("soak the beans"), shown on the recipe.
- **Barcodes:** scan a pack (or type its number) to book it in, or to put the product on the shopping list. A code is taught once, with product and pack size; Open Food Facts suggests both for a new one (`BARCODE_LOOKUP`, `BARCODE_LOOKUP_URL`; only the number is sent). Known codes work without a connection. A product's page lists its codes. The camera uses the browser's reader or a WebAssembly reader served by the instance itself.
- **Import from other recipe apps:** Paprika, Nextcloud Cookbook, Mealie and Tandoor exports, read on the device, saved one by one with their photos; titles that exist already are not chosen, stopping and taking again creates nothing twice. The import page is always there now.
- Security headers: the camera is allowed for the app itself (`camera=(self)`), WebAssembly from its own address (`'wasm-unsafe-eval'`).
- Sheets open at the end of the page, so a sheet opened from a form keeps its own forms.
- New table `product_codes`, new column `recipes.prep_ahead` (migration `0005`). The household export holds the codes.

## 0.4.0-rc.1 (2026-11-30)

The meal plan.

- **A week of meals:** Monday to Sunday in the household's own meals of the day (lunch and dinner to start with, set and ordered like the storage places). An entry is a recipe for some portions, leftovers from the pantry, or a free entry ("eating out"). Entries are moved, changed and taken off from a sheet; a recipe can also be planned from its page. A household now opens with its week.
- **Today** on top, with the way into cooking mode; **use up soon** beside the week, with the planned meal that uses it.
- **What is missing** per planned recipe, for the planned portions, from the pantry.
- **What can I cook?** ranks every recipe: nothing missing first, then what uses up food running out soon, then what was not cooked for longest. The recipe list has the filter "cookable from the pantry" and says how many ingredients are missing.
- **Shopping for the plan:** what the chosen days need, added up and converted, minus the pantry and what is on the list already; each line can be left out or changed. Recipes put on the list are not offered again.
- **Leftovers:** at the end of cooking, the portions left over go into the pantry (fridge, three days), in the same step as what the recipe used, so one undo takes back both. They can be planned and are taken out when marked eaten.
- The week can be read without a connection; cooking from it also works offline.
- The household export holds the meals and the plan.
- New tables `meal_slots`, `plan_entries`, new column `products.leftover_recipe_id` (migration `0004`); every household gets the two meals.

## 0.3.0-rc.1 (2026-11-30)

The pantry.

- **What is there, where, until when:** entries with amount, storage place and best-before date, grouped by the household's own places (a new household starts with fridge, freezer and cupboard). A gauge shows each product against its minimum or against what was bought; what runs out within three days is named at the top.
- **Exact counting:** each product is counted in one unit (grams and millilitres for mass and volume), in fractions that are never rounded. Own units per product ("1 pack = 250 g") are asked for once when needed, and also add up lines on the shopping list.
- **Booking in and out:** a typed line, the ticked lines of the shopping list ("put away", with place and suggested date, or never for this product), taking an amount or everything, spoiled, moving between places (the freezer notes the day), opening. Taking takes the opened and the earliest first and never goes below zero.
- **Cooking books out:** "done" in cooking mode offers what the recipe used for the portions cooked, to change or untick. Noting that a recipe was cooked now also works without a connection.
- **Recipes say what is there:** every ingredient of a product the pantry keeps shows "there", "not enough" or "missing", in words and with a symbol, for the portions chosen.
- **Stocktaking** per place or everywhere; a count made before someone else booked is shown instead of taken over.
- **Minimum:** below it, a product goes on the shopping list once by itself. Products only kept as there or not (salt, oil) have no amounts.
- **Undo** of anything one action booked, also later from a product's history.
- **Without a connection** bookings wait on the device and are sent afterwards, each exactly once.
- The household export holds places, entries, own units and the history.
- New tables `locations`, `product_units`, `stock_entries`, `stock_log`, new columns on `products` and `shopping_items` (migration `0003`).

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
