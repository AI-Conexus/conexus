// Decision 0071 and security S36: .dependency-cruiser.cjs spreads this rule into its own;
// scripts/rules.test.ts plants one bad file per rule.
module.exports = [
  {
    name: 'kit-doubles-only-in-tests',
    comment:
      "The kit's doubles (@conexus/connectors/testing) load in tests and the recorder, never in a production file (decision 0071, security S36).",
    severity: 'error',
    from: {
      pathNot: ['(^|/)test-[^/]+\\.ts$', '\\.test\\.ts$', '^tests/', '^scripts/record'],
    },
    to: { path: '^packages/connectors/src/testing\\.ts$' },
  },
]
