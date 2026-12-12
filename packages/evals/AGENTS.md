# @conexus/evals

The régua (card #1724): the questions with their answer key, and how a round measures an agent on them. Today it holds the dataset format (`dataset.ts`): the contract of one item and of the file, and the sync into a Mastra dataset by `externalId`.

`dataset.schema.json` is generated from the Zod schema (`pnpm --filter @conexus/evals schema`); the Python generator in `apps/extraction` validates its output against it, and a test fails when the stored file differs.

Test: `pnpm run check:local packages/evals/src/<file>.test.ts`. Give a test that touches Mastra an `InMemoryStore`.

Never: copy the schema into another language; the generator reads the JSON Schema. Never put a company's name, code or number in a dataset (security S40).
