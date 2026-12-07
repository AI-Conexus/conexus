# 0087. The test installation beside production

Status: Accepted

## Context

A step was first used in production: no installation ran `main` before a release.

## Decision

- The test Hub answers at `teste.conexus.fun`, on production's server, as the Compose project
  `conexus-teste`, with its own database, keys, tunnel and AWS account.
- `publish-teste.yml` publishes it on every push to `main` that changes more than documents or the
  release note. It uses the runner of [0035] behind the hook of [0081], in the GitHub environment
  `teste`, which admits only `main`.
- `CONEXUS_ENV` names the installation and has no default. `infra/environment.sh` owns it and
  refuses any value but `production` and `teste` before Docker is called.
- The image is `ghcr.io/ai-conexus/conexus-hub-teste:<commit>`, built as in [0044], with no tag and
  no Release. The deploy refuses a commit when `main` already has newer code.

Out of it: Reiniciar o Hub and Voltar atrás, since the test Hub only goes forward; and the test edge
with the apps' test address, until M5.

## Criterion

After a merge of code, the test Hub shows that commit and production keeps its version.

## Result

Not run yet: the first merge after the preparation proves it.

## Consequences

- A token with `packages: write` may reach other packages of the same owner whose Actions access
  admits this repository. `scripts/workflows-server.test.ts` holds the publish to its own package.
- Both Hubs share the server's memory, disk and one runner, so their deploys wait for each other.

## Reopens when

The server cannot hold two Hubs, or the test Hub needs to go back a version.

## State

Accepted. Founder, 2026-12-01: "A A B A", where B is the same runner with the environment `teste`.
The edge left for M5 by the founder's
[decision of 2026-12-05](https://github.com/AI-Conexus/conexus/issues/1641#issuecomment-7446576330).

[0035]: 0035-publish-through-a-runner-on-the-server.md
[0044]: 0044-release-image-built-on-a-github-hosted-machine.md
[0081]: 0081-publish-on-the-merge-of-a-release-note.md
