// The walls of the connector packages (decisions 0056 and 0071, security S36): .dependency-cruiser.cjs
// spreads these rules into its own; scripts/rules.test.ts and scripts/rules-connectors.test.ts plant
// the bad files.
const { readdirSync } = require('node:fs')
const { join } = require('node:path')
// The core a connector is written on, and the connectors over it.
const KIT = '^packages/(connectors|connector-sdk)/'
// The connectors the kit holds: each folder of packages/connectors/src.
const CONNECTORS = readdirSync(join(__dirname, 'packages/connectors/src'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
// The extraction's tests and the helpers they share (test-*.ts) may take the kit's doubles.
const EXTRACTION_TEST = '^apps/extraction/.*(/test-[^/]+|\\.test)\\.ts$'

module.exports = [
  {
    name: 'connectors-kit-stands-alone',
    comment:
      'The connector kit knows no Hub, no other program and no driver, so it can leave (K1).',
    severity: 'error',
    from: { path: '^packages/connectors/' },
    to: {
      path: ['^(apps|packages)/', '(^|node_modules/)(pg|drizzle-orm|fastify|@mastra)(/|$)'],
      pathNot: KIT,
    },
  },
  {
    name: 'connector-sdk-stands-alone',
    comment:
      'The core of the kit knows no connector, no program and no driver, so an author builds on it alone (decision 0056).',
    severity: 'error',
    from: { path: '^packages/connector-sdk/' },
    to: {
      path: ['^(apps|packages)/', '(^|node_modules/)(pg|drizzle-orm|fastify|@mastra)(/|$)'],
      pathNot: '^packages/connector-sdk/',
    },
  },
  {
    name: 'connectors-kit-only-in-the-executor',
    comment: 'Only the Hub subject that opens a credential uses the kit (security S36).',
    severity: 'error',
    // tests/ for the local Hub's double (tests/e2e/live-hub.ts) and the QA; packages/app-sdk/src/ by the next two rules.
    from: {
      pathNot: [
        KIT,
        '^apps/server/src/modules/connectors/',
        '^tests/',
        '^packages/app-sdk/src/',
        // The extraction's adapter reads the kit's index (the next two rules).
        '^apps/extraction/',
        // The recorder runs the Sankhya double's order book under Mastra, to record what the library emits (testing T26).
        '^scripts/record',
      ],
    },
    to: { path: KIT },
  },
  {
    name: 'adapter-reads-only-the-kit-index',
    comment:
      "Decision 0071: the extraction's adapter imports the kit through its index alone (@conexus/connectors), so it holds no line of one connector.",
    severity: 'error',
    from: { path: '^apps/extraction/', pathNot: EXTRACTION_TEST },
    to: { path: KIT, pathNot: '^packages/connectors/src/index\\.ts$' },
  },
  {
    name: 'adapter-tests-read-the-kit-index-and-testing',
    comment:
      "Decision 0071: the adapter's tests also take the kit's doubles, through its testing entry (@conexus/connectors/testing).",
    severity: 'error',
    from: { path: EXTRACTION_TEST },
    to: {
      path: KIT,
      pathNot: '^packages/connectors/src/(index|testing)\\.ts$',
    },
  },
  {
    name: 'adapter-names-no-connector',
    comment:
      "Decision 0071: the extraction's adapter names no connector, whatever the path of its import; the connectors are the folders of the kit.",
    severity: 'error',
    from: { path: '^apps/extraction/' },
    to: { path: `(^|/)(${CONNECTORS.join('|')})(/|\\.|$)` },
  },
  {
    name: 'app-reads-kit-types-only',
    comment:
      "An app's SDK takes only the kit's types, so no line of the kit runs in an app (security S36).",
    severity: 'error',
    from: { path: '^packages/app-sdk/' },
    to: { path: KIT, dependencyTypesNot: ['type-only'] },
  },
  {
    name: 'app-reads-only-the-kit-calls',
    comment:
      "An app's SDK reads the kit through its calls entry alone (@conexus/connectors/calls).",
    severity: 'error',
    from: { path: '^packages/app-sdk/' },
    to: { path: KIT, pathNot: '^packages/connectors/src/calls\\.ts$' },
  },
]
