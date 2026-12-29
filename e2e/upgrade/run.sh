#!/usr/bin/env bash
# Upgrade test: an instance of an earlier release gets data, then the new image starts on the same
# volume. Everything that existed must still be there and work.
#
#   e2e/upgrade/run.sh localhost/app-old:v1.1.0 app:e2e
#
# Creates data only with API calls that exist since 0.1; the pantry (0.3) and the meal plan (0.4)
# get data when the old release has them. ENGINE (default docker), PORT (default 8000).
set -euo pipefail

FROM_IMAGE=${1:?usage: run.sh <old image> <new image>}
TO_IMAGE=${2:?usage: run.sh <old image> <new image>}
ENGINE=${ENGINE:-docker}
PORT=${PORT:-8000}
BASE="http://localhost:$PORT"
NAME=app-upgrade
VOLUME=app-upgrade-data
PASSWORD="upgrade-test-password-1"
SAM_PASSWORD="upgrade-test-password-2"

remove_instance() {
  $ENGINE rm -f "$NAME" >/dev/null 2>&1 || true
  $ENGINE volume rm -f "$VOLUME" >/dev/null 2>&1 || true
}
remove_instance
WORK=$(mktemp -d)
JAR="$WORK/cookies"
trap 'remove_instance; rm -rf "$WORK"' EXIT
trap 'echo "Failed in line $LINENO: $BASH_COMMAND" >&2' ERR

log() { printf '\n== %s\n' "$*"; }

start() {
  $ENGINE run -d --name "$NAME" --network host -v "$VOLUME:/data" -e PUBLIC_URL="$BASE" -e PUSH=off "$1" \
    sh -c "alembic upgrade head && exec uvicorn app.web:application --host 127.0.0.1 --port $PORT" >/dev/null
  for _ in $(seq 1 60); do
    if curl -fsS "$BASE/api/health" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  $ENGINE logs "$NAME"
  echo "$1 did not become healthy" >&2
  exit 1
}

stop() {
  $ENGINE stop -t 20 "$NAME" >/dev/null
  $ENGINE rm "$NAME" >/dev/null
}

# A JSON request with the session cookie and the CSRF header; prints the body, fails on HTTP errors
api() {
  local method=$1 path=$2 body=${3:-} jar=${4:-$JAR}
  local args=(-fsS -X "$method" -b "$jar" -c "$jar" -H "X-App-CSRF: 1" -H "Origin: $BASE")
  if [ -n "$body" ]; then args+=(-H "Content-Type: application/json" --data "$body"); fi
  curl "${args[@]}" "$BASE/api$path"
}

# The HTTP status of a GET (to ask whether the old release has a feature)
status() { curl -s -o /dev/null -w '%{http_code}' -b "$JAR" "$BASE/api$1"; }

json() { python3 -c "import json, sys; data = json.load(sys.stdin); print($1)"; }

# Asserts a Python expression about the JSON on stdin (``data``); shows the value when it fails
check() {
  python3 -c "
import json, sys
data = json.load(sys.stdin)
value = $1
if value != $2:
    sys.exit(f'Expected {$2!r}, got {value!r}: $1')"
}

# Every row of every table by the columns the old release has: before the upgrade the columns are
# written to /data/upgrade-columns.json, afterwards the same columns are read again
snapshot() {
  $ENGINE exec -i "$NAME" python - "$1" <<'PY'
import json
import sqlite3
import sys

db = sqlite3.connect("file:/data/app.db?mode=ro", uri=True)
store = "/data/upgrade-columns.json"
# Tables an update removes on purpose: 0.8.0-rc.9 drops what was "not for us" in the recipe catalogue
GONE = {"catalog_dismissals"}
if sys.argv[1] == "record":
    tables = [
        name
        for (name,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
        if not name.startswith("sqlite_") and name != "alembic_version" and name not in GONE
    ]
    columns = {table: [row[1] for row in db.execute(f'PRAGMA table_info("{table}")')] for table in tables}
    # The meals of a day may grow with an update (0.8.0-rc.2 adds breakfast and two snacks, and
    # numbers their order anew): the meals there before are compared, without their position
    if "meal_slots" in columns:
        columns["meal_slots"].remove("position")
    last = {"meal_slots": db.execute('SELECT max(id) FROM meal_slots').fetchone()[0] or 0} if "meal_slots" in columns else {}
    with open(store, "w") as file:
        json.dump({"columns": columns, "last": last}, file)
else:
    with open(store) as file:
        saved = json.load(file)
    columns, last = saved["columns"], saved["last"]
for table, names in columns.items():
    where = f" WHERE rowid <= {int(last[table])}" if table in last else ""
    rows = db.execute(f"SELECT {', '.join(f'{chr(34)}{n}{chr(34)}' for n in names)} FROM \"{table}\"{where} ORDER BY rowid")
    print(table, rows.fetchall())
PY
}

day() { date -u -d "$1 days" +%F; }

log "Start $FROM_IMAGE"
start "$FROM_IMAGE"
token=$($ENGINE logs "$NAME" 2>&1 | grep -E '^    [A-Za-z0-9_-]{20,}$' | tail -1 | tr -d ' ')
test -n "$token"

log "Create data with $FROM_IMAGE"
api POST /v1/setup "{\"token\": \"$token\", \"username\": \"upgrade\", \"display_name\": \"Uli\", \"password\": \"$PASSWORD\"}" >/dev/null
api POST /v1/auth/login "{\"username\": \"upgrade\", \"password\": \"$PASSWORD\"}" >/dev/null
gid=$(api POST /v1/groups '{"name": "Familie Upgrade"}' | json 'data["id"]')

# A second member through a household link
invite=$(api POST "/v1/groups/$gid/invites")
invite_token=$(echo "$invite" | json 'data.get("token") or data["url"].rsplit("#", 1)[-1].rsplit("/", 1)[-1]')
sam_jar="$WORK/sam"
api POST /v1/invites/accept \
  "{\"token\": \"$invite_token\", \"username\": \"sam\", \"display_name\": \"Sam\", \"password\": \"$SAM_PASSWORD\"}" \
  "$sam_jar" >/dev/null

api POST "/v1/groups/$gid/aisles" '{"name": "Kühlregal"}' >/dev/null
recipe=$(api POST "/v1/groups/$gid/recipes" '{"title": "Fladenbrot", "servings": 4, "prep_minutes": 20,
  "tags": ["Brot"], "notes": "Vom Upgrade-Test",
  "ingredients": [{"text": "500 g Mehl, gesiebt", "section": "Teig"}, {"text": "2 Becher Joghurt", "section": "Teig"},
    {"text": "1 Prise Salz"}, {"text": "Olivenöl zum Bestreichen", "section": "Belag"}],
  "steps": ["Alles verkneten.", "20 Minuten backen."]}' | json 'data["id"]')
api POST "/v1/groups/$gid/recipes" '{"title": "Tomatensalat", "servings": 2,
  "ingredients": [{"text": "4 Tomaten"}, {"text": "1 rote Zwiebel"}], "steps": ["Schneiden, salzen."]}' >/dev/null
# A photo, made inside the container (Pillow is there since 0.1)
$ENGINE exec "$NAME" python -c "
from PIL import Image
Image.new('RGB', (640, 480), (200, 90, 40)).save('/tmp/photo.jpg', 'JPEG')"
$ENGINE cp "$NAME:/tmp/photo.jpg" "$WORK/photo.jpg"
curl -fsS -X POST -b "$JAR" -H "X-App-CSRF: 1" -H "Origin: $BASE" -H "Content-Type: image/jpeg" \
  --data-binary "@$WORK/photo.jpg" "$BASE/api/v1/groups/$gid/recipes/$recipe/photos" >/dev/null
api POST "/v1/groups/$gid/recipes/$recipe/cooked" '{"servings": 2}' >/dev/null
api POST "/v1/groups/$gid/shopping" '{"text": "1 l Milch"}' >/dev/null
ticked=$(api POST "/v1/groups/$gid/shopping" '{"text": "Butter"}' "$sam_jar")
ticked_id=$(echo "$ticked" | json 'data["id"]')
ticked_version=$(echo "$ticked" | json 'data["version"]')
api PATCH "/v1/groups/$gid/shopping/$ticked_id" "{\"checked\": true, \"version\": $ticked_version}" >/dev/null

has_pantry=no
if [ "$(status "/v1/groups/$gid/locations")" = 200 ]; then
  has_pantry=yes
  # Since 1.9 a new household starts without the pantry, and one that does not use it shows no stock
  if api GET "/v1/groups/$gid" | json '"uses_pantry" in data' | grep -q True; then
    api PATCH "/v1/groups/$gid" '{"uses_pantry": true}' >/dev/null
  fi
  api POST "/v1/groups/$gid/pantry/purchase" "{\"text\": \"1 kg Mehl\", \"best_before\": \"$(day 90)\"}" >/dev/null
  api POST "/v1/groups/$gid/pantry/purchase" "{\"text\": \"500 g Butter\", \"best_before\": \"$(day 10)\"}" >/dev/null
  flour=$(api GET "/v1/groups/$gid/products" | json '[p["id"] for p in data if p["name"] == "Mehl"][0]')
  undo=$(api POST "/v1/groups/$gid/pantry/consume" "{\"product_id\": $flour, \"amount\": \"100\"}" | json 'data["batch"]')
  api POST "/v1/groups/$gid/pantry/log/$undo/undo" >/dev/null
  api POST "/v1/groups/$gid/pantry/consume" "{\"product_id\": $flour, \"amount\": \"250\"}" >/dev/null
fi

has_plan=no
if [ "$(status "/v1/groups/$gid/meal-slots")" = 200 ]; then
  has_plan=yes
  slot=$(api GET "/v1/groups/$gid/meal-slots" | json 'data[-1]["id"]')
  api POST "/v1/groups/$gid/plan/entries" "{\"day\": \"$(day 1)\", \"slot_id\": $slot, \"kind\": \"recipe\",
    \"recipe_id\": $recipe, \"servings\": 4}" >/dev/null
  api POST "/v1/groups/$gid/plan/entries" "{\"day\": \"$(day 2)\", \"slot_id\": $slot, \"kind\": \"note\",
    \"note\": \"Auswärts\"}" >/dev/null
  api POST "/v1/groups/$gid/recipes/$recipe/cooked" '{"servings": 4, "leftovers": {"servings": 2}}' >/dev/null
fi
# The recipe catalogue of 0.8 (gone since 0.8.0-rc.9): a recipe saved from it, another marked "not for us"
has_catalog=no
if [ "$(status "/v1/groups/$gid/discover/suggestions")" = 200 ]; then
  has_catalog=yes
  wikibooks=$(api GET "/v1/groups/$gid/discover/suggestions" | json '" ".join([r["id"] for r in data["recipes"] if r["id"].startswith("wb-")][:2])')
  from_catalog=${wikibooks%% *}
  taken=$(api POST "/v1/groups/$gid/recipes" "{\"title\": \"Aus dem Katalog\", \"catalog_id\": \"$from_catalog\"}" | json 'data["id"]')
  api PUT "/v1/groups/$gid/discover/${wikibooks##* }/dismissed" >/dev/null
fi
echo "pantry: $has_pantry, plan: $has_plan, catalogue: $has_catalog"

api GET "/v1/groups/$gid/export.json" | json 'json.dumps({k: len(v) for k, v in data.items() if isinstance(v, list)}, sort_keys=True)' \
  > "$WORK/export-before"
snapshot record >/dev/null
before=$(snapshot read)
stop

log "Upgrade to $TO_IMAGE"
start "$TO_IMAGE"
$ENGINE exec "$NAME" alembic current 2>&1 | tee "$WORK/current"
grep -q "(head)" "$WORK/current"
after=$(snapshot read)
if [ "$before" != "$after" ]; then
  echo "Data changed by the upgrade" >&2
  diff <(echo "$before") <(echo "$after") >&2 || true
  exit 1
fi
echo "Rows unchanged"

log "Use the upgraded instance"
rm -f "$JAR" "$sam_jar"
api POST /v1/auth/login "{\"username\": \"upgrade\", \"password\": \"$PASSWORD\"}" >/dev/null
api POST /v1/auth/login "{\"username\": \"sam\", \"password\": \"$SAM_PASSWORD\"}" "$sam_jar" >/dev/null
api GET "/v1/groups/$gid" | check 'sorted(m["username"] for m in data["members"])' "['sam', 'upgrade']"
# Both members eat with the household (0.7)
api GET "/v1/groups/$gid/eaters" | check '[(e["member"], e["dislikes"]) for e in data]' "[(True, []), (True, [])]"

# The recipe with its sections, steps, tag and photo; the photo file is still served
api GET "/v1/groups/$gid/recipes/$recipe" > "$WORK/recipe"
check '[i["section"] for i in data["ingredients"]]' "['Teig', 'Teig', None, 'Belag']" < "$WORK/recipe"
check '(len(data["steps"]), data["tags"], len(data["photos"]))' "(2, ['Brot'], 1)" < "$WORK/recipe"
file=$(json 'data["photos"][0]["file"]' < "$WORK/recipe")
curl -fsS -o /dev/null -b "$JAR" "$BASE/api/v1/groups/$gid/photos/$file"

# Households from before the pantry and the plan got their places and meals, once
api GET "/v1/groups/$gid/locations" | check 'len(data)' 3
# Lunch and dinner from 0.4, breakfast and two snacks from 0.8.0-rc.2, in the order of a day
api GET "/v1/groups/$gid/meal-slots" | check '[s["kind"] for s in data]' "['breakfast', 'snack', 'main', 'snack', 'main']"

# The shopping list: Sam's ticked line is still ticked; writing works
api GET "/v1/groups/$gid/shopping" | check '("Butter", True) in [(i["product"]["name"], i["checked"]) for i in data["items"]]' True
api POST "/v1/groups/$gid/shopping" '{"text": "3 Eier"}' "$sam_jar" >/dev/null
if [ "$has_pantry" = yes ]; then
  api GET "/v1/groups/$gid/pantry" | check '[p["total"] for p in data["products"] if p["product"]["name"] == "Mehl"]' "['750']"
fi
api POST "/v1/groups/$gid/pantry/purchase" '{"text": "6 Eier"}' >/dev/null
api GET "/v1/groups/$gid/plan" >/dev/null
# The recipe catalogue of 0.8 is gone, and what was "not for us" with it. A recipe saved from it
# stays, with what its licence asks to be named; the links to other sites answer
[ "$(status "/v1/groups/$gid/discover/suggestions")" = 404 ]
api GET "/v1/groups/$gid/web/sources" | check 'isinstance(data, list)' True
if [ "$has_catalog" = yes ]; then
  api GET "/v1/groups/$gid/recipes/$taken" \
    | check '(data["catalog_id"], data["source_license"], data["source_name"], bool(data["source_url"]), bool(data["source_credit"]))' \
      "('$from_catalog', 'CC BY-SA 4.0', 'Wikibooks', True, True)"
fi

# The export still has everything (lists only grow by what the new release adds)
api GET "/v1/groups/$gid/export.json" | json 'json.dumps({k: len(v) for k, v in data.items() if isinstance(v, list)}, sort_keys=True)' \
  > "$WORK/export-after"
python3 - "$WORK/export-before" "$WORK/export-after" <<'PY'
import json
import sys

before, after = (json.load(open(path)) for path in sys.argv[1:])
# Written after the upgrade: one line on the list, one purchase (a product, stock, a journal line);
# from 0.4 to 0.8 the update adds breakfast and two snacks to lunch and dinner
grown = {"shopping_list": 1, "stock": 1, "stock_log": 1, "products": 1, "meal_slots": 3}
for key, count in before.items():
    expected = count + grown.get(key, 0)
    assert after.get(key, 0) >= count and after.get(key, 0) <= expected, f"{key}: {count} -> {after.get(key)}"
print("The export has everything")
PY

log "Dump and restore the upgraded instance"
$ENGINE exec "$NAME" sh -c 'python -m app.cli.dump_sql > /tmp/dump.sql'
$ENGINE exec "$NAME" sh -c 'python -m app.cli.restore_sql --target /tmp/restored.db < /tmp/dump.sql' >/dev/null
$ENGINE exec -i "$NAME" python - <<'PY'
import sqlite3

live = sqlite3.connect("file:/data/app.db?mode=ro", uri=True)
restored = sqlite3.connect("/tmp/restored.db")
query = "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
for (table,) in live.execute(query):
    counts = [db.execute(f'SELECT count(*) FROM "{table}"').fetchone()[0] for db in (live, restored)]
    assert counts[0] == counts[1], f"{table}: {counts}"
print("The dump restores every row")
PY

log "Upgrade from $FROM_IMAGE passed"
