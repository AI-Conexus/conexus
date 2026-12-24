---
description: Add a connector's OAuth app keys to the Hub from a GitHub environment secret, with no edit on the server.
---

# Give the Hub a connector's OAuth app

Decision: [0057](../decisions/connectors/0057-connections-by-oauth.md). A connector that signs in by
OAuth needs one app, registered by the founder with the return address
`{publicOrigin}/integrations/return`. The Hub reads the keys of every app from one file,
`hub_connector_apps`.

## Add an app

1. Write the whole JSON, every connector's app and not only the new one:

   ```json
   {"<connector id>":{"clientId":"...","clientSecret":"..."}}
   ```

2. Set it as the environment's secret, reading the file so the value never enters your shell history:

   ```sh
   gh secret set HUB_CONNECTOR_APPS --env teste -R AI-Conexus/conexus < apps.json
   ```

   Use `--env production` for the production Hub, and only with the founder's word.
3. Publish. [Publish teste](hub-teste.md) runs on every merge of code; or run the last one again.

## What the publish does

Before `infra/deploy.sh` checks the secrets, it writes the value to
`<etc>/secrets/hub_connector_apps`, owner uid 1000, mode 0400, where `<etc>` is `/etc/conexus-teste`
for `teste` and `/etc/conexus` for production. The folder is root's alone, so Docker writes the
file as root inside the Hub's image. The value goes through standard input, never an argument, and is
never printed or changed: the file is exactly the secret.

First the value goes to a temp file in the same folder, where the Hub's own reader checks it. A
value that is not that JSON ends the publish red, names `HUB_CONNECTOR_APPS` and never quotes it; the
last good file and the running Hub stay. A valid value is renamed into place, so the Hub never reads
half of it. The Hub reads the file at boot, so a publish that finds the same image and template still
writes the secret and, when the file changed, or was written after the running Hub started (an
earlier publish that failed), recreates the Hub. Run `restart.yml` for the same
effect without a publish. A failed write ends the deploy red before the Hub changes.

When the environment has no such secret, or an empty one, the file stays as the server holds it and
the log says `HUB_CONNECTOR_APPS not set in this environment`. That file is only the fallback while
an environment has no secret; `deploy.sh` refuses to run without it, so a new server starts with
`{}`. Never edit it by hand to add an app: the next publish writes the secret over it.

To change an app, set the whole JSON again and publish.
