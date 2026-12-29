#!/bin/sh
# Takes the shared files of the design language into this app: the styles in five layers, the
# icon set, the contrast test and this app's theme. The copies are checked in, so the app builds
# without access to the design language.
#
#   frontend/scripts/design-pull.sh           the version in design-language.lock again
#   frontend/scripts/design-pull.sh v2        another version (a tag), written into the lock file
#   frontend/scripts/design-pull.sh --check   only compare with the locked version, exit 1 if a copy differs
#
# Source: the repository in DESIGN_REPO (default: the maintainer's, which is private; git uses
# your own login), or a local checkout in DESIGN_DIR to try changes that are not released yet
# (the lock file then stays as it is). Without access, change the copies here and say so in the
# pull request; the maintainer carries the change into the design language.
#
# This file is identical in all apps; it comes from the design language (tools/design-pull.sh).
set -eu
frontend=$(cd "$(dirname "$0")/.." && pwd)
lock="$frontend/design-language.lock"
repo=${DESIGN_REPO:-https://github.com/percuro/design-language.git}

app=$(sed -n 's/^app=//p' "$lock")
locked=$(sed -n 's/^version=//p' "$lock")
check=0
ref=""
for arg in "$@"; do
  case "$arg" in
    --check) check=1 ;;
    -*) echo "usage: $0 [version] [--check]" >&2; exit 2 ;;
    *) ref=$arg ;;
  esac
done
ref=${ref:-$locked}
[ -n "$app" ] && [ -n "$ref" ] || { echo "$lock needs app= and version=" >&2; exit 2; }

if [ -n "${DESIGN_DIR:-}" ]; then
  src=$DESIGN_DIR
  commit=""
else
  src=$(mktemp -d)
  trap 'rm -rf "$src"' EXIT
  git init -q "$src"
  git -C "$src" fetch -q --depth 1 "$repo" "$ref"
  git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
  commit=$(git -C "$src" rev-parse HEAD)
fi

# This script first and then again: it knows which files belong to this version
self="$frontend/scripts/design-pull.sh"
if [ "$check" = 0 ] && ! cmp -s "$src/tools/design-pull.sh" "$self"; then
  cp "$src/tools/design-pull.sh" "$self.new" && mv "$self.new" "$self"
  [ -n "${DESIGN_DIR:-}" ] || rm -rf "$src"
  exec sh "$self" "$@"
fi

status=0
put() { # file in the design language, file in this app
  [ -f "$src/$1" ] || { echo "missing in the design language: $1" >&2; exit 1; }
  if [ "$check" = 1 ]; then
    cmp -s "$src/$1" "$frontend/$2" || { echo "differs from $ref: frontend/$2"; status=1; }
  else
    cmp -s "$src/$1" "$frontend/$2" || {
      mkdir -p "$(dirname "$frontend/$2")"
      cp "$src/$1" "$frontend/$2.new" && mv "$frontend/$2.new" "$frontend/$2"
      echo "updated: frontend/$2"
    }
  fi
}
put shared/tokens.css src/styles/tokens.css
put shared/base.css src/styles/base.css
put shared/components.css src/styles/components.css
put shared/utilities.css src/styles/utilities.css
put shared/tokens.test.ts src/styles/tokens.test.ts
put shared/glass.css src/styles/glass.css
put shared/glass.test.ts src/styles/glass.test.ts
put shared/Icons.tsx src/components/Icons.tsx
put shared/AppearanceChoice.tsx src/components/AppearanceChoice.tsx
put shared/CopyField.tsx src/components/CopyField.tsx
put shared/MoreFields.tsx src/components/MoreFields.tsx
put shared/Options.tsx src/components/Options.tsx
put shared/SettingRow.tsx src/components/SettingRow.tsx
put shared/ShareLink.tsx src/components/ShareLink.tsx
put shared/appearance.ts src/lib/appearance.ts
put shared/appearance.test.ts src/lib/appearance.test.ts
put shared/touch.ts src/lib/touch.ts
put shared/qr.ts src/lib/qr.ts
put shared/qr.test.ts src/lib/qr.test.ts
put shared/words.test.ts src/i18n/words.test.ts
put shared/useSheet.ts src/hooks/useSheet.ts
put shared/useOpenSheet.ts src/hooks/useOpenSheet.ts
put shared/usePageChange.ts src/hooks/usePageChange.ts
put shared/fonts/instrument-sans-latin-wght-normal.woff2 src/assets/fonts/instrument-sans-latin-wght-normal.woff2
put shared/fonts/OFL.txt src/assets/fonts/OFL.txt
put tools/design-pull.sh scripts/design-pull.sh
put "themes/$app.css" src/styles/theme.css

if [ "$check" = 1 ]; then
  [ "$status" = 1 ] || echo "same as $ref"
  exit $status
fi
if [ -n "$commit" ]; then
  cat > "$lock" <<EOF
# The version of the shared design language in this app (frontend/scripts/design-pull.sh)
app=$app
version=$ref
commit=$commit
EOF
  echo "$app now has the design language $ref"
else
  echo "$app has the files of $src; design-language.lock still says $locked"
fi
