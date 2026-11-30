// The import law of the agents' package. .dependency-cruiser.cjs spreads these rules into its own;
// scripts/rules.test.ts plants one bad file per rule. That an agent never imports the Hub is
// program-imports-program-by-name: the server exports nothing a package can name.
const AGENTS = '^packages/agents/src'

module.exports = [
  {
    name: 'agent-test-enters-through-its-folder',
    comment:
      "T5: a test in packages/agents/src/<agent>/ imports the files of its own agent folder, the agents' shared machine folder (e2b/) or the package's door, never another agent.",
    severity: 'error',
    from: { path: `${AGENTS}/([^/]+)/.*\\.test\\.tsx?$` },
    to: {
      path: `${AGENTS}/`,
      pathNot: [`${AGENTS}/$1/`, `${AGENTS}/e2b/`, `${AGENTS}/(index|testing)\\.ts$`],
    },
  },
]
