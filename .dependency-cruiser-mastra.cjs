// The import law of apps/server/src/mastra/agents/. .dependency-cruiser.cjs spreads these rules into its
// own; scripts/rules.test.ts plants one bad file per rule.
const SERVER = '^apps/server/src'
const TEST_HELPER = `${SERVER}/.*/test-[^/]+\\.tsx?$`

module.exports = [
  {
    name: 'builder-knows-no-hub',
    comment:
      'Card u6-construcao: an agent in mastra/agents/ is built from what the host hands it; it never imports the Hub, the harness or the platform.',
    severity: 'error',
    from: { path: `${SERVER}/mastra/agents/`, pathNot: '\\.test\\.tsx?$' },
    to: { path: `${SERVER}/(hub|harness|platform)/` },
  },
  {
    name: 'agent-test-enters-through-its-folder',
    comment:
      'T5: a test in mastra/agents/<agent>/ imports the files of its own agent folder, a public.ts or a test helper, never another subject.',
    severity: 'error',
    from: { path: `${SERVER}/mastra/agents/([^/]+)/.*\\.test\\.tsx?$` },
    to: {
      path: `${SERVER}/`,
      pathNot: [`${SERVER}/mastra/agents/$1/`, `${SERVER}/main\\.ts$`, TEST_HELPER],
    },
  },
]
