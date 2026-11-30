# Renaming the product

The name is in one file: [`brand.json`](../brand.json) at the top of the repository.

```json
{ "name": "kochma", "shortName": "kochma", "slug": "kochma" }
```

- `name` is what the interface, the window title, the web app manifest and the e-mails say.
- `shortName` is the label under the icon on a home screen.
- `slug` is used in the file names of exports (lowercase, no spaces).

The interface reads the file when it is built (`frontend/src/app/brand.ts`), the server when it starts (`backend/app/config.py`), the end-to-end tests when they run. Nothing an installation keeps carries the name: the cookies (`app_session`, `app_oidc`), the header `X-App-CSRF`, the keys in the browser's storage (`app:…`), the database file (`app.db`) and the export formats are neutral. A renamed build therefore works with the data, the sessions and the installed web app of the old one.

What else says the name, for a fork or a white-label instance:

1. Texts: `README.md`, `CHANGELOG.md`, `docs/` and the comments in `compose.yaml` and `.env.example`. `git grep -il kochma` lists them.
2. Repository and image name `percuro/kochma` in `compose.yaml`, `README.md`, `docs/self-hosting.md` and `.github/ISSUE_TEMPLATE/config.yml`.
3. Package names in `frontend/package.json` and `e2e/package.json` (cosmetic).
4. Contact address in `COMMERCIAL.md`.
5. For a different look: the colours in `frontend/src/styles/theme.css` (and the two bar colours in `brand.ts`), the app icon `frontend/src/app/icon.svg` (then `node scripts/icons.mjs`) and the mark in `frontend/src/components/BrandMark.tsx`.
