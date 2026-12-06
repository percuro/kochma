# Development

```
backend/    FastAPI, SQLAlchemy 2, Alembic, unittest   (Python 3.13)
frontend/   React 19, TypeScript, Vite, TanStack Query, Vitest
e2e/        Playwright end-to-end tests against a running instance
Dockerfile  single image: builds the frontend, serves it and the API (/api) with uvicorn
```

| Where | What |
|---|---|
| `backend/app/services/access.py` | `GroupContext`: the logged-in person in one household; every route of a household starts from it |
| `backend/app/errors.py` | `AppError`: every intended error has a stable `code` and `params` |
| `backend/app/services/ingredient_parser.py`, `unit_catalog.py` | How a line like "200 g flour, sifted" becomes amount, unit, product and note |
| `backend/app/services/quantity.py`, `frontend/src/lib/fraction.ts` | Amounts are exact fractions ("3/2"), never floats |
| `backend/app/services/safe_fetch.py` | The only place that fetches an address a person names |
| `backend/app/services/recipe_ai.py` | The only place that talks to a model: the instructions it gets, the shape it fills in, every way it can fail |
| `frontend/src/lib/shopping-outbox.ts` | The queue that keeps the shopping list working offline |
| `frontend/src/i18n/de.ts`, `en.ts` | All interface texts, including those for error codes |
| `frontend/src/lib/format.ts` | Formatting by language |
| `brand.json` | Product name, read by the interface, the server and the tests (see [renaming.md](renaming.md)) |
| `frontend/src/styles/`, `frontend/src/components/Icons.tsx` | Styles in five layers and the icon set (see [design-language.md](design-language.md)) |
| `frontend/src/app/icon.svg` | App icon; `node scripts/icons.mjs` in `frontend/` writes the files in `public/` (needs `rsvg-convert`) |

A household is a `Group` in the code and `/groups` in the API; the interface says household.

## Backend

```bash
python3.13 -m venv .venv && .venv/bin/pip install -r backend/requirements-dev.txt
cd backend
export DATABASE_URL=sqlite:///./app.db PUBLIC_URL=http://localhost:5173 DEFAULT_TIMEZONE=Europe/Berlin
../.venv/bin/alembic upgrade head
../.venv/bin/uvicorn app.web:application --reload --port 8000   # prints a setup token
```

Set `API_DOCS=true` to get the OpenAPI documentation at `http://localhost:8000/api/docs`. To try e-mail without a mail server, set `MAIL_FROM=App <noreply@example.org>` and `MAIL_DIR=/tmp/mail`: every mail lands there as an `.eml` file.

Tests and checks:

```bash
../.venv/bin/python -m unittest discover -s tests -v
../.venv/bin/ruff check . && ../.venv/bin/ruff format --check .
```

Database changes: edit the models in `app/models/`, then `../.venv/bin/alembic revision --autogenerate -m "…"` and review the generated file in `alembic/versions/`. CI checks that the migrations match the models (`alembic check`).

## Frontend

```bash
cd frontend
npm ci
npm run dev      # http://localhost:5173, proxies /api to the backend on :8000
npm test         # Vitest
npm run lint
npm run build
npm run check:bundle   # size budget of the app start (after the build; also in CI)
```

`PUBLIC_URL` must be the address in the browser (`http://localhost:5173` with the Vite dev server), otherwise changes are rejected by the CSRF protection.

## End-to-end tests

Against the built image (like CI):

```bash
docker build -t app:dev .
docker run -d --name app-e2e -p 8000:8000 -e PUBLIC_URL=http://localhost:8000 app:dev
export E2E_SETUP_TOKEN=$(docker logs app-e2e 2>&1 | grep -E '^    [A-Za-z0-9_-]{20,}$' | tail -1 | tr -d ' ')
cd e2e && npm ci && npx playwright install chromium webkit
E2E_BASE_URL=http://localhost:8000 npx playwright test
```

The mail tests need an instance that writes its mails to a directory the tests can read: start the container with `-e "MAIL_FROM=App <noreply@example.org>" -e MAIL_DIR=/mail -v /tmp/mail:/mail` (the directory writable for the container, e.g. `mkdir -m 777 /tmp/mail`) and set `E2E_MAIL_DIR=/tmp/mail`. Without it they are skipped. The same goes for push notifications: `-e PUSH_DIR=/push -v /tmp/push:/push` and `E2E_PUSH_DIR=/tmp/push`.

The tests of the login through a provider (`oidc.spec.ts`) need Dex next to the instance, both on the host network so browser and backend reach the issuer at the same address:

```bash
docker run -d --name dex --network host -v "$PWD/e2e/oidc/dex.yaml:/etc/dex/config.yaml:ro" \
  ghcr.io/dexidp/dex:v2.46.1 dex serve /etc/dex/config.yaml
docker run -d --name app-e2e --network host -e PUBLIC_URL=http://localhost:8000 -e REGISTRATION=open \
  -e TERMS_URL=https://example.org/terms -e OIDC_ISSUER=http://localhost:5556/dex -e OIDC_CLIENT_ID=app \
  -e OIDC_CLIENT_SECRET=app-e2e-secret -e OIDC_LABEL=Dex app:dev
E2E_OIDC=1 E2E_BASE_URL=http://localhost:8000 npx playwright test
```

Without `E2E_OIDC=1` they are skipped. The tests of the import from a web address serve a recipe page on `localhost:8765` themselves; the instance may only fetch it when started with `-e IMPORT_ALLOWED_HOSTS=localhost` on the host network. Set `E2E_IMPORT=1` then; without it they are skipped. The tests of the import by photo and text (`ai-import.spec.ts`) start a stand-in for the Anthropic API on `localhost:8766`; start the instance with `-e ANTHROPIC_API_KEY=test -e ANTHROPIC_BASE_URL=http://localhost:8766` and set `E2E_AI=1`. The barcode tests (`barcodes.spec.ts`) start a stand-in for Open Food Facts on `localhost:8767`; start the instance with `-e BARCODE_LOOKUP_URL=http://localhost:8767` (and `IMPORT_ALLOWED_HOSTS=localhost`) and set `E2E_BARCODE=1`. The tests of links to other sites (`web-sources.spec.ts`) serve a feed and a recipe page on `localhost:8768`; start the instance with `-e WEB_SOURCES=Testseite=http://localhost:8768/feed.xml` (and `IMPORT_ALLOWED_HOSTS=localhost`) and set `E2E_WEB=1`. They type the number under the barcode; the camera is not part of an automated test. The real client library runs in them, only the address differs; what the real model makes of a real photo is not something a test here can tell. The backend unit tests use an in-process fake provider (`backend/tests/oidc_fake.py`).

The demo tests (`demo.spec.ts`) need an instance of their own with `-e DEMO_MODE=on`, because a demo refuses a database with other accounts; start it on another port (e.g. `-e PUBLIC_URL=http://localhost:8001` and `--port 8001`) and set `E2E_DEMO_URL=http://localhost:8001`. Without it they are skipped.

Accessibility: `design.spec.ts` and `accessibility.spec.ts` scan pages and dialogs with axe (WCAG 2.2 AA), and `screen-reader.spec.ts` holds what a screen reader gets on the shopping list, while cooking, when planning and in the recipe list as ARIA snapshots; see [Accessibility](accessibility.md). Before a release they are checked by hand too: [Manual checks](manual-checks.md).

## All of it locally

`e2e/local.sh` builds the image, starts it with Dex and a demo instance on the host network (ports 8000, 8001 and 5556), and runs both browser projects against it: Chromium directly, WebKit inside the Playwright container (so it also works where WebKit cannot start on the host). It uses Podman, or Docker with `ENGINE=docker`. Run it before opening a pull request; CI runs the same tests.

Without Docker, run `uvicorn app.web:application` with `FRONTEND_DIST=../frontend/dist` (after `npm run build`) and a fresh database instead. The first run creates the account through the setup page; later runs log in (`E2E_USERNAME`/`E2E_PASSWORD`, defaults in `e2e/global-setup.ts`). Every test creates its own group, so tests do not depend on each other.

### Upgrade test

`e2e/upgrade/local.sh` starts an earlier release, creates data through its API (recipes with a photo, the shopping list, a second member, and the pantry and the meal plan where the release has them), then starts the image of the working tree on the same volume. Every row must be unchanged, the instance must still work, and a dump must restore every row. The old images are built from their git tags (`localhost/app-old:<tag>`) and kept for the next run.

```sh
e2e/upgrade/local.sh                  # from v0.1.0-rc.2, v0.3.0-rc.1 and the previous release
e2e/upgrade/local.sh v0.4.0-rc.1      # from one release
```

It uses port 8010 (`PORT`). CI runs it from the first release and from the previous one. `backend/tests/test_migrations.py` does the same for the migrations alone, in a second: a household in the schema of 0.1, upgraded and downgraded again.

## The food composition table

The nutrition values come from two files in `backend/app/data`:

- `bls.tsv.gz`, the extract of the BLS 4.0 the app ships. To build it again (for a new version of the table), download "BLS-Daten" from <https://blsdb.de/bls>, unpack it outside the repository and run:

  ```sh
  python tools/bls/build.py /path/to/BLS_4_0_Daten_2025_DE.xlsx
  ```

  The tool needs only the standard library and writes the same file for the same table. It applies the energy correction of the errata to version 4.0 (`ENERGY_COUNTS_OLSAC_TWICE`; turn it off for a version that carries the corrected values). The Excel file itself (14 MB) does not belong in the repository.
- `nutrition_names.tsv`, the app's own list of kitchen names with their food, typical weights and densities; the format is described at its top. `backend/tests/test_nutrition.py` checks every line against the table, and `backend/tests/data/nutrition_names.tsv` says which product names must and must not be taken for which entry: a name that was matched wrongly gets a line there.

Whoever passes the app on with the extract keeps the attribution in [Nutrition values](nutrition.md#where-the-values-come-from).

## Conventions

- English for code, comments, docs and commit messages.
- Interface texts live in `frontend/src/i18n/de.ts` (the reference) and `en.ts`; TypeScript and `i18n.test.ts` report missing keys. No text in components.
- Errors the API raises on purpose use `AppError(status, code, english_message, **params)`. Add a text for every new code to both language files.
- Formatting goes through `useFormat()` (by language), never through hard-coded locales.
- Every route with an ID in its path must be listed in `backend/tests/test_isolation.py`, and every table with a `group_id` must be emptied by `group_service.delete_group_data`; the tests fail otherwise.
- "Today" comes from the group's time zone or `DEFAULT_TIMEZONE` through the `Clock` dependency (`app/api/dependencies/clock.py`), never from the server clock. Tests replace it with `FixedClock`.
