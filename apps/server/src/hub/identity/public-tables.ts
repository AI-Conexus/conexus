// The identity's tables, for the foreign keys of the other owners' tables (code C8), and the row
// policies' pieces for a table identity itself writes into: through `public.ts`, a cycle.
export { policy } from './policies.ts'
export { ADMINISTRATOR, company, member, session, team, user } from './tables.ts'
