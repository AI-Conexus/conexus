// Decision 0071 and security S36: .dependency-cruiser.cjs spreads these rules into its own;
// scripts/rules.test.ts plants one bad file per rule.
const TESTS = ['(^|/)test-[^/]+\\.ts$', '\\.test\\.ts$', '^tests/', '^scripts/record']
module.exports = [
  {
    name: 'kit-doubles-only-in-tests',
    comment:
      "The kit's doubles (@conexus/connectors/testing) load in tests and the recorder, never in a production file (decision 0071, security S36).",
    severity: 'error',
    from: { pathNot: TESTS },
    to: { path: '^packages/connectors/src/testing\\.ts$' },
  },
  {
    name: 'sdk-doubles-only-in-tests-and-doubles',
    comment:
      "The core's testing entry (@conexus/connector-sdk/testing) loads in tests, in a connector's double or provider-page reader and in the kit's testing entry, never in a production file (security S36).",
    severity: 'error',
    from: {
      pathNot: [
        ...TESTS,
        '^packages/connectors/src/testing\\.ts$',
        '^packages/connectors/src/[^/]+/(fake[^/]*|spec-source)\\.ts$',
      ],
    },
    to: { path: '^packages/connector-sdk/src/testing\\.ts$' },
  },
]
