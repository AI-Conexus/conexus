---
description: Prepare the test Hub at teste.conexus.fun, check it and create its first person.
---

# Set up the test Hub

Decision: [0087](../decisions/platform/0087-the-test-installation.md). Production is set up by
[hub-server](hub-server.md), and nothing here changes it.

## 1. The founder's preparation

In AWS, the founder creates the administrator login of the test account `<conta-teste>` and its
profile `<perfil-teste>`. With that profile, in `infra/aws/` after `pnpm install --frozen-lockfile`:

1. `aws iam create-service-linked-role --aws-service-name ecs.amazonaws.com`.
2. The preparation, which already holds what the second and third ones added:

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
4. The key of `conexus-hub-chave`.

These are steps 1, 2 (only us-east-2) and 3 of
[the AWS account's preparation](aws-conta-de-laboratorio.md). Its step 5 comes next; steps 4 and 6
replace pieces only the old account had.

In GitHub:

1. Environment `teste`: deployment branches, only `main`.
2. The five variables of that step 5, with `--env teste` and the test account's values.
3. Actions, AWS platform, Run workflow on `main` with `teste`: green.
4. After the first publish, the `conexus-hub-teste` package's Actions access: this repository, role
   Admin.

If the first deploy's `docker pull` is refused for lack of access to the package, give this
repository that Actions access and run the publish again: the image has no
`org.opencontainers.image.source` label linking it to the repository.

## 2. Firstmate's preparation

First create the namespace the apps' token is limited to:
`wrangler dispatch-namespace create conexus-apps-test-hub`.

As root on the server, `install -d -m 0711 /etc/conexus-teste` and
`install -d -m 0700 /etc/conexus-teste/secrets`. Each secret has owner uid 1000 and mode 0400, except
`tunnel_token`, owner uid 65532. `/etc/conexus-teste/hub.env` has owner `runner` and mode 0400. No
value is copied from production.

| In `secrets/` | Where it comes from |
| --- | --- |
| `tunnel_token` | A new tunnel: `teste.conexus.fun` to `http://hub:8080` |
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
| `hub_connector_apps` | `{}` |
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

1. Point [the runner's mirror](apps-edge.md#the-runners-mirror) at `AI-Conexus/conexus`, and check
   that the runner `hub` is online in that repository.
2. Run the last Publish teste again, or wait for the next merge of code.
3. With both Hubs up, note `free -m`, `df -h` and `docker stats --no-stream` on the card.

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
