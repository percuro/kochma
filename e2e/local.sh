#!/usr/bin/env bash
# Build the image and run every end-to-end test against it, like CI does, on this machine.
#
#   e2e/local.sh                 both browsers
#   e2e/local.sh chromium        one of them (chromium or webkit)
#   e2e/local.sh all tests/api.spec.ts   only these tests (further arguments go to Playwright)
#   ENGINE=docker e2e/local.sh   with Docker instead of Podman
#   PORT=8010 e2e/local.sh       when port 8000 is taken (Dex knows 8000 and 8010)
#   E2E_SERVER_LOG=server.log e2e/local.sh   keep what the instance logged
#
# The instance, a demo instance (DEMO_MODE, tests/demo.spec.ts) and Dex run on the host network
# (ports 8000, 8001 and 5556 must be free; with PORT, PORT and PORT+1). Chromium
# runs from e2e/node_modules; WebKit runs inside the Playwright container, so it also works
# on systems where WebKit cannot start. Everything it starts is removed at the end.
set -euo pipefail

engine="${ENGINE:-podman}"
port="${PORT:-8000}"
base="http://localhost:$port"
only="${1:-all}"
shift || true
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
name="app-e2e-$$"
demo="app-demo-e2e-$$"
demo_port=$((port + 1))
demo_base="http://localhost:$demo_port"
dex="dex-e2e-$$"
# SELinux hosts need the label on bind mounts; Docker on other systems ignores it
label=":Z"

cleanup() {
  # E2E_SERVER_LOG=<file> keeps what the instance wrote, to see why a test failed
  if [ -n "${E2E_SERVER_LOG:-}" ]; then "$engine" logs "$name" > "$E2E_SERVER_LOG" 2>&1 || true; fi
  "$engine" rm -f "$name" "$demo" "$dex" > /dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

# With a port taken, the tests would meet whatever answers there
for at in "$port" "$demo_port" 5556; do
  if (exec 3<> "/dev/tcp/127.0.0.1/$at") 2> /dev/null; then
    echo "Port $at is taken by another program" >&2
    exit 1
  fi
done

"$engine" build -q -t app:e2e "$root" > /dev/null
mkdir -m 777 "$work/mail" "$work/push"
"$engine" run -d --name "$dex" --network host \
  -v "$root/e2e/oidc/dex.yaml:/etc/dex/config.yaml:ro,Z" \
  ghcr.io/dexidp/dex:v2.46.1 dex serve /etc/dex/config.yaml > /dev/null
"$engine" run -d --name "$name" --network host -e PUBLIC_URL="$base" \
  -e OIDC_ISSUER=http://localhost:5556/dex -e OIDC_CLIENT_ID=app -e OIDC_CLIENT_SECRET=app-e2e-secret -e OIDC_LABEL=Dex \
  -e REGISTRATION=open -e TERMS_URL=https://example.org/terms -e IMPRINT_URL=https://example.org/imprint \
  -e VORZIMMA_URL=https://home.example.org \
  -e "MAIL_FROM=App <noreply@example.org>" -e MAIL_DIR=/mail -v "$work/mail:/mail$label" \
  -e PUSH_DIR=/push -v "$work/push:/push$label" -e IMPORT_ALLOWED_HOSTS=localhost \
  -e ANTHROPIC_API_KEY=test -e ANTHROPIC_BASE_URL=http://localhost:8766 -e BARCODE_LOOKUP_URL=http://localhost:8767 \
  -e WEB_SOURCES=Testseite=http://localhost:8768/feed.xml \
  app:e2e \
  sh -c "alembic upgrade head && exec uvicorn app.web:application --host 0.0.0.0 --port $port --proxy-headers --forwarded-allow-ips='*'" > /dev/null

# The demo needs a database of its own: it deletes everything but its account every hour
"$engine" run -d --name "$demo" --network host -e PUBLIC_URL="$demo_base" -e DEMO_MODE=on app:e2e \
  sh -c "alembic upgrade head && exec uvicorn app.web:application --host 0.0.0.0 --port $demo_port" > /dev/null

for _ in $(seq 1 60); do
  curl -fsS "$base/api/health" > /dev/null 2>&1 && curl -fsS "$demo_base/api/health" > /dev/null 2>&1 && break
  sleep 1
done
token="$("$engine" logs "$name" 2>&1 | grep -E '^    [A-Za-z0-9_-]{20,}$' | tail -1 | tr -d ' ')"
test -n "$token" || { echo "The instance did not start:"; "$engine" logs "$name"; exit 1; }

export E2E_DEMO_URL="$demo_base"
export E2E_SETUP_TOKEN="$token" E2E_BASE_URL="$base" E2E_OIDC=1 E2E_IMPORT=1 E2E_AI=1 E2E_BARCODE=1 E2E_WEB=1
export E2E_MAIL_DIR="$work/mail" E2E_PUSH_DIR="$work/push"
cd "$root/e2e"
test -d node_modules || npm ci

status=0
if [ "$only" = all ] || [ "$only" = chromium ]; then
  npx playwright test --project=chromium "$@" || status=$?
fi
if [ "$only" = all ] || [ "$only" = webkit ]; then
  version="$(node -p "require('@playwright/test/package.json').version")"
  "$engine" run --rm --network host --ipc=host -v "$root:/work$label" -v "$work:$work$label" -w /work/e2e \
    -e E2E_SETUP_TOKEN -e E2E_BASE_URL -e E2E_DEMO_URL -e E2E_OIDC -e E2E_IMPORT -e E2E_AI -e E2E_BARCODE -e E2E_WEB -e E2E_MAIL_DIR -e E2E_PUSH_DIR \
    "mcr.microsoft.com/playwright:v$version-noble" npx playwright test --project=iphone-webkit "$@" || status=$?
fi
exit "$status"
