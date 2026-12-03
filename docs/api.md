# Keys for other apps

Other apps can read a household and write to its shopping list with a key: Home Assistant shows what is for dinner and what runs out, a shortcut on the iPhone puts milk on the list. A key can do nothing else. It cannot log in, change recipes, the pantry or the plan, see the account or the household's settings, or create other keys.

## Creating a key

In the profile, under **Keys for other apps**: give it a name ("Home Assistant"), choose the household and what it may do, and how long it is valid (30, 90 or 365 days, or until revoked). The key is shown once; copy it into the other app. The server keeps only a hash of it.

| May | Allows |
|---|---|
| read | `GET /api/v1/groups/{id}/today`, `/plan`, `/shopping`, `/pantry` |
| write the shopping list | `POST /api/v1/groups/{id}/shopping`, `PATCH /api/v1/groups/{id}/shopping/{item}` |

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

`GET …/today` is made for other apps: today's meals, the open shopping list and what runs out today or tomorrow (or has already), in the household's time zone.

```json
{
  "day": "2026-12-01",
  "meals": [
    { "slot": "Vormittagssnack", "kind": "product", "title": "Apfel", "recipe_id": null, "servings": null, "amount": "1", "unit": null, "done": true },
    { "slot": "Abendessen", "kind": "recipe", "title": "Gulasch", "recipe_id": 12, "servings": 4, "amount": null, "unit": null, "done": false }
  ],
  "shopping": [{ "id": 31, "text": "2 l Milch", "version": 1 }],
  "expiring": [{ "name": "Butter", "best_before": "2026-12-02", "amount": "250", "unit": "g", "leftovers": false }]
}
```

`kind` is `recipe`, `leftovers`, `product` (something from the pantry as it is, with `amount` and `unit`; `unit` null means pieces, `amount` null means "some") or `note` (a free entry such as "eating out"). Amounts are exact numbers as text, `"1/3"` where a decimal would round.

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

A shortcut in the Shortcuts app, for Siri or the home screen:

1. New shortcut, named for example "On the list".
2. **Ask for Input** (Text), prompt "What is missing?".
3. **Get Contents of URL**: `https://<your address>/api/v1/groups/<number>/shopping`, method **POST**, header `Authorization` with `Bearer ak_…`, request body **JSON** with a text field `text` set to *Provided Input*.

"Hey Siri, on the list" then asks what is missing and puts it on the list, without opening the app or Safari. The key stays in the shortcut; anyone with the phone unlocked can use it, so revoke it in the profile when the phone is gone.

## Errors

Errors come as `{"detail": {"code": "…", "params": {…}, "message": "…"}}`.

| Status | Code | Meaning |
|---|---|---|
| 401 | `token_invalid` | Unknown, revoked or expired key, or the account is deactivated |
| 403 | `token_not_allowed` | A key cannot use this address |
| 403 | `token_missing_scope` | The key may not do this (`params.scope`: `read` or `shopping`) |
| 403 | `token_other_group` | The key is for another household |
| 404 | `group_not_found` | The person is not (any more) in this household |
| 409 | `changed_elsewhere` | The line was changed meanwhile; read it again |
| 429 | `too_many_attempts` | Too many wrong keys from this address; wait 15 minutes |

## Stability

Until 1.0 these addresses and fields may still change; the changelog names every change. From 1.0 on they are stable within a major version.
