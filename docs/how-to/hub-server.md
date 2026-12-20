---
description: Prepare the Hub's server and publish to it.
---

# Set up the Hub server

Decision: [0035](../decisions/platform/0035-publish-through-a-runner-on-the-server.md).

## Prepare the server

1. Reinstall the server with Ubuntu LTS; close every inbound port in the provider's firewall.
2. In GitHub settings, Actions, Runners, add a self-hosted runner; copy its registration token,
   version and checksum.
3. As root, save the Cloudflare tunnel token and the runner registration token each in a root-only
   file (0400 or 0600), then run
   `RUNNER_URL=… RUNNER_VERSION=… RUNNER_SHA256=… TUNNEL_TOKEN_FILE=… RUNNER_TOKEN_FILE=… infra/setup-server.sh`
   and delete both files. It installs Docker, copies the tunnel token to
   `/etc/conexus/secrets/tunnel_token` (0400, folder 0700) and starts the runner as a service of
   `runner`, a user with no login, in the `docker` group. Then set
   [the runner's mirror](apps-edge.md#the-runners-mirror).
4. Make SSH key-only; check `sshd -T` shows `passwordauthentication no`: the main configuration may lack the `Include` that reads a drop-in.
5. Close SSH last, once the provider's console is proved; without one, ask.

## Check the GitHub settings

- Actions, General, fork pull request workflows: require approval for all external contributors.
- Environment `production`, made first: main's workflows run only from `main` and `v*` tags.
- Actions, General, workflow permissions: read only by default.
- Packages: keep the `conexus-hub` image private.

## Cloudflare

Firstmate does this with the founder's key, deleted after: a tunnel, the Hub's public name pointing
to `http://hub:8080`, its DNS record, the token on the server, a Tunnel Health Alert to the founder, and a configuration rule (phase `http_config_settings`) with `disable_rum` for the
Hub's host. Without it the edge injects the Web Analytics beacon, which the Hub's CSP refuses. The key needs Zone Config Rules Edit.

## External monitor

StatusCake, free plan: an HTTP check of `https://<the Hub's name>/api/health` every 5 minutes, e-mailing
the founder. Its free terms for commercial use were not checked; read them at sign-up.

## Database keys

Firstmate writes three direct (not pooled) PostgreSQL addresses as root in `/etc/conexus/secrets`,
owner uid 1000, mode 0400: `hub_database_url`, the Hub login; `hub_mastra_database_url`,
`mastra_runtime` on Mastra's database beside the Hub's; `hub_migration_database_url`, the owner
login, which only `migrate` mounts. `migrate` creates Mastra's database.

## Git and build machines

No code reads Git now; setup still needs these. The founder makes a
private R2 bucket and its key; firstmate writes `hub_git_copy_key` (`<key id> <secret>`), `hub_e2b_api_key` and, in `hub.env`,
`HUB_GIT_COPY_BUCKET` and `HUB_INSTALLATION_ID` (`openssl rand -hex 12`)
([0051](../decisions/apps/0051-builder-machine-git-and-copy-in-r2.md)). Every installation makes its own id and never copies production's `hub.env`.

## Connector app keys

The keys live in the publishing environment's secret `HUB_CONNECTOR_APPS`: the whole JSON,
`{"<connector id>":{"clientId":"...","clientSecret":"..."}}`, one OAuth app per connector
([0057](../decisions/connectors/0057-connections-by-oauth.md)). To add an app, update the whole value
with `gh secret set HUB_CONNECTOR_APPS --env production -R AI-Conexus/conexus`, then publish.
Before it checks the secrets, `deploy.sh` writes the value to `hub_connector_apps` (uid 1000, mode
0400) through Docker as root, with a temp file and a rename; it never prints it. An environment
with no such secret, or an empty one, leaves the file as the server holds it, and the log says so.
The server file is only that fallback: `deploy.sh` refuses to run without it, so firstmate writes it by hand,
uid 1000, mode 0400, until the environment has the secret.

## Session secret and first person

Firstmate writes `hub_session_secret` beside those keys, 32 random characters or more
(`openssl rand -base64 48`); `deploy.sh` refuses to run without it. A new one plus Reiniciar o Hub ends every session. The model accounts' seal keys: [seal-keys](seal-keys.md).

## Para o fundador

- Enquanto o Firstmate grava um segredo no servidor, abra a porta 22 no firewall e feche-a depois. Convites: [hub-mail](hub-mail.md).
- A primeira pessoa: como root no servidor, o Firstmate roda
  `CONEXUS_ENV=production infra/first-person.sh "<nome>" "<e-mail>"`. O link único, válido por 1 hora, aparece só nesse terminal. Rodar de novo dá outro link enquanto não houver senha.

## Publish

Merging a release note publishes ([delivery L17](../../.agents/references/delivery.md)). Publish tags the merge
commit, builds the image, keeps the last ten, builds [the Builder's template](builder-template.md)
from that commit and runs `infra/deploy.sh` with both on the server. A used version or a failed
template ends red; the Hub stays. Keeping ten images needs Admin in the package's Actions access ([apps-edge](apps-edge.md)).

Before the new image starts, `deploy.sh` runs `migrate` for up to 120 seconds, 3 attempts, only when the image
carries the label `conexus.migrate=1`. A failed `migrate` leaves the live Hub as it is and ends the
run red; rerun it once fixed.

## Restart

Actions, Reiniciar o Hub, Run workflow. It runs `migrate` on the live image and restarts the Hub
("Último início" changes). Use it after every database restore:
[hub-database-restore](hub-database-restore.md). If the Hub is not healthy after it, the run ends
red; run Voltar atrás with an earlier version.

Every publish, restart and Voltar atrás recreates the `hub` container: Cloudflare answers 502 for
about 1 to 2 s. A check polling through it expects those 502s and no 500.

## Put back

Actions, Voltar atrás, Run workflow, with a version whose digest main's Publish recorded on the
server, with its template; no record ends red. Running it again changes nothing. An image from
before `v0.2.0` has no label: putting it back skips `migrate`.

## When it fails

- A release that does not start: `deploy.sh` restores the earlier image and the run ends red.
- A silent run: the last `deploy: …` line names the phase that stopped.
- State: `docker compose --file infra/compose.yaml ps`, `docker logs` (no secret in them).
