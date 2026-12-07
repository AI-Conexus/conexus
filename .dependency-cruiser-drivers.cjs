// `pnpm run deps` cruises the two kit packages a second time with the drivers kept in the graph: the
// main config drops every import that resolves into node_modules but Mastra's, so there a real
// `pg` in the kit passes connector-sdk-stands-alone and connectors-kit-stands-alone.
const base = require('./.dependency-cruiser.cjs')

module.exports = {
  ...base,
  options: {
    ...base.options,
    exclude: {
      path: '^(?!.*node_modules/(@mastra|pg|drizzle-orm|fastify)/).*(^|/)(node_modules|dist|coverage)/',
    },
  },
}
