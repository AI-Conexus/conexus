# @conexus/evals

The régua (card #1724): the questions with their answer key, and how a comparison measures an agent on them. It holds the dataset format (`dataset.ts`), the Hub lake port and the gold check (`lake.ts`, `gold-check.ts`), and the comparison: the driver (`driver.ts`, `pnpm --filter @conexus/evals round`), the scorers (`scorers.ts`), the figure reader (`quantity.ts`), the binary judge for a refusal, a question back and "the data does not hold it" with its calibration (`judge.ts`, `judge-calibration.ts`, `fixtures/judge-calibration.json`, marked by people; the judge is Opus 5.5 and scores only after `pnpm --filter @conexus/evals judge:calibrate` wrote a record at TPR and TNR of 0.90 or more on the marked set, `calibrate-cli.ts`, which in the Hub takes `--arms apps/server/src/commands.ts`, so the Lab's company pays, and a `--ceiling`), the paired statistics (`stats.ts`) and the report text (`report.ts`). The régua grades the text the app shows: there is no answer tool (founder, 2026-12-12). `fixtures/smoke.dataset.json` is 40 questions of a G1 version with their reads frozen; `smoke.test.ts` runs them with a stand-in model and no network.

`dataset.schema.json` is generated from the Zod schema (`pnpm --filter @conexus/evals schema`); the Python generator in `apps/extraction` validates its output against it, and a test fails when the stored file differs.

Test: `pnpm run check:local packages/evals/src/<file>.test.ts`. Give a test that touches Mastra an `InMemoryStore`.

Never: copy the schema into another language; the generator reads the JSON Schema. Never put a company's name, code or number in a dataset (security S40).
