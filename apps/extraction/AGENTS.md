# apps/extraction

The lake copy task ([0074](../../docs/decisions/lakehouse/0074-python-for-extraction-in-apps-extraction.md)): Python 3.13 with Meltano and the lake target. `src/conexus_extraction/` holds the entry (`entry.py`, the `conexus-copy` command), the target, the machine and the publish step; `contract/` holds the JSON schemas of the copy and treat tasks. `tap/` (`@conexus/tap`) is TypeScript, the adapter over the connector kit. How it runs: [lakehouse](../../docs/explanation/lakehouse/overview.md).

Test: Python in this folder with `uv run pytest -n 4`, `uv run ruff check .` and `uv run mypy .`; `tap/` with `pnpm run check:local apps/extraction/tap/src/<file>.test.ts`. Tests use recorded doubles under `tests/`.

Never: let the tap import the kit except through `@conexus/connectors` (and `@conexus/connectors/testing` in its tests) or name a connector ([0071](../../docs/decisions/connectors/0071-connectors-kit-live-copies-singer.md)); change `contract/` without `contract.py` and `apps/server/src/modules/lakehouse/ingestion/lake-task.ts`, which read it; put company data in a test (security S40).
