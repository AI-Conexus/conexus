// Code C56: the SDK of each provider is imported only by its adapter. .dependency-cruiser.cjs spreads
// these rules into its own; scripts/rules.test.ts plants one bad file per rule.
const SERVER = '^apps/server/src'

module.exports = [
  {
    name: 'neon-sdk-only-in-the-neon-adapter',
    comment: 'C56: only neon.ts imports the Neon SDK.',
    severity: 'error',
    from: { pathNot: `${SERVER}/(platform|infra/neon)/neon\\.ts$` },
    to: { path: '(^|node_modules/)@neon/sdk(/|$)' },
  },
  {
    name: 'neon-http-driver-only-in-its-adapters',
    comment:
      "C56, decision 0043: only the Hub's company-postgres.ts and the dispatcher's db.ts import Neon's HTTP driver.",
    severity: 'error',
    from: {
      pathNot: `(${SERVER}/(platform|infra/neon)/company-postgres\\.ts|^apps/app-dispatcher/src/db\\.ts)$`,
    },
    to: { path: '(^|node_modules/)@neondatabase/serverless(/|$)' },
  },
  {
    name: 'e2b-only-in-the-machine',
    comment:
      "C56, decision 0051: only the agents' machine adapter and templates, packages/agents/src/e2b/, import the E2B SDK and its Mastra sandbox.",
    severity: 'error',
    from: { pathNot: '^packages/agents/src/e2b/' },
    to: { path: '(^|node_modules/)(e2b|@mastra/e2b)(/|$)' },
  },
  {
    name: 'web-calls-the-client-only-from-hub',
    comment:
      'W9: the web calls the Hub only through platform/hub.ts, so it alone imports the client.',
    severity: 'error',
    from: { path: '^apps/web/', pathNot: '^apps/web/src/platform/hub\\.ts$' },
    to: { path: '^packages/client/' },
  },
  {
    name: 'tracing-sdk-only-in-its-adapter',
    comment:
      'C56, decision 0097: the code speaks the OpenTelemetry API; only platform/tracing-sdk.ts, and the tests of what it sends, import what records and sends.',
    severity: 'error',
    from: { pathNot: `(${SERVER}/(platform|infra/tracing)/tracing-sdk|\\.test)\\.ts$` },
    to: {
      path: '(^|node_modules/)@opentelemetry/(sdk-|exporter-|otlp-|instrumentation|resources|context-async-hooks)',
    },
  },
  {
    name: 'aws-sdk-only-in-the-aws-adapter',
    comment:
      'C56, card o-lago-da-empresa-nasce-e-some: only platform/aws.ts imports the SDK of the lakes and its HTTP handler.',
    severity: 'error',
    from: { pathNot: `${SERVER}/(platform|infra/aws)/aws\\.ts$` },
    to: {
      path: '(^|node_modules/)(@aws-sdk/(client-cloudformation|client-s3tables|client-ecs|client-sqs|client-ssm|client-athena|credential-providers)|@smithy/node-http-handler)(/|$)',
    },
  },
]
