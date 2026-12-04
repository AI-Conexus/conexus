---
description: Build the machine template the Builder's machines start from.
---

# Build the Builder's machine template

The template the Builder's E2B machines start from ([0051](../decisions/apps/0051-builder-machine-git-and-copy-in-r2.md),
[0055](../decisions/apps/0055-apps-on-the-platform-contract.md)). It holds Node 24, the browser CLI and,
in `/home/user/app`, the starter of `@conexus/app-authoring` with its packages installed by
`npm ci`. It holds no skill and no check program: the Builder reads its skills from the server's
disk.

## Every publish

The workflow Publish builds the template from the note's merge commit with `node packages/agents/src/e2b/build-template.ts`.
The account's key comes from the repository secret `E2B_API_KEY`, only into that step. The build
prints `HUB_E2B_TEMPLATE=conexus-builder:<commit>`. The deploy starts the Hub with that template
beside the image and records both for Voltar atrás. A failed build fails the run before the
deploy, and the Hub keeps its image and template.

Each machine carries the template it was made from in its mark. On a conversation's next turn, the
Hub kills that conversation's paused machine when its template is not the Hub's, and starts a new
one from `main`, as for a new conversation.

Every publish builds: the template depends on the Node image and the starter, and E2B reuses the
cached layers of an unchanged build.

## Try a candidate

A build is a paid call; firstmate runs it.

1. Check out the commit to try.
2. Run `E2B_API_KEY=… node packages/agents/src/e2b/build-template.ts`.
3. Read the last line: `HUB_E2B_TEMPLATE=conexus-builder:<commit>`.
4. Actions, Reiniciar o Hub, Run workflow, with `conexus-builder:<commit>` as the template.

The build is tagged with the commit, so it never replaces a template the Hub runs. To go back, run
Reiniciar o Hub with the earlier template, or Voltar atrás to the release; a release recorded
before templates keeps the live one. The template is never
in `hub.env` or fixed in `infra/compose.yaml`: `deploy.sh` passes it beside the image.
