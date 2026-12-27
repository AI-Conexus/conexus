# @conexus/server

The one server program: what every module uses (`src/platform/<subject>/`: companies, people, access, audit), the product (`src/modules/<subject>/`: connectors, the lakehouse, data, projects and apps), the Builder's host (`src/modules/agents/mastra/`, `src/conversations-of.ts`) and `src/infra/` (database, config, Cloudflare, Neon). It also serves `apps/web`. How it works: [knowledge/start](../../knowledge/start/index.md), [the Builder](../../knowledge/apps/builder.md).

Entry: `src/main.ts` wires the subjects and hands the Hub what it needs. Migrations are in `migrations/`, made with `pnpm --filter @conexus/server run generate`.

Test: `pnpm run check:local apps/server/src/<subject>/<file>.test.ts`. A server test enters through the subject's `index.ts` and the test Hub (testing T5); the package script builds first and runs three files at a time, then the files of `SERVER_WIDE` (`scripts/server-shards.ts`) one at a time. A test file that changes a role, or anything else of the whole PostgreSQL server, joins that list, unless it undoes the change inside `withRoleLock` (`testing/test-database.ts`) and every test that reads that state takes the same lock.

Never: reach a subject except through its `index.ts` (code C4); import a module from `platform/`, or a subject from `infra/` (C7); import another owner's table object (C8); import the PostgreSQL driver outside `infra/database/database.ts`, `migrate.ts` and the test databases (data D19); import `@mastra/*` outside `mastra/` and `modules/agents/model-accounts/`, or `mastra/` except through its `index.ts`; edit a migration that reached `main` (data D6, D7); start the Mastra Studio in production ([0084](../../docs/decisions/apps/0084-the-builder-is-a-server-folder-the-studio-is-for-development.md)).
