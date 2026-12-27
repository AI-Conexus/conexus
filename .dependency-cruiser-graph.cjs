// The rules about the graph as a whole and about the packages walled off from it (code C6, web W21
// and V3): no cycle, Base UI, Mastra's ee code, and the folders each source tree holds (C6, W1).
// .dependency-cruiser.cjs owns the paths and spreads these into its own rules.
module.exports = ({ BASE_UI, CSP_MOUNTS, MASTRA_EE, SERVER, WEB }) => [
  {
    name: 'no-circular',
    comment: 'C6: there must not be an import cycle.',
    severity: 'error',
    from: {},
    to: { circular: true },
  },
  {
    name: 'no-mastra-ee',
    comment:
      "Mastra's ee code runs in development without a key and fails its license only in production (M:LICENSE.md:3-9, M:ee/LICENSE:1-5): nothing imports it. L20.",
    severity: 'error',
    from: {},
    to: {
      path: `(^|/)${MASTRA_EE}(/|$)|^@mastra/(core/(agent-builder|auth)/ee|editor)(/|$)`,
    },
  },
  {
    name: 'base-ui-only-in-components-ui',
    comment:
      'W21: @base-ui/react is imported only inside components/ui/; main.tsx and the showcase page mount its CSPProvider (the rule below).',
    severity: 'error',
    from: { path: `${WEB}/`, pathNot: [`${WEB}/components/ui/`, CSP_MOUNTS] },
    to: { path: BASE_UI },
  },
  {
    name: 'base-ui-only-in-components-ui',
    comment: 'W21, V3: outside components/ui/, only the CSPProvider is mounted.',
    severity: 'error',
    from: { path: CSP_MOUNTS },
    to: { path: BASE_UI, pathNot: 'csp-provider' },
  },
  {
    name: 'server-tree-shape',
    comment:
      "C6: apps/server/src holds infra, platform, modules, testing and the program's own files. A file anywhere else would escape the walls.",
    severity: 'error',
    from: {
      path: `${SERVER}/(?!(infra/|platform/|modules/|testing/|(boot|builder-boot|main|openapi-contract)\\.test\\.ts$|(builder-of|central-of|commands|conversations-of|data-lake-of|edge-hub|first-person-arguments|main|reseal|tracing-register)\\.ts$))`,
    },
    to: {},
  },
  {
    name: 'web-tree-shape',
    comment:
      'W1: apps/web/src holds main.tsx, the generated routeTree.gen.ts and the folders routes, features, components, lib, brand, config, locales.',
    severity: 'error',
    from: {
      path: `${WEB}/(?!(main\\.tsx|routeTree\\.gen\\.ts|routes/|features/|components/|lib/|brand/|config/|locales/))`,
    },
    to: {},
  },
]
