# Renaming the product

The product is called "kochma". For a fork or a white-label instance, change:

1. `frontend/src/app/brand.ts`: `APP_NAME`, `APP_SHORT_NAME` (also feeds `index.html` and the web app manifest)
2. `backend/app/config.py`: `APP_NAME`, `APP_SLUG` (file names of exports)
3. Repository and image name `percuro/kochma` in `compose.yaml`, `README.md`, `docs/self-hosting.md` and `.github/ISSUE_TEMPLATE/config.yml`
4. Package names in `frontend/package.json` and `e2e/package.json` (cosmetic)
5. Contact address in `COMMERCIAL.md`
6. For a different look: the colours in `frontend/src/styles/theme.css` (and the two bar colours in `brand.ts`), the app icon `frontend/src/app/icon.svg` (then `node scripts/icons.mjs`) and the mark in `frontend/src/components/BrandMark.tsx`

`git grep -i "kochma"` lists what is left. Internal names such as the session cookie `kochma_session`, the CSRF header `X-Kochma-CSRF`, the browser storage keys `kochma:…` and the database file `kochma.db` stay unchanged so that existing installations keep working.
