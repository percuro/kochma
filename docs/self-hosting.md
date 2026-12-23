# Self-hosting

You need a Linux host with Docker and Docker Compose, a domain name pointing to it, and a reverse proxy that terminates TLS. HTTPS is required in practice: browsers only allow the service worker and "Add to Home Screen" on secure origins (and `localhost`), and login cookies are marked `Secure` for an `https://` address.

## Install

```bash
mkdir kochma && cd kochma
curl -fsSLO https://raw.githubusercontent.com/percuro/kochma/main/compose.yaml
echo "PUBLIC_URL=https://kitchen.example.org" > .env
docker compose up -d
docker compose logs app
```

The log shows a block like this while no account exists:

```
No account exists yet. Open https://kitchen.example.org/setup and enter this setup token:

    3pX…

```

Open that address, enter the token, your name, a username and a password (at least 12 characters). The token is only valid until the first account exists. A restart without an account issues a new token; use the most recent one. Alternatively create the account on the command line:

```bash
docker compose exec app python -m app.cli.create_user alex --name "Alex"
```

Then create a household in the app and invite the others with a link (*Household* → *Invite someone*). Its first units and aisles are written in the language you use the app in at that moment. Everyone gets their own login; invitation links are valid for 7 days and can be used once.

The container listens on `127.0.0.1:8000` only. Put one of the following reverse proxies in front.

## Reverse proxy

### Caddy (simplest, automatic certificates)

On the host, `/etc/caddy/Caddyfile`:

```
kitchen.example.org {
    reverse_proxy 127.0.0.1:8000
}
```

Or as part of the same Compose project – remove the `ports:` section of the app and add:

```yaml
  caddy:
    image: caddy:2
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    command: caddy reverse-proxy --from kitchen.example.org --to app:8000
    volumes:
      - caddy_data:/data
volumes:
  caddy_data:
```

### Traefik

Labels on the `app` service (remove `ports:`; the app must share a network with Traefik):

```yaml
    labels:
      - traefik.enable=true
      - traefik.http.routers.kochma.rule=Host(`kitchen.example.org`)
      - traefik.http.routers.kochma.entrypoints=websecure
      - traefik.http.routers.kochma.tls.certresolver=letsencrypt
      - traefik.http.services.kochma.loadbalancer.server.port=8000
```

### Nginx Proxy Manager

Add a proxy host for `kitchen.example.org` → scheme `http`, forward host `127.0.0.1` (or the app's container name if NPM shares a Docker network with it), port `8000`; request a Let's Encrypt certificate and enable "Force SSL". To share a network, add a `compose.override.yaml` next to `compose.yaml`:

```yaml
services:
  app:
    networks: [default, proxy]
networks:
  proxy:
    external: true
    name: <the network of your NPM container>
```

### Any other proxy

Forward everything to port 8000 and pass `Host`, `X-Forwarded-For` and `X-Forwarded-Proto`. No path rewriting, no special routes: the app serves both `/api` and the web interface.

## Updates

```bash
docker compose exec -T app python -m app.cli.dump_sql > backup-$(date +%F).sql   # backup first
docker compose pull
docker compose up -d
docker compose logs --tail=50 app
```

Database migrations run automatically when the container starts. The image tag `:1` follows all 1.x releases, which keep what [Stability](api.md#stability) promises; pin a specific version (e.g. `:1.1.0`) if you prefer to update deliberately. The step to a 2.x is always yours. Read the [changelog](../CHANGELOG.md) before updating. Every release is tested as an update from the first release (1.1.0) and from the one before it, with data: nothing is lost and everything still works (see [Development](development.md#upgrade-test)).

Going back to an older release is only possible by restoring a backup.

### Verify the image

Release images are signed with [cosign](https://docs.sigstore.dev/) by the release workflow (keyless, no key to manage) and carry a build provenance attestation:

```bash
cosign verify ghcr.io/percuro/kochma:1.1.0 \
  --certificate-identity-regexp '^https://github.com/percuro/kochma/.github/workflows/release.yml@refs/tags/v' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify oci://ghcr.io/percuro/kochma:1.1.0 --repo percuro/kochma
```

This needs cosign 3 or newer: the signatures are stored in the newer Sigstore bundle format, and cosign 2 answers "no signatures found".

## Backup and restore

All data is on the `data` volume: one SQLite file and, next to it, the directory `photos` with the recipe photos. A backup needs both. Create a consistent plain-SQL dump of the database while the app is running:

```bash
docker compose exec -T app python -m app.cli.dump_sql > kochma.sql
```

The dump is uncompressed on purpose so that deduplicating backup tools such as restic or borg store only the changes. Example nightly cron job with restic:

```cron
30 3 * * * cd /srv/kochma && restic backup --stdin-filename kochma.sql --stdin-from-command -- docker compose exec -T app python -m app.cli.dump_sql
```

The photos are plain files that never change once written (a new photo is a new file), so they can be copied while the app runs:

```bash
docker compose cp app:/data/photos ./photos-backup
```

or back up the volume's `photos` directory directly with your backup tool. Take the photos after the dump: a photo without its row is removed by the app's cleanup, a row without its photo would be a hole.

Restore into an empty data volume (the command refuses to overwrite an existing database):

```bash
docker compose stop app
docker compose run --rm --no-deps app sh -c 'mv /data/app.db /data/app.db.before-restore 2>/dev/null; rm -f /data/app.db-wal /data/app.db-shm'
docker compose run --rm --no-deps -T app python -m app.cli.restore_sql < kochma.sql
docker compose cp ./photos-backup/. app:/data/photos
docker compose up -d
```

Test a restore now and then; a backup you never restored is a hope, not a backup.

## Account management

Accounts are normally created through invitation links: group admins invite people into their group, instance admins can invite people without a group and create password-reset links on the administration page (profile → *Instance administration*). With `REGISTRATION=open`, people can also register themselves. With your own OpenID Connect provider, people can log in there instead of with a kochma password: through an invitation, the registration, by linking their account on the profile page, or automatically; see [Login through your own provider](oidc.md). Everyone can change their password, see and log out their devices, download their data and delete their account on the profile page.

From the command line:

```bash
docker compose exec app python -m app.cli.create_user <name> --name "Display name" [--role admin]
docker compose exec app python -m app.cli.create_user <name> --reset-password   # new password, logs out all devices
docker compose exec app python -m app.cli.set_role <name> admin                 # emergency exit if no admin is left
docker compose exec app python -m app.cli.stats                                 # numbers only, no content
```

### Security log

Instance admins find a security log on the administration page (*Security log*): logins and failed logins, wrong passwords when confirming a change, blocks by the rate limits (login, setup token, invitation links, forgotten password, provider login, registration), new and deleted accounts, changed, set and removed passwords, confirmed and removed e-mail addresses, devices logged out, links with the OpenID Connect provider, roles, deactivations, instance invitations, password-reset links and the warnings before unused accounts are deleted. Changes from the command line are marked as such. Filter by account or to failed attempts only.

- IP addresses are stored only shortened (IPv4 /24, IPv6 /48), and only for failed attempts and blocks. A block is logged once, not every refused request.
- Passwords, tokens and links are never stored, nor usernames that do not exist.
- The usernames involved are copied, so entries stay readable after an account is deleted.
- Entries are kept for `SECURITY_LOG_DAYS` (default 180) and then removed.
- Everyone sees the entries about their own account on the profile page (*Security events*), without the names of instance admins, and finds them in *My data*. Group contents and memberships are in each group's own change log instead.

`app.cli.stats` counts logins, failed attempts and blocks of the last 24 hours.

### Deleting accounts

Deleting an account removes its login, devices and name. What it entered stays in its households under an anonymous name ("Person 12"). Households without any other member are deleted with it; where it was the last admin of a household, the longest-standing member takes over.

## Monitoring

`GET /api/health` returns `{"status": "ok", "version": "…"}` when the app and its database work, otherwise HTTP 503. The image also defines a Docker health check.
