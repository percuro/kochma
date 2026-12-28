# Configuration

All settings are environment variables (for Docker Compose: the `.env` file next to `compose.yaml`). Only `PUBLIC_URL` is required.

An empty variable means its default. Switches take `true`/`false`, `on`/`off`, `yes`/`no` or `1`/`0`; numbers are whole numbers above 0. Any other value stops the start with a message naming the variable (see `docker compose logs app`), so a typo never turns a protection off silently.

| Variable | Default | Description |
|---|---|---|
| `PUBLIC_URL` | – (required) | Address users open, e.g. `https://kitchen.example.org`. Must not contain a path. It is the only origin allowed to make changes (CSRF protection), it decides whether cookies are `Secure`, and invitation links are built from it. |
| `DEFAULT_TIMEZONE` | `UTC` | Default IANA time zone that defines "today"; each household can set its own (the day a recipe was cooked), e.g. `Europe/Berlin` or `America/New_York`. The server clock (usually UTC in containers) is never used for this. |
| `DATABASE_URL` | `sqlite:////data/app.db` | SQLite database file. Keep it on the `/data` volume. Other databases are not supported. |
| `SESSION_IDLE_MINUTES` | `43200` (30 days) | A login expires after this much inactivity. Long on purpose: the home-screen web app on iOS has its own cookie storage, and frequent logins would get in the way of a quick look at the list in the shop. |
| `SESSION_ABSOLUTE_HOURS` | `2160` (90 days) | Maximum lifetime of a login. |
| `COOKIE_SECURE` | on for an `https://` `PUBLIC_URL` | Override only for special setups. |
| `COOKIE_SAMESITE` | `lax` | `lax`, `strict` or `none`. |
| `CSRF_PROTECTION` | `true` | Only disable for local experiments. |
| `CORS_ORIGINS` | – | Additional origins allowed to make changes, comma-separated. Rarely needed. |
| `FORWARDED_ALLOW_IPS` | `*` | Proxies whose `X-Forwarded-For`/`-Proto` headers are trusted. `*` is fine when the container port is only reachable through your reverse proxy (as in the provided `compose.yaml`). If the port is exposed, set it to your proxy's address. The login rate limit relies on the client address. |
| `REGISTRATION` | `invite` | `invite`: accounts only through invitation links (from a household admin, or from an instance admin on the administration page). `open`: anyone can register at `/register`; only possible after the first-run setup. Registrations are limited to 5 per IP address and hour. |
| `SECURITY_LOG_DAYS` | `180` | How long the [security log](self-hosting.md#security-log) keeps an entry. |
| `INVITE_EXPIRY_DAYS` | `7` | How long invitation links stay valid. Password-reset links from an admin are valid for 24 hours, those requested by mail for 1 hour. |
| `IMPRINT_URL`, `PRIVACY_URL`, `TERMS_URL` | – | Links to the operator's imprint, privacy policy and terms of use, shown on the login, registration, invitation and profile pages. With `TERMS_URL` and open registration, new accounts must accept the terms. The texts themselves are yours to write and host. |
| `VORZIMMA_URL` | – | The household's overview (vorzimma), e.g. `https://home.example.org`. A tab that vorzimma opened shows a link back to it in the top bar; see [Opened from another app](oidc.md#opened-from-another-app-viaprovider). vorzimma can then also be [connected](api.md#connecting-vorzimma) with a tap; the key only ever goes to this address. |
| `OIDC_ISSUER` | – (off) | Login through your own OpenID Connect provider (Authelia, Authentik, Pocket ID, Keycloak, …), in addition to passwords or instead of them. With `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` (or `OIDC_CLIENT_SECRET_FILE`), `OIDC_SCOPES`, `OIDC_LABEL` and `OIDC_AUTO_CREATE`; see [Login through your own provider](oidc.md). |
| `PASSWORD_LOGIN` | `on` | `off`: no passwords; accounts log in, register and are set up only through the provider. Needs `OIDC_ISSUER`. |
| `MAIL_FROM` | – | Sender of e-mails, e.g. `kochma <noreply@example.org>`. E-mail is optional and off unless `MAIL_FROM` and `SMTP_HOST` are set; see [E-mail](#e-mail). |
| `SMTP_HOST` | – | Mail server that accepts the mails for delivery (your provider's SMTP relay). |
| `SMTP_PORT` | `587` (`465` with `tls`, `25` with `none`) | Port of the mail server. |
| `SMTP_SECURITY` | `starttls` | `starttls` (port 587), `tls` (implicit TLS, port 465) or `none` (only for a relay on the same host). |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | – | Login at the mail server, if it needs one. |
| `SMTP_PASSWORD_FILE` | – | Read the password from a file instead (e.g. a Docker secret); wins over `SMTP_PASSWORD`. |
| `MAIL_DIR` | – | Development and tests: write each mail as an `.eml` file into this directory instead of sending it. |
| `PUSH` | on | Reminders by Web Push; `off` switches them off. Needs no account anywhere; see [Web Push](#web-push). |
| `VAPID_SUBJECT` | `PUBLIC_URL` | How push services can reach you: `mailto:ops@example.org` or an `https://` address. Apple refuses `http://` subjects. |
| `VAPID_PRIVATE_KEY_FILE` | – | Your own VAPID key (PEM, EC P-256). Unset: generated on first use and kept in the database. |
| `PUSH_ALLOWED_HOSTS` | – | Further push service hosts, comma-separated, besides those of Google, Mozilla, Apple and Microsoft. |
| `PUSH_DIR` | – | Development and tests: write each notification as a `.json` file into this directory instead of sending it. |
| `MAX_GROUPS_PER_USER` | unlimited | Households per account (creating and joining). Empty or `0` = unlimited. |
| `MAX_MEMBERS_PER_GROUP` | unlimited | Active members per household. Empty or `0` = unlimited. |
| `INACTIVE_DELETE_MONTHS` | – (never) | Delete accounts that have not been used for this many months (at least 3), after a warning; see [Deleting unused accounts](#deleting-unused-accounts). |
| `LOG_LEVEL` | `INFO` | `DEBUG`, `INFO`, `WARNING`, `ERROR`. |
| `API_DOCS` | `false` | `true` serves the OpenAPI documentation at `/api/docs`. Meant for development. |
| `PHOTOS_DIR` | `photos` next to the database (`/data/photos`) | Where recipe photos are stored; see [Recipe photos](#recipe-photos). |
| `MAX_PHOTO_KB` | `12288` (12 MB) | Largest photo accepted. The app shrinks photos before sending, so this only matters for uploads through the API. |
| `URL_IMPORT` | on | Recipes can be read from a web address; `off` turns that off. See [Import from a web address](#import-from-a-web-address). |
| `IMPORT_ALLOWED_HOSTS` | – | Hosts the import may fetch although they are in a private network, comma-separated. |
| `WEB_SOURCES` | – | Sites whose newest recipes the recipes page lists as links, comma-separated. See [Recipes on other sites](#recipes-on-other-sites). |
| `BARCODE_LOOKUP` | on | An unknown barcode is looked up at Open Food Facts; `off` turns that off. See [Barcodes](#barcodes). |
| `BARCODE_LOOKUP_URL` | `https://world.openfoodfacts.org` | Where barcodes are looked up: Open Food Facts or a mirror with the same API. |
| `RECIPE_SHARING` | on | A member can give a recipe a link that shows it without an account; `off` turns that off, and links made before stop opening. See [Recipes shared by a link](#recipes-shared-by-a-link). |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_API_KEY_FILE` | – (off) | Your key for the Anthropic API. With it, recipes can be read from photos and pasted texts; without it that part of the app is hidden and nothing leaves the instance. `ANTHROPIC_API_KEY_FILE` reads it from a file (e.g. a Docker secret). See [Recipes from photos and texts](#recipes-from-photos-and-texts). |
| `AI_MODEL` | `claude-sonnet-5-5` | The model that reads. `claude-haiku-5-5` costs about a tenth per recipe and misread old handwriting in our test without saying so; `claude-opus-5-5` costs about two and a half times as much and read no better. See [Cost](#recipes-from-photos-and-texts). |
| `AI_EFFORT` | `medium` | How much the model thinks before it answers: `low`, `medium`, `high`, `xhigh` or `max`. More costs more and takes longer. |
| `AI_IMPORTS_PER_DAY` | `30` | Requests to the model per household within 24 hours (imports, and wishes for a suggested week), so a mistake cannot become expensive. `0` = unlimited. |
| `DEMO_MODE` | `off` | `on` makes the instance a public demo: one shared account, two sample households, reset every full hour. Only on a new, empty volume; see [A public demo](#a-public-demo). |
| `FRONTEND_DIST` | `/app/frontend` in the image | Directory with the built frontend. Unset: API only (development with Vite). |

## E-mail

Without e-mail everything works with links that admins copy and pass on. With `MAIL_FROM` and `SMTP_HOST` set:

- **Forgot password:** the login page offers a link by mail to the account's confirmed address (valid 1 hour; at most 3 mails per account and hour). The answer never reveals whether an account or address exists.
- **Addresses:** everyone can enter an address in the profile; it counts once the link in the confirmation mail is used. The previous address gets a notice when it is replaced. Other members never see addresses; instance admins do.
- **Links by mail:** group invitations, personal links for people without an account, invitations to the instance and password-reset links can also be sent by mail. Every account can send at most 20 such mails per hour.
- **Open registration** (`REGISTRATION=open`) then asks for an address and creates the account only when the link in the mail is used (valid 2 days). Registering with an address that already has an account sends that account a hint instead.

Mails are plain text in the recipient's language, sent after the response; a failure is logged without the address. Test the setup by requesting a confirmation link for your own address in the profile.

```env
MAIL_FROM=kochma <noreply@kitchen.example.org>
SMTP_HOST=smtp.example.org
SMTP_USERNAME=noreply@kitchen.example.org
SMTP_PASSWORD=…
```

## Web Push

Notifications work without configuration. On first use the instance creates a key pair (VAPID) and keeps it in the database, so it is part of every backup; a restored backup keeps the devices' subscriptions working. Losing the key only means everyone switches notifications on again.

- **What:** two reminders a day, each switched on and off per person in the profile, with its hour, in the household's time zone:
  - **in the morning** (9:00 unless set otherwise): what runs out today or tomorrow or is past its date, leftovers included;
  - **in the evening** (18:00): for tomorrow's recipes, how many portions to cook ahead, what to take out of the freezer (also leftovers planned for tomorrow) (an ingredient that is only there in a place marked as freezer, or not enough of it elsewhere), the recipe's own note for the day before ("soak the beans") and what is missing and not on the shopping list yet.

  A reminder only goes out when it has something to say, once per person, household and day. Someone in several households gets one per household, with its name. A reminder that falls into a restart still goes out within three hours of its hour, not later. Besides these, the profile can send a test message.
- **Where:** per device and login, switched on in the profile. Logging out ends it on that device. On iPhone and iPad (iOS 16.4 or later) only the app added to the home screen can receive notifications.
- **How:** messages are encrypted for the device and only go to the push services of the browsers (`fcm.googleapis.com`, `push.services.mozilla.com`, `push.apple.com`, `notify.windows.com`), never to an address a client hands in. The server needs outgoing HTTPS to them.
- **When:** reminders are checked once a minute inside the app; there is no separate worker or cron job.

## Recipe photos

Every recipe can have up to five photos. The app shrinks a photo on the device before sending it; the server then decodes it and writes its own JPEG (at most 1600 pixels on the longer side) and a small copy for lists. What is stored is therefore always a plain photo whatever was sent, upright, and without the data a phone puts into a picture, such as where it was taken.

- The photos are files in `PHOTOS_DIR` (`/data/photos` in the container, on the same volume as the database), one directory per household. **Back them up with the database**: the SQL dump does not contain them, see [backup](self-hosting.md#backup-and-restore).
- JPEG, PNG, WebP and AVIF are accepted, up to `MAX_PHOTO_KB` each. A photo is only served to members of its household, with headers that keep a browser from running anything in it.
- Household → *Download* offers all photos as a ZIP next to the JSON export.
- Deleting a recipe, a household or an account that takes its households along removes the photos; leftovers of an interrupted upload are removed after an hour.

## Recipes from photos and texts

With a key for the Anthropic API (`ANTHROPIC_API_KEY`), the import offers two more ways: **photos** (a cookbook page, a handwritten card, screenshots of a post; up to six, which count as one recipe across pages) and a pasted **text** (the caption of a post, a typed note). The model fills in a fixed shape (title, servings, times, ingredients as lines, steps) and the result is saved like an import from a web address: it opens with what the model was unsure about on top, and Edit and Discard one tap away. The model is told to transcribe, not to improve: what the material does not state stays empty, and what it could not read with certainty is listed above the form.

- **Every instance brings its own key.** Create one at console.anthropic.com; it is billed by use, separately from any Claude subscription. The key is only read from the environment and never shown in the app.
- **What leaves the instance:** for each such import, its photos (re-encoded, at most 1600 pixels, without the data a phone puts into a picture) and its text go to Anthropic to be read. The instance keeps neither; it notes who asked, the model and the number of tokens (table `ai_usage`), which is what the daily limit counts. The photos a recipe was read from are not stored.
- **Cost:** by tokens. Measured in December 2026 on 14 recipes (10 from photos: printed pages, handwritten cards, old handwriting, screenshots; 4 texts) with `AI_EFFORT=medium`, an import used about 3,100 input tokens and, with Sonnet 5.5, about 850 output tokens: around 1.5 US cents a recipe and 5 seconds. Haiku 5.5 came to about 0.15 cents, Opus 5.5 to about 3.7 cents. All three got the recipes right but for single lines; Haiku read "saure Kirschen" in old German handwriting as "schöne Kirschen" without flagging it. Measure it on your own material. Check the current prices of the model you set; `SELECT model, sum(input_tokens), sum(output_tokens) FROM ai_usage GROUP BY model` shows what an instance has used. When the account behind the key has no credit left, an import says so (and that whoever runs the instance has to fix it) instead of failing on the recipe; the log names the reason.
- **Posts on social platforms:** a link alone is rarely enough. TikTok gives a server the caption of a post, which the app reads like a pasted text; Instagram gives a server nothing, so the app asks for the caption or screenshots and keeps the link as the source. Videos are never loaded: a recipe that is only spoken is in no text.
- **Sharing into the app:** installed on Android, the app appears under "Share" in other apps and takes a link or a text. iOS does not offer installed web apps there; a shortcut does the same from the share sheet (see below).
- If a request fails, the app says why in words (key refused, model unknown, busy, too slow); the server log names the setting to look at.
- **Trying a key or a model** before the household uses it: `docker compose exec app python -m app.cli.ai_try page.jpg` reads a photo (or `--text file`, `--text -` for standard input) the way an import does and shows the draft, what the model was unsure about, the tokens and the time. `--model` and `--effort` override the settings for this one request, `--json` prints the whole answer. It is billed to the key like an import but not counted in `ai_usage`.

### Sharing from an iPhone or iPad

iOS lists only native apps under "Share". A shortcut fills the gap; each person sets it up once in the Shortcuts app:

1. New shortcut, name it after the app. In its details, turn on **Show in Share Sheet** and limit what it receives to **URLs** and **Text**. Set "If there's no input" to **Stop and Respond**.
2. Add **URL Encode** (Encode) with the *Shortcut Input*.
3. Add **Text** with `https://<your address>/share?text=` followed by the result of *URL Encode*.
4. Add **Open URLs** with that text.

The page takes whatever was shared and treats it like something pasted into the field on the recipes page: a link is read from its page and saved (for a TikTok post, from its caption); a post shared with its caption is read from the caption, with the post as its source; where the platform gives nothing, the app asks for the caption or screenshots. Without a key for the model, sharing still works for recipe sites.

The shortcut opens the address in Safari, not in the app on the home screen: the two keep separate logins, so log in once in Safari as well. The recipe is saved in the household used last in Safari and opens there. To put something on the shopping list from Siri without Safari, use a key for other apps ([docs/api.md](api.md#iphone-put-it-on-the-list)).

### A wish for the week

With the same key, "Suggest" on the meal plan takes a wish in words ([Suggest a week](meal-plan.md#suggest-a-week)). The week is still chosen by fixed rules on the instance; the model only says which recipes the wish asks for and which it speaks against.

- **What leaves the instance:** the wish as typed, and of every recipe of the household its title, tags, the names of up to 15 ingredients, its time, the meals it suits, the household's mean rating and the days since it was last cooked. No names of people, no amounts, no steps, nothing from the pantry, and not who is allergic to what. The instance keeps the count of tokens (`ai_usage`, with `kind = 'wish'`), not the wish.
- **Cost:** by tokens, and it grows with the number of recipes. Three requests in December 2026 with Sonnet 5.5 and `AI_EFFORT=medium` for a household with eight recipes used about 2,000 input tokens and 100 to 400 output tokens each: under one US cent. Each further recipe adds roughly 85 input tokens, so a household with a hundred recipes should come to about 2 to 3 cents a wish; that figure is estimated from the three requests, not measured.
- A wish counts towards `AI_IMPORTS_PER_DAY`. In a demo (`DEMO_MODE`) the field is not shown.

## Import from a web address

A recipe can be read from the page of a recipe site: the server fetches the page and reads the structured description most recipe sites publish for search engines (schema.org/Recipe as JSON-LD). Nothing leaves the instance except the request for that page. The recipe is saved at once and opens to be read through, with Edit and Discard one tap away; the page's photo is fetched the same way.

Because the address comes from a person, the server makes sure it cannot be used to reach into its own network: only `http` and `https` on their usual ports, the host must resolve to public addresses only (not the server itself, not private or link-local ranges, not the metadata service of a cloud provider), the request goes to exactly the address that was checked, redirects are checked the same way, and the answer is limited in size and time.

- `URL_IMPORT=off` turns the import off; the app then hides it.
- `IMPORT_ALLOWED_HOSTS=recipes.lan` exempts hosts from the check, for a recipe site in your own network. Name only hosts you would let every member of every household fetch from.

## Recipes on other sites

`WEB_SOURCES` names sites whose newest recipes the recipes page lists as links ([docs/importing.md](importing.md#from-other-sites)). Nothing is set by default.

```env
WEB_SOURCES=chefkoch,eatsmarter,essen-und-trinken,zuckerjagdwurst,allrecipes,seriouseats
# a site of your own: a name and the address of its RSS or Atom feed or its sitemap
WEB_SOURCES=chefkoch,Our blog=https://blog.example.org/feed.xml
```

The keys are in the table in [docs/importing.md](importing.md#from-other-sites); `python -m app.cli.web_sources list` lists them too. Some sites block requests from servers in data centres; try each with `python -m app.cli.web_sources fetch <key>` on the server first ([which ones did](importing.md#from-other-sites)). An entry of your own keeps every address on the feed's host, articles included. An unknown key stops the start with a message.

**Privacy:** with `WEB_SOURCES` set, the server contacts these sites by itself: a feed every 3 hours, a sitemap once a day, and up to 20 recipe pages of a sitemap a round to read their titles. It sends the same user agent as the import from a web address and nothing about the households; the requests go through the same checks against reaching into the own network (`IMPORT_ALLOWED_HOSTS` applies). Taking a recipe over is an ordinary import, so with `URL_IMPORT=off` there are no links either.

### Sites that refuse the server

Some sites block requests from servers in data centres, whatever the user agent says (from a rented server in December 2026: chefkoch.de entirely, the recipe pages of allrecipes.com and seriouseats.com). The import from a web address then fails with "the page could not be loaded". The page itself opens fine in a browser, so the recipe is taken over from there: under More → Recipes from another app → **From the browser** the app shows

- a **bookmarklet** for a computer: a bookmark whose address is a short script. Clicked on a recipe page, it takes the parts of the page that describe the recipe (the JSON-LD blocks that name a Recipe, else the Microdata of the recipe, and the `og:` tags) and opens `/share#page=…` of this instance, which saves the recipe and opens it;
- the same script for an **iPhone shortcut** in the share sheet of Safari ("Run JavaScript on Web Page", then "Open URLs"), with the steps to set it up.

The part after `#` never reaches the server; the app reads it and sends it to `POST /groups/{id}/recipes/import-page`, which reads it like a fetched page and fetches nothing. The recipe keeps the page's address as its source. Its photo is still fetched by the server and is missing when the site blocks its pictures as well. The scripts carry the instance's own address and are shown by the instance; there is nothing to configure. Recipes → From other sites leads there when taking over a link fails this way.

## Barcodes

Scanning a barcode in the pantry books a pack in; on the shopping list it puts the product on the list. A household teaches each code once (which of its products it is, and what one pack holds); after that, scanning needs no connection. The camera picture is read on the device: by the browser's own reader where there is one (Chrome on Android), otherwise by a reader in WebAssembly (about 1 MB) that the instance serves itself and the device loads on the first scan. The page allows the camera for itself only (`Permissions-Policy: camera=(self)`) and WebAssembly from its own address (`'wasm-unsafe-eval'` in the content security policy, which does not allow `eval` of scripts).

When a code is new to the household, the server asks Open Food Facts what it is and shows the answer as a suggestion: name, brand, pack size. Only the number goes out, from the server, with a user agent naming the app and its version; nothing of the answer is kept until someone confirms it. A household can look up 120 codes an hour.

- `BARCODE_LOOKUP=off` turns the lookup off: a new code is then named by hand. Scanning works as before.
- `BARCODE_LOOKUP_URL` points the lookup to a mirror of Open Food Facts with the same API (`/api/v2/product/<code>.json`). The address goes through the same checks as the import from a web address (`IMPORT_ALLOWED_HOSTS` for one in your own network).

## Recipes shared by a link

A member can share a recipe: it gets an address (`PUBLIC_URL/s/<random>`) that shows this one recipe to anyone who has it, without an account. The page shows what one would pass on: title, description, ingredients, steps, times, tags, photos and the source. What the household says about the recipe stays inside: its notes, ratings, notes from cooking, who does not like it, the pantry. Nothing else of the instance opens with the link.

- The page carries the recipe as schema.org data, so another recipe app, or another instance of this one, takes it over by importing the address.
- It asks search engines not to list it (`noindex`), and the address is 32 random characters. It is still a link: whoever gets it forwarded can read the recipe until a member takes the link back on the recipe's page. Sharing again gives a new address.
- `RECIPE_SHARING=off` hides sharing and closes every link without deleting it; turned on again, they open as before.
- If your reverse proxy puts a login in front of the app (forward auth), let `/s/` and `/api/v1/shared/` through, or the links only work for people who can log in there.

## Deleting unused accounts

When you host kochma for others, personal data should not stay forever. With `INACTIVE_DELETE_MONTHS=24`, say, an account nobody has used for 24 months is deleted exactly as if its owner had deleted it: login, name and e-mail address go, what it entered stays under an anonymous name in households that have other members, and households without other members are deleted with everything in them.

- **Warning:** 30 days before, by e-mail to the account's confirmed address. Using the app in between – any request with a valid login counts – cancels it. Accounts without an address (or without e-mail on the instance) are not warned but get the same 30 days after the moment they would have been, so switching the setting on never deletes anything on the same day.
- **Never deleted automatically:** instance admins, and accounts an admin deactivated (that is the admins' decision).
- **When:** a round runs inside the app once an hour (the first a few minutes after the start). The administration page shows *will be deleted on …* for warned accounts, and the profile tells people the rule.
- **Before switching it on:** `python -m app.cli.inactive --months 24` counts what would be warned and deleted, without changing anything; `--run` runs one round now.

Say in your privacy policy how long unused accounts are kept.

## A public demo

`DEMO_MODE=on` turns an instance into a demo that anyone can try without an account of their own:

- **One shared account**, user `demo` with the password `try-it-out-now`. The login page shows both, and a slim line on every page says that it is a demo.
- **Two sample households**, "Sample household" in English and "Familie Beispiel" in German, each with eight recipes, a week planned around today, a pantry with something running out, a shopping list and two people without a login (one avoids mushrooms, one is allergic to peanuts). The recipes are written for the demo and dedicated to the public domain (CC0).
- **Reset every full hour** and at each start: everything visitors did is gone, they stay logged in.
- **Not available in the demo:** changing the password, e-mail address or name, deleting the account, ending other logins, keys for other apps, push notifications, new households, importing a household, invitations, leaving or deleting a household, and photos (they would be shown to every visitor). Everything else works, also reading a recipe from a web address.
- **Turned off:** Web Push, barcode lookups and sharing recipes by link. A start with a setting that asks for them (`PUSH=on`, `BARCODE_LOOKUP=on`, `RECIPE_SHARING=on`), with `REGISTRATION=open`, `PASSWORD_LOGIN=off`, `OIDC_ISSUER`, e-mail (`MAIL_FROM`, `SMTP_HOST`) or a key for the Anthropic API fails with a message naming them: a model would read for anyone at your expense.

Each reset deletes all data except the demo account. The app therefore refuses to start in demo mode on a database that has any other account: give the demo a volume of its own.

## Limits

- Run exactly **one** instance with **one** worker process. State such as the first-run setup token and the login rate limits lives in memory, and SQLite is not meant for several writers across containers. One instance easily serves many households.
- The app must be served at the root of its own (sub)domain; serving under a path like `/kitchen` is not supported.
- A request body may be at most 1 MB (a photo: `MAX_PHOTO_KB`) and must come with a `Content-Length` (browsers, curl and reverse proxies send one). A larger body is refused with 413, one sent in chunks without a length with 411.
