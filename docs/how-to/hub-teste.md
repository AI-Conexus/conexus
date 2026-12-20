---
description: Prepare the test Hub at teste.conexus.fun, check it and create its first person.
---

# Set up the test Hub

Decision: [0087](../decisions/platform/0087-the-test-installation.md). Production is set up by
[hub-server](hub-server.md); only the runner's mirror, in part 2, touches it.

## 1. The founder's preparation

In AWS, the founder creates the administrator login of the test account `<conta-teste>` and its
profile `<perfil-teste>`. Before each change there, check the account:
`aws sts get-caller-identity --profile <perfil-teste>` shows `<conta-teste>`, or stop. In
`infra/aws/`, after `pnpm install --frozen-lockfile`:

1. `aws iam get-role --role-name AWSServiceRoleForECS --profile <perfil-teste>`. Only on
   `NoSuchEntity`:
   `aws iam create-service-linked-role --aws-service-name ecs.amazonaws.com --profile <perfil-teste>`.
2. The preparation, with the second and third ones in it:

   ```sh
   pnpm exec cdk deploy PreparationStack --profile <perfil-teste> --region us-east-2 \
     --parameters GitHubRepository=AI-Conexus@364463667/conexus@1417749446 \
     --parameters GitHubEnvironment=teste
   ```
3. The bootstrap, only in us-east-2:

   ```sh
   pnpm exec cdk bootstrap aws://<conta-teste>/us-east-2 --profile <perfil-teste> \
     --cloudformation-execution-policies \
     arn:aws:iam::<conta-teste>:policy/conexus-cdk-execucao,arn:aws:iam::<conta-teste>:policy/conexus-cdk-execucao-copia
   ```
4. `aws iam create-access-key --user-name conexus-hub-chave --profile <perfil-teste>`, for
   `/etc/conexus-teste/secrets/hub_aws_credentials`.

Of [the AWS account's preparation](aws-conta-de-laboratorio.md), use only step 5, next.

In GitHub:

1. Environment `teste`: deployment branches, only `main`.
2. Step 5's three variables and two secrets, with `--env teste` and the test account's values.
3. Actions, AWS platform, Run workflow on `main` with `teste`: green.
4. After the first publish, the `conexus-hub-teste` package's Actions access: this repository, role
   Admin.

If the first deploy's `docker pull` is refused for lack of access, give this
repository that Actions access and run the publish again: the image has no
`org.opencontainers.image.source` label.

## 2. Firstmate's preparation

First create the namespace the apps' token is limited to:
`wrangler dispatch-namespace create conexus-apps-test-hub`.

As root on the server, `install -d -m 0711 /etc/conexus-teste` and
`install -d -m 0700 /etc/conexus-teste/secrets`. Each secret has owner uid 1000 and mode 0400, except
`tunnel_token`, owner uid 65532. `/etc/conexus-teste/hub.env` has owner `runner` and mode 0400. No
value is copied from production.

**`/etc/conexus` is production's: write nothing there.** Where a linked page says `/etc/conexus`, use
`/etc/conexus-teste`; where it says Reiniciar o Hub, skip it: that restarts production.

| In `secrets/` | Where it comes from |
| --- | --- |
| `tunnel_token` | A new tunnel: `teste.conexus.fun` to `http://hub:8080`, with its DNS record and `disable_rum` rule ([Cloudflare](hub-server.md#cloudflare)) |
| `hub_database_url`, `hub_mastra_database_url`, `hub_migration_database_url` | A new Neon project, [the same three logins](hub-server.md#database-keys) |
| `hub_neon_api_key` | The Neon organization "Conexus empresas teste" |
| `hub_session_secret` | New: `openssl rand -base64 48` |
| `hub_seal_keys` | New: [seal-keys](seal-keys.md) |
| `hub_app_login_key` | New: `openssl rand -hex 32` |
| `hub_cloudflare_apps_token` | Only `Workers Namespace Editor`, scope "Specified Namespaces": `conexus-apps-test-hub` |
| `hub_tools_access_client_id`, `hub_tools_access_client_secret` | A service token of the Access application on `tools-test-hub.conexusapp.tech` |
| `hub_git_copy_key` | A new private R2 bucket's key |
| `hub_e2b_api_key` | The E2B account |
| `hub_mail_token` | A new [Email Sending token](hub-mail.md) |
| `hub_connector_apps` | `{}` as the fallback; the environment's secret `HUB_CONNECTOR_APPS` replaces it at each publish ([below](#connector-app-keys)) |
| `hub_aws_credentials` | The key of `conexus-hub-chave` in the test account |

| In `hub.env` | Where it comes from |
| --- | --- |
| `HUB_MAIL_API_URL`, `HUB_MAIL_FROM` | [hub-mail](hub-mail.md) |
| `HUB_NEON_ORG_ID` | "Conexus empresas teste" |
| `HUB_CLOUDFLARE_ACCOUNT_ID` | The Cloudflare account |
| `HUB_GIT_COPY_BUCKET` | The new R2 bucket |
| `HUB_INSTALLATION_ID` | New: `openssl rand -hex 12` |
| `HUB_AWS_ACCOUNT` | `<conta-teste>` |
| `HUB_AWS_HUB_ROLE_ARN`, `HUB_AWS_SERVICE_ROLE_ARN` | The test account's roles `conexus-hub` and `conexus-cfn` |
| `HUB_AWS_TEMPLATE_BUCKET` | Output `TemplatesBucket` of the test platform |
| `HUB_AWS_COPY_*` | Outputs `CopyClusterArn`, `CopyTaskFamily`, `CopySubnets`, `CopySecurityGroup`, `CopyQueueUrl` |

`infra/compose.teste.yaml` holds the four public values, `HUB_APPS_DOMAIN` among them.

Then:

1. Only with the founder's word, since it writes in `/etc/conexus` and restarts production's runner:
   steps 1 and 2 of [the runner's mirror](apps-edge.md#the-runners-mirror). Then check that the
   runner `hub` is online in `AI-Conexus/conexus`.
2. Before the first deploy, note `free -m` and `df -h` on the card.
3. Run the last Publish teste again, or wait for the next merge of code.
4. With both Hubs up, note `free -m`, `df -h` and `docker stats --no-stream` on the card.

## 3. The checks, read only

1. `aws iam get-role --role-name conexus-release --profile <perfil-teste>` shows
   `repo:AI-Conexus@364463667/conexus@1417749446:environment:teste`.
2. With the test Hub's Cloudflare token, `GET`
   `https://api.cloudflare.com/client/v4/accounts/<conta>/workers/dispatch/namespaces/conexus-apps-test-hub/scripts/conexus-prova-inexistente`
   answers 404: allowed, and no such script. The same `GET` on `conexus-apps` answers 403. Never send
   a `PUT`, `PATCH`, `POST` or `DELETE` to `conexus-apps`. A 403 on both goes back to the founder.
3. `https://teste.conexus.fun/api/health` answers 200, the test Hub's Estado do Hub shows the merge's
   commit, and `hub.conexus.fun` shows its earlier version.

## 4. The first person

As root on the server, from a checkout of `main`:
`CONEXUS_ENV=teste infra/first-person.sh "<nome>" "<e-mail>"`. The link appears only in that terminal.

## Para o fundador

- Cada merge de código no `main` publica o Hub de teste sozinho. Documentos e a nota não publicam.
- A versão está no Estado do Hub, em `teste.conexus.fun`: o final, depois do `g`, é o commit.
- A produção não muda: só a nota de versão publica `hub.conexus.fun`.

## Connector app keys

To add a connector's OAuth app, set the whole JSON in the environment and publish: `gh secret set
HUB_CONNECTOR_APPS --env teste -R AI-Conexus/conexus`, with
`{"<connector id>":{"clientId":"...","clientSecret":"..."}}` as the value
([0057](../decisions/connectors/0057-connections-by-oauth.md)). The deploy writes it to
`/etc/conexus-teste/secrets/hub_connector_apps` (owner uid 1000, mode 0400) before it checks the
secrets. With no such secret, or an empty one, the file on the server stays as it is, so the `{}`
above holds only until the environment has the secret. Never edit that file by hand to add an app.
