// The web subjects each web subject may import, as measured when the list was written (issue 2044).
// A pair is debt: remove it when its import leaves, and never add one without a card.
// .dependency-cruiser.cjs spreads these rules into its own; scripts/rules.test.ts plants one bad file.
const ALLOWED = {
  access: ['connectors', 'identity'],
  apps: ['projects'],
  connectors: ['identity'],
  // copies -> access: the table page's Permissions tab reads who-reads.tsx (#2192, card #2182).
  // copies -> runs: the Visão geral, the Catálogo and the panel say the day's runs (card #2183).
  copies: ['access', 'apps', 'connectors', 'projects', 'runs', 'treatment'],
  data: ['copies'],
  'model-accounts': ['identity'],
  network: ['identity'],
  'observational-memory': ['model-accounts'],
  operations: ['identity'],
  projects: ['apps', 'connectors', 'identity'],
  // runs -> connectors and treatment: a run's plate, failure sentence and Religar (card #2183).
  runs: ['connectors', 'treatment'],
  treatment: ['connectors'],
}

const SUBJECTS = '^apps/web/src/hub'
const TESTS = ['\\.test\\.tsx?$', '/test-[^/]+\\.tsx?$']

function rule(from, allowed) {
  return {
    name: 'web-subject-imports-only-allowed-subjects',
    comment:
      'A web subject imports only the subjects .dependency-cruiser-web-subjects.cjs lists for it. A test may drive another subject (T5).',
    severity: 'error',
    from: { path: from, pathNot: TESTS },
    to: { path: `${SUBJECTS}/[^/]+/`, pathNot: [`${SUBJECTS}/${allowed}/`, ...TESTS] },
  }
}

module.exports = [
  ...Object.entries(ALLOWED).map(([subject, others]) =>
    rule(`${SUBJECTS}/${subject}/`, `(?:${[subject, ...others].join('|')})`),
  ),
  // A subject with no entry imports no other subject: `$1` is its own name.
  rule(`${SUBJECTS}/(?!(?:${Object.keys(ALLOWED).join('|')})/)([^/]+)/`, '$1'),
]
