# Build the Builder's machine template

The template the Builder's E2B machines start from ([0051](../decisions/0051-builder-machine-git-and-copy-in-r2.md),
[0055](../decisions/0055-apps-on-the-platform-contract.md)). It carries the SDK the Hub's image
expects, so each publish builds both from one commit. It holds the browser CLI and the Builder's skills; there is no check program in it.

## Every publish

The workflow Publish builds the template from the note's merge commit with `node apps/server/src/mastra/agents/builder/e2b/build-template.ts`.
The account's key comes from the repository secret `E2B_API_KEY`, only into that step. The build
prints `HUB_E2B_TEMPLATE=conexus-builder:<commit>`. The deploy starts the Hub with that template
beside the image and records both for Voltar atrás. A failed build fails the run before the
deploy, and the Hub keeps its image and template.

Each machine carries the template it was made from in its mark. On a conversation's next turn, the
Hub kills that conversation's paused machine when its template is not the Hub's, and starts a new
one from `main`, as for a new conversation.

Every publish builds, even when the SDK did not change: the template also depends on
the Node image, and E2B reuses the cached layers
of an unchanged build.

## Try a candidate

A build is a paid call; firstmate runs it.

1. Check out the commit to try.
2. Run `E2B_API_KEY=… node apps/server/src/mastra/agents/builder/e2b/build-template.ts`.
3. Read the last line: `HUB_E2B_TEMPLATE=conexus-builder:<commit>`.
4. Actions, Reiniciar o Hub, Run workflow, with `conexus-builder:<commit>` as the template.

The build is tagged with the commit, so it never replaces a template the Hub runs. To go back, run
Reiniciar o Hub with the earlier template, or Voltar atrás to the release; a release recorded
before templates keeps the live one. The template is never
in `hub.env` or fixed in `infra/compose.yaml`: `deploy.sh` passes it beside the image.
