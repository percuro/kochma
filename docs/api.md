# Keys for other apps

Other apps can read a household and write to its shopping list with a key: Home Assistant shows what is for dinner and what runs out, a shortcut on the iPhone puts milk on the list, a calendar shows the meal plan. A key made by hand can do nothing else. vorzimma can also be [connected](#connecting-vorzimma) and then plans meals as well. No key can log in, change recipes or the pantry, see the account or the household's settings, or create other keys.

## Creating a key

In the profile, under **Keys for other apps**: give it a name ("Home Assistant"), choose the household and what it may do, and how long it is valid (30, 90 or 365 days, or until revoked). The key is shown once; copy it into the other app. The server keeps only a hash of it.

| May | Allows |
|---|---|
| read | `GET /api/v1/groups/{id}/today`, `/days`, `/shopping`; also `/plan` and `/pantry`, see [Stability](#stability) |
| write the shopping list | `POST /api/v1/groups/{id}/shopping`, `PATCH /api/v1/groups/{id}/shopping/{item}` |
| kitchen | `GET …/recipes`, `POST …/plan/entries`, `PATCH` and `DELETE …/plan/entries/{entry}`, `DELETE …/shopping/{item}`; only by [connecting](#connecting-vorzimma), from 1.8.0 |
| invite | `POST /api/v1/connect/invitations`; only by [connecting](#inviting-somebody-from-there), from 1.9.0 |
| meal plan as a calendar | `GET /api/v1/groups/{id}/plan.ics` and nothing else, see [The plan in a calendar](#the-plan-in-a-calendar) |

A key belongs to its person and one household. When the person leaves the household, is deactivated or deletes the account, the key stops working. Revoking it in the profile takes effect at once. The profile lists when each key was used last; creating and revoking appear in the person's security log, and a wrong key appears among the failed attempts of the instance.

Each person can have up to 20 keys.

## Using a key

Send it as a bearer token, without a cookie:

```sh
curl -H "Authorization: Bearer ak_…" https://recipes.example.org/api/v1/groups/1/today
curl -H "Authorization: Bearer ak_…" -H "Content-Type: application/json" \
  -d '{"text": "2 l Milch"}' https://recipes.example.org/api/v1/groups/1/shopping
```

The household's number is in the address of the app (`/g/1/plan`).

`GET …/today` is made for other apps: today's meals, the open shopping list and what runs out today or tomorrow (or has already), in the household's time zone. With `?date=` (from 1.4.0) it answers for tomorrow instead: tomorrow's meals, the same shopping list, and what runs out by the day after; any day other than today and tomorrow is refused.

```json
{
  "day": "2026-12-01",
  "meals": [
    { "slot": "Vormittagssnack", "daytime": null, "kind": "product", "title": "Apfel", "recipe_id": null, "servings": null, "amount": "1", "unit": null, "done": true },
    { "slot": "Abendessen", "daytime": "evening", "kind": "recipe", "title": "Gulasch", "recipe_id": 12, "servings": 4, "amount": null, "unit": null, "done": false }
  ],
  "shopping": [{ "id": 31, "text": "2 l Milch", "version": 1 }],
  "expiring": [{ "name": "Butter", "best_before": "2026-12-02", "amount": "250", "unit": "g", "leftovers": false }]
}
```

`kind` is `recipe`, `leftovers`, `product` (something from the pantry as it is, with `amount` and `unit`; `unit` null means pieces, `amount` null means "some") or `note` (a free entry such as "eating out"). Amounts are exact numbers as text, `"1/3"` where a decimal would round.

`daytime` (from 1.4.0) says when in the day a meal is, as far as the household's meals tell: `morning` for a breakfast, `midday` for the first of several main meals, `evening` for the other main meals or the only one; `null` for a snack, a meal of another kind or an entry outside the meals. A start page sorts the day with it; kochma itself knows no times.

`GET …/days?from=2026-12-07&to=2026-12-13` (from 1.5.0) answers with the meals of a week or a month: `{"today": …, "start": …, "end": …, "meals": […]}`, each meal as above with its `day`, in the order of the days. `from` and `to` are both included, at most 62 days at once, past days too; without them it is this week, Monday to Sunday, and with `from` alone the seven days from it. `today` is the household's today. A key with **read** created before 1.5.0 can read it as well.

Adding to the list takes a line as a person would type it (`"500 g Mehl"`, `"Butter"`); the same product already on the list is added up. Ticking off: `PATCH …/shopping/{id}` with `{"checked": true, "version": 1}`; with a `version` that is not the line's any more (someone changed it meanwhile) the answer is 409.

## Home Assistant

In `configuration.yaml`, with the key in `secrets.yaml` as `recipes_key: "Bearer ak_…"`:

```yaml
rest:
  - resource: https://recipes.example.org/api/v1/groups/1/today
    headers:
      Authorization: !secret recipes_key
    scan_interval: 900
    sensor:
      - name: "Dinner today"
        value_template: "{{ value_json.meals | map(attribute='title') | join(', ') or 'nothing planned' }}"
      - name: "Shopping list"
        value_template: "{{ value_json.shopping | length }}"
        unit_of_measurement: "items"
        json_attributes: [shopping]
      - name: "Runs out soon"
        value_template: "{{ value_json.expiring | length }}"
        json_attributes: [expiring]

rest_command:
  recipes_add_to_list:
    url: https://recipes.example.org/api/v1/groups/1/shopping
    method: post
    headers:
      Authorization: !secret recipes_key
    content_type: application/json
    payload: '{"text": "{{ text }}"}'
```

An automation or a voice assistant can then call `rest_command.recipes_add_to_list` with `text: "Milch"`.

## iPhone: "Put it on the list"

The app says the same step by step, with the address of the own list to copy: More → *Siri and Home Assistant*. A shortcut in the Shortcuts app, for Siri or the home screen:

1. New shortcut, named for example "On the list".
2. **Ask for Input** (Text), prompt "What is missing?".
3. **Get Contents of URL**: `https://<your address>/api/v1/groups/<number>/shopping`, method **POST**, header `Authorization` with `Bearer ak_…`, request body **JSON** with a text field `text` set to *Provided Input*.

"Hey Siri, on the list" then asks what is missing and puts it on the list, without opening the app or Safari. The key stays in the shortcut; anyone with the phone unlocked can use it, so revoke it in the profile when the phone is gone.

## The plan in a calendar

The calendar on a phone or a computer can show the meal plan: every planned meal is an all-day event on its day ("Abendessen: Gulasch"), from two weeks back to eight weeks ahead, with the portions and the note in its description and a link to the recipe. The events are marked as free time, so they do not block the day.

In the profile, under **Keys for other apps**, open **Subscribe to the meal plan in a calendar** and create the address. It is shown once:

```
https://recipes.example.org/api/v1/groups/1/plan.ics?key=ak_…
```

- **iPhone, iPad, Mac:** "Open in the calendar" on that device (a `webcal://` link) and confirm the subscription. Or Settings → Calendar → Accounts → Add Account → Other → Add Subscribed Calendar, and paste the address.
- **Google Calendar:** Other calendars → From URL. Google fetches the address from its own servers every few hours, so the instance has to be reachable from the internet.
- **Thunderbird, Nextcloud, Home Assistant** (`calendar` → "Remote calendar"): subscribe to the address.

A calendar app cannot send a header, so this address, and no other, takes its key as `?key=`. An address is easier to lose than a header: it is kept by the calendar app, and by a calendar service when you subscribe there. That is why it gets a key of its own that can read the plan as a calendar and nothing else, not the shopping list, not `…/today`. The server leaves the key out of its access log; a reverse proxy in front of it may log the address. If the address got around, revoke the key "Calendar" in the profile and create a new address.

How often changes arrive is up to the calendar app; the feed asks for a look every hour.

## Connecting vorzimma

From 1.8.0. With `VORZIMMA_URL` set, vorzimma can ask for its key itself instead of having one copied over. The person starts in vorzimma, kochma opens, says in words what vorzimma may do, and asks which household; one tap later both are connected. The key is an ordinary one: listed in the profile under the host of `VORZIMMA_URL`, bound to the person and the household, revoked there or in vorzimma.

How it works, for the curious and for other start pages:

1. The start page opens `/connect#state=…&code_challenge=…&scopes=read,shopping,kitchen` in the browser: `state` is random (16 to 128 characters of `A–Z a–z 0–9 _ -`), `code_challenge` the base64url SHA-256 of a secret it keeps (as in PKCE, `S256`). Both are in the fragment, so no server and no log sees them. With `?via=provider` before the `#`, someone logged out goes straight to the login provider.
2. The person agrees. The browser goes to `VORZIMMA_URL/connected#code=…&state=…`, or with `#error=declined&state=…`. The address is the configured one, never one from the request.
3. The start page's server collects the key, once and within two minutes:

```sh
curl -X POST https://recipes.example.org/api/v1/connect/token -H "Content-Type: application/json" \
  -d '{"code": "…", "code_verifier": "…"}'
# 201 {"token": "ak_…", "scopes": ["read", "shopping", "kitchen"], "group_id": 1, "group_name": "Home", "account": "Alex"}
```

A wrong secret uses the code up. Scopes this version does not know are left out, so an older kochma can be connected with a newer start page. `DELETE /api/v1/connect/token` with the key itself revokes it: that is how a start page ends the connection from its side.

### Inviting somebody from there

From 1.9.0. An admin of a household can let the start page bring others into it: then one invitation, made there, is enough for all the apps of the household.

1. The start page also asks for `invite`. kochma says so in words, and only to an admin of the household chosen; for everybody else the scope is left out of the answer. A key made by hand never has it.
2. When the invited person gets to kochma, the start page's server fetches a one-time link for them with the admin's key. It leads into the household of the key, as a member, and is valid for half an hour:

```sh
curl -X POST https://recipes.example.org/api/v1/connect/invitations -H "Authorization: Bearer ak_…"
# 201 {"token": "…", "expires_at": "2026-12-29T10:30:00"}
```

   If they need another one (the half hour is over, or they broke off), send the earlier link along: `{"instead_of": "<token>"}`. That one stops working, so nobody ever holds two. If somebody already came in with it, there is no other one: the answer is 409 `invite_used`, and they come to `/connect` without a link and log in.

3. It opens `/connect` for them as above, with `&invite=<token>` and, if it likes, `&name=…&username=…` as suggestions. kochma shows one page: which household, what the start page may do, and one button that makes the account (with the login provider or a password), joins and connects. Somebody with an account joins with that one.

At most 20 links a day for each key. It stops working as soon as the owner of the key is no admin of the household any more, or the key is revoked; what it made stands in the security log.

## Errors

Errors come as `{"detail": {"code": "…", "params": {…}, "message": "…"}}`.

| Status | Code | Meaning |
|---|---|---|
| 400 | `connect_code_invalid` | Wrong, used or expired code, or the wrong secret for it: start again |
| 401 | `token_invalid` | Unknown, revoked or expired key, or the account is deactivated |
| 403 | `token_not_allowed` | A key cannot use this address |
| 403 | `token_missing_scope` | The key may not do this (`params.scope`: `read`, `shopping`, `kitchen` or `calendar`) |
| 403 | `token_other_group` | The key is for another household |
| 403 | `admin_only` | Only an admin of the household can invite: the owner of the key is none (any more) |
| 404 | `connect_off` | `VORZIMMA_URL` is not set |
| 404 | `group_not_found` | The person is not (any more) in this household |
| 409 | `changed_elsewhere` | The line or the meal was changed meanwhile; read it again |
| 409 | `invite_used` | `POST /connect/invitations`: somebody already came in with the link that should be replaced |
| 422 | `connect_nothing_known` | None of the scopes asked for exists here |
| 422 | `date_out_of_range` | `date` is neither today nor tomorrow (`params.today`) |
| 422 | `invalid_range` | `to` is before `from` |
| 422 | `range_too_long` | More than 62 days at once |
| 429 | `too_many_attempts` | Too many wrong keys from this address (valid ones go on); wait 15 minutes. With `POST /connect/invitations`: 20 links in a day |

## Stability

From 1.1.0, the first release, the parts other apps rely on are stable until 2.0:

- `GET /api/v1/groups/{id}/today`
- `GET /api/v1/groups/{id}/days`
- the shopping list with a key: `GET`, `POST /api/v1/groups/{id}/shopping`, `PATCH /api/v1/groups/{id}/shopping/{item}`
- the meal plan as a calendar: `GET /api/v1/groups/{id}/plan.ics` (an all-day event per planned meal, as described [above](#the-plan-in-a-calendar))
- `GET /api/health`
- keys (`Authorization: Bearer ak_…`, for the calendar `?key=`) and their scopes `read`, `shopping` and `calendar`
- from 1.9.0, how [vorzimma is connected](#connecting-vorzimma) and lets others in: `POST` and `DELETE /api/v1/connect/token`, `POST /api/v1/connect/invitations`
- the form of errors and the codes in the table above

Within 1.x their addresses, methods, status codes and fields of answers are not removed or renamed, a field that has a value does not become `null`, and a request needs nothing it did not need before. New optional fields of a request, new fields of an answer, new values of `kind` and new addresses and error codes can come in any release; a client should ignore what it does not know.

`GET …/plan` and `GET …/pantry` can be read with a key too, but they answer with what the app's own pages show, and that changes with the app: use them for a look, and `…/today` for what has to keep working. The same goes for the scope `kitchen`: vorzimma uses it and keeps up with it. Everything else under `/api/v1` is the app's own and may change in any release. With `API_DOCS=true` the OpenAPI description at `/api/openapi.json` marks every operation with `x-stability: stable` or `internal`. A test in every build compares the stable API with the one of 1.1.0, and how a start page connects with the one of 1.9.0.

Something that is to go away is first marked as deprecated, in the OpenAPI description and in the changelog, and goes no earlier than 2.0.

The same holds for the settings in [Configuration](configuration.md) (names, meanings and defaults), for the export of a household (format `household-export/1`, readable by every 1.x) and for the data volume: every 1.x opens the database and photos of an earlier 1.x. Going back to an older version is only possible from a backup.
