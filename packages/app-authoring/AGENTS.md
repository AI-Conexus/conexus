# @conexus/app-authoring

What the Builder gives a new app: `starter/`, the files a new app begins as a copy of, and `skills/`, the three Agent Skills the Builder reads from disk (`conexus-app-plan`, `conexus-app-build`, `conexus-app-screens`). These skills are the Builder's; the repository's own skills are in `.agents/skills/`. How it is used: [the Builder](../../docs/explanation/apps/builder.md).

Entry: `src/index.ts` exports `starterDir` and `skillsDir`, the paths of the two folders.

Test: `pnpm run check:local packages/app-authoring/src/<file>.test.ts` (`starter.test.ts`, `starter-format.test.ts`, `skills.test.ts`).

Never: add `starter/` to the workspaces (it has its own `package.json` and lock, [0003](../../docs/decisions/platform/0003-repository-shape.md)).
