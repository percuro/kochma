#!/usr/bin/env bash
# The upgrade test on this machine: builds the image of the working tree and the images of earlier
# releases from their git tags, then runs run.sh from each of them.
#
#   e2e/upgrade/local.sh                          from v0.1.0-rc.2, v0.3.0-rc.1 and the previous release
#   e2e/upgrade/local.sh v0.4.0-rc.1              from one release
#   ENGINE=docker e2e/upgrade/local.sh            with Docker instead of Podman
#
# Port 8010 (PORT) must be free. Old images are kept (localhost/app-old:<tag>), so a second run is quick.
set -euo pipefail

export ENGINE="${ENGINE:-podman}"
# Not 8000, which the end-to-end tests and other apps on this machine use
export PORT="${PORT:-8010}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"

previous() {
  # The newest release tag that is not the current commit
  git tag --list 'v[0-9]*' --no-contains HEAD --sort=-v:refname | head -1
}

if [ $# -gt 0 ]; then
  bases=("$@")
else
  bases=(v0.1.0-rc.2 v0.3.0-rc.1)
  last="$(previous)"
  case " ${bases[*]} " in *" $last "*) ;; *) bases+=("$last") ;; esac
fi

"$ENGINE" build -q -t app:upgrade . >/dev/null

status=0
for tag in "${bases[@]}"; do
  image="localhost/app-old:$tag"
  if ! "$ENGINE" image exists "$image" 2>/dev/null && ! "$ENGINE" image inspect "$image" >/dev/null 2>&1; then
    tree="$(mktemp -d)"
    git worktree add -q --detach "$tree" "$tag"
    "$ENGINE" build -q -t "$image" "$tree" >/dev/null
    git worktree remove --force "$tree"
  fi
  "$root/e2e/upgrade/run.sh" "$image" app:upgrade || { status=$?; echo "Upgrade from $tag failed" >&2; }
done
exit "$status"
