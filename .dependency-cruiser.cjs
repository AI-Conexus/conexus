// The import law of code C3 to C8, data D19, testing T5 and web W1, W4 to W7, W13. Every rule below names
// the guide rule it enforces; scripts/rules.test.ts plants one bad file per rule.
// A subject is one folder of hub/, platform/ or modules/ on the server, and one folder of hub/ on the web. The server's
// subjects have a door; the web's are walled by .dependency-cruiser-web-subjects.cjs (W4). Revalidate by 2027-04-13.
const SERVER = '^apps/server/src'
const WEB = '^apps/web/src'
// The restructure lands block by block: until its last one, each pattern takes the old folder and the new.
const SUBJECTS = `${SERVER}/(hub|platform|modules)`
// One folder per subject. Two areas hold more than one: the lakehouse's and the agents'.
const SUBJECT = '((?:lakehouse|agents)/[^/]+|[^/]+)'
const INFRA = `${SERVER}/infra`
// The door of a subject is the public.ts at its root, or a public-<name>.tsx there (Node strips no types from .tsx, so public.ts cannot re-export one); a file deeper in is the inside (C4).
const PUBLIC_DOOR =
  '(^|/)(hub|platform|modules)/((lakehouse|agents)/)?[^/]+/(public\\.ts|index\\.ts|public-[a-z]+\\.tsx)$'
// The door of a subject's tables: only a tables.ts (a foreign key) imports it (C8).
const TABLE_DOOR =
  '(^|/)(hub|platform|modules)/((lakehouse|agents)/)?[^/]+/public-(tables|schema)\\.ts$'
// The Postgres schema the agents' subjects share, the one file of an area outside a subject.
const AGENTS_SCHEMA = `${SERVER}/modules/agents/schema\\.ts$`
// The helpers a test shares are the files named test-*.ts, in any folder of the server (T5).
const TEST_HELPER = `${SERVER}/.*/test-[^/]+\\.ts$`
const BASE_UI = '(^|node_modules/)@base-ui/'
// The two pages that mount Base UI's CSPProvider.
const CSP_MOUNTS = `${WEB}/(main|components/showcase/pieces-fixture)\\.tsx$`
const MASTRA_EE = 'node_modules/@mastra/(core/dist/(agent-builder|auth)/ee|editor)'
const DRIVER_MODULES = `${SERVER}/(infra/database/(database|migrate|test-mastra-database)|testing/test-database)\\.ts$`
// The access contract (founder's decision 2A, 2026-11-14): the apps reach the data
// only through packages/contracts/src/data/company-data.ts. Data is the data track's code; the agents and
// apps are their packages.
const DATA = `^(${SERVER}/(hub|modules)/(connectors|copies|lakehouse/ingestion|ontology|data)/|packages/(connectors|connector-sdk)/)`
const AGENTS_AND_APPS = '^packages/(agents|app-sdk|app-contract)/'
// The subjects of hub/ that make the lake: they reach each other, and no other subject reaches them.
const LAKE = `${SERVER}/(hub/(copies|treatment|lake|runs)|modules/lakehouse)/`
// C56: each SDK of a provider only in its adapter.
const ADAPTERS = require('./.dependency-cruiser-adapters.cjs')
const DOUBLES = require('./.dependency-cruiser-doubles.cjs')
const WEB_SUBJECTS = require('./.dependency-cruiser-web-subjects.cjs')
const CONNECTOR_WALLS = require('./.dependency-cruiser-connectors.cjs')
const MASTRA = require('./.dependency-cruiser-mastra.cjs')
const GRAPH_WALLS = require('./.dependency-cruiser-graph.cjs')({
  BASE_UI,
  CSP_MOUNTS,
  MASTRA_EE,
  WEB,
})
const CONTRACT_MIGRATION = require('./.dependency-cruiser-migration.cjs')
  .map((file) => `${SERVER}/${file}\\.ts$`)
  .concat('^packages/app-sdk/src/connectors\\.ts$')

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-loose-file-in-a-subject',
      comment: 'C6: a file in hub/, platform/ or modules/ belongs to a subject folder.',
      severity: 'error',
      from: { path: `${SUBJECTS}/((lakehouse|agents)/)?[^/]+\\.tsx?$`, pathNot: AGENTS_SCHEMA },
      to: {},
    },
    {
      name: 'subject-only-through-public',
      comment:
        'C4: another subject of the server is reached only through its public.ts. A server test is held by T5 below, which also lets it use the test Hub.',
      severity: 'error',
      from: {
        path: `${SUBJECTS}/${SUBJECT}/`,
        pathNot: [`${SERVER}/.*\\.test\\.tsx?$`, TEST_HELPER],
      },
      to: {
        path: `${SUBJECTS}/`,
        pathNot: [`${SERVER}/$1/$2/`, PUBLIC_DOOR, TABLE_DOOR, AGENTS_SCHEMA],
      },
    },
    ...WEB_SUBJECTS,
    {
      name: 'agents-and-apps-reach-data-only-through-the-contract',
      comment:
        'Decision 2A: the agents and apps import nothing of the data but the access contract in @conexus/contracts; CONTRACT_MIGRATION lists the files still to move. Their tests drive the test Hub (T5).',
      severity: 'error',
      from: {
        path: AGENTS_AND_APPS,
        pathNot: [`${SERVER}/.*\\.test\\.tsx?$`, TEST_HELPER, ...CONTRACT_MIGRATION],
      },
      to: { path: DATA },
    },
    {
      name: 'access-reaches-no-owner',
      comment:
        'The access door reads the owners through the ports main.ts hands it (AccessSources), never by import.',
      severity: 'error',
      from: {
        path: `${SERVER}/modules/access/`,
        pathNot: [`${SERVER}/.*\\.test\\.tsx?$`, TEST_HELPER],
      },
      // A foreign key's table object comes by public-tables.ts, which only a tables.ts imports (below).
      to: {
        path: `${SERVER}/(hub|modules)/(connectors|copies|lakehouse/ingestion|data)/`,
        pathNot: TABLE_DOOR,
      },
    },
    {
      name: 'hub-does-not-reach-lake',
      comment:
        "A subject of hub/ outside the lake's own does not import the lake. A foreign key's table object comes by public-tables.ts (C8).",
      severity: 'error',
      from: {
        path: `${SERVER}/(hub|platform|modules)/`,
        pathNot: [LAKE, `${SERVER}/.*\\.test\\.tsx?$`, TEST_HELPER],
      },
      to: { path: LAKE, pathNot: TABLE_DOOR },
    },
    {
      name: 'knowledge-reaches-platform-and-identity-only',
      comment:
        "The company's knowledge, modules/ontology, imports of the server only infra/, identity and itself.",
      severity: 'error',
      from: {
        path: `${SERVER}/(hub|modules)/ontology/`,
        pathNot: [`${SERVER}/.*\\.test\\.tsx?$`, TEST_HELPER],
      },
      to: {
        path: `${SERVER}/`,
        pathNot: `${SERVER}/(infra|platform/identity|(hub|modules)/ontology)/`,
      },
    },
    {
      name: 'describe-lists-only-through-access',
      comment:
        'modules/data/catalog.ts imports nothing of modules/connectors or modules/lakehouse/ingestion, the path issue 1138 took; that it reads only the access door is held by catalogOf taking only access and log.',
      severity: 'error',
      from: { path: `${SERVER}/(hub|modules)/data/catalog\\.ts$` },
      to: { path: `${SERVER}/(hub|modules)/(connectors|copies|lakehouse/ingestion)/` },
    },
    {
      name: 'data-read-only-through-the-recorder',
      comment:
        'The one writer of data.data_read is modules/data/record.ts: no other file imports the table, so no read leaves a row any other way.',
      severity: 'error',
      from: { pathNot: `${SERVER}/(hub|modules)/data/(record|tables|schema)\\.ts$` },
      to: { path: `${SERVER}/(hub|modules)/data/(tables|schema)\\.ts$` },
    },
    {
      name: 'server-root-only-through-public',
      comment:
        'C4: main.ts, conversations-of.ts and first-person-arguments.ts, at the root of the server, reach a subject only through its public.ts.',
      severity: 'error',
      from: { path: `${SERVER}/[^/]+\\.tsx?$`, pathNot: `${SERVER}/.*\\.test\\.tsx?$` },
      to: { path: `${SUBJECTS}/`, pathNot: PUBLIC_DOOR },
    },
    {
      name: 'table-door-only-for-foreign-keys-and-schema',
      comment:
        "C8: a module does not import another owner's table object; the tables leave by public-tables.ts, which only a tables.ts (a foreign key) imports; the schema gatherer reads every tables.ts by its glob.",
      severity: 'error',
      from: { pathNot: `(^|/)tables\\.ts$|${SERVER}/.*/schema\\.ts$` },
      to: { path: TABLE_DOOR },
    },
    {
      name: 'subject-does-not-import-the-agents-settings',
      comment:
        'C4: no subject outside modules/agents/ imports model-accounts/ or network/; main.ts hands them over.',
      severity: 'error',
      from: { path: `${SERVER}/(hub|platform|modules)/(?!agents/)` },
      to: { path: `${SERVER}/modules/agents/((model-accounts|network)/|schema\\.ts$)` },
    },
    {
      name: 'infra-does-not-import-subject',
      comment: 'C7: infra/ holds no subject and imports none.',
      severity: 'error',
      from: { path: `${INFRA}/` },
      to: { path: `${SUBJECTS}/` },
    },
    {
      name: 'platform-does-not-import-module',
      comment:
        'C7: platform/ is what every module uses, so it imports none of them, not even a table for a foreign key. The files named here are debt: the list only shrinks.',
      severity: 'error',
      from: {
        path: `${SERVER}/platform/`,
        pathNot: [
          `${SERVER}/.*\\.test\\.tsx?$`,
          TEST_HELPER,
          `${SERVER}/platform/notifications/(treatment-notices|connection-notices|notifications|schema)\\.ts$`,
          `${SERVER}/platform/operations/(clients|index)\\.ts$`,
        ],
      },
      to: { path: `${SERVER}/(hub|modules)/` },
    },
    {
      name: 'program-imports-program-by-name',
      comment: 'C5: between programs, code imports by package name, never by path.',
      severity: 'error',
      from: { path: '^(apps|packages)/([^/]+)/' },
      to: { path: '^(apps|packages)/', pathNot: ['^$1/$2/'], dependencyTypes: ['local'] },
    },
    {
      name: 'test-enters-through-the-public-door',
      comment:
        'T5: a server test imports main.ts, a public.ts or the test database, never the inside.',
      severity: 'error',
      from: { path: `${SERVER}/(?!infra/).*\\.test\\.tsx?$` },
      to: { path: `${SERVER}/`, pathNot: [`${SERVER}/main\\.ts$`, PUBLIC_DOOR, TEST_HELPER] },
    },
    {
      name: 'infra-test-enters-through-its-own-file',
      comment:
        'T5: an infra test imports main.ts, a public.ts, the test database or the file beside it.',
      severity: 'error',
      from: { path: `${SERVER}/(infra|infra/[a-z]+)/([^/]+)\\.test\\.tsx?$` },
      to: {
        path: `${SERVER}/`,
        pathNot: [`${SERVER}/main\\.ts$`, PUBLIC_DOOR, TEST_HELPER, `${SERVER}/$1/$2\\.tsx?$`],
      },
    },
    {
      name: 'the-edit-piece-is-opened-for-the-route',
      comment:
        'C38 (card #2350): only write-piece.ts opens the common piece of an edit, from the request; a resource imports edit.ts.',
      severity: 'error',
      from: {
        pathNot: [
          `${SERVER}/(platform|infra/edit)/(edit|write-piece)\\.ts$`,
          `${SERVER}/(platform|infra/edit)/edit-open\\.test\\.ts$`,
        ],
      },
      to: { path: `${SERVER}/(platform|infra/edit)/edit-open\\.ts$` },
    },
    {
      name: 'the-pieces-of-a-route-are-built-by-http',
      comment:
        'C38 (card #2350): only http.ts builds the pieces of a route from its contract and its body; its types are free to name.',
      severity: 'error',
      from: { pathNot: `${SERVER}/(platform|infra/http)/http\\.ts$` },
      to: {
        path: `${SERVER}/(platform|infra/edit)/write-piece\\.ts$`,
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'driver-only-in-the-database-modules',
      comment:
        'D19: only database.ts, migrate.ts and the test databases import the PostgreSQL driver.',
      severity: 'error',
      from: { pathNot: DRIVER_MODULES },
      to: { path: '(^|node_modules/)(pg|drizzle-orm/node-postgres)(/|$)' },
    },
    ...ADAPTERS,
    ...DOUBLES,
    ...CONNECTOR_WALLS,
    ...MASTRA,
    ...GRAPH_WALLS,
    {
      name: 'mastra-only-in-its-folder-and-model-accounts',
      comment:
        'Decision 0033 and 0088: @mastra/* is imported only inside modules/agents/mastra/ and modules/agents/model-accounts/ on the server and inside hub/model-accounts/ on the web.',
      severity: 'error',
      from: {
        path: '^apps/(server|web)/src/',
        pathNot:
          '^apps/(server/src/modules/agents/(mastra|model-accounts)|web/src/(hub|features)/model-accounts)/',
      },
      to: { path: '(^|node_modules/)@mastra/' },
    },
    {
      name: 'mastra-only-through-index',
      comment:
        "C4: the server's modules/agents/mastra/ folder is reached only through its index.ts, the entry Mastra documents (founder, 2026-11-29). Its own files and the test helpers read the inside.",
      severity: 'error',
      from: { path: '^apps/', pathNot: [`${SERVER}/modules/agents/mastra/`, TEST_HELPER] },
      to: {
        path: `${SERVER}/modules/agents/mastra/`,
        pathNot: `${SERVER}/modules/agents/mastra/index\\.ts$`,
      },
    },
    {
      name: 'web-tree-shape',
      comment:
        'W1: apps/web/src holds main.tsx, the generated routeTree.gen.ts and the folders routes, hub, components, platform, brand, config, locales.',
      severity: 'error',
      from: {
        path: `${WEB}/(?!(main\\.tsx|routeTree\\.gen\\.ts|routes/|hub/|features/|components/|platform/|lib/|brand/|config/|locales/))`,
      },
      to: {},
    },
    {
      name: 'web-subject-shape',
      comment:
        "W1: a file at the root of a web subject is a test-* helper; the rest goes in the subject's api/, components/, hooks/ or utils/. A screen's text lives in the catalogs of locales/.",
      severity: 'error',
      from: {
        path: `${WEB}/(hub|features)/[^/]+/[^/]+$`,
        pathNot: '/test-[^/]+\\.tsx?$',
      },
      to: {},
    },
    {
      name: 'web-support-does-not-import-subject',
      comment:
        'W5, W13: components/, platform/, brand/ and config/ import no subject and no route.',
      severity: 'error',
      from: { path: `${WEB}/(components|platform|lib|brand|config)/` },
      to: { path: `${WEB}/(hub|features|routes)/` },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'node', 'default', 'types'],
      mainFields: ['module', 'main', 'types'],
    },
    // Packages stay out of the graph except Mastra's, Base UI's and OpenTelemetry's, each a leaf (doNotFollow), so the rules that name them see an import that resolves.
    // .lab/ is a builder's scratch folder, listed in .gitignore: git does not hold it, so it stays out here too (check-suppressions reads git's list).
    exclude: {
      path: '^(?!.*node_modules/(@mastra|@base-ui|@opentelemetry)/).*(^|/)(node_modules|dist|coverage)/|^\\.lab/',
    },
  },
}
