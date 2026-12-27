import { FAILURES } from '@conexus/contracts'
import { problemOf } from './src/platform/fixtures.ts'

/** A fake Hub's reply, as the layout harness gives one: a status and a JSON body. */
type Reply = { status: number; json?: unknown }

/** The value at `path` in a reply's JSON body, or nothing. */
function at(json: unknown, ...path: string[]): unknown {
  let value = json
  for (const key of path) {
    if (value === null || typeof value !== 'object') return undefined
    value = Reflect.get(value, key)
  }
  return value
}

/** How each read by a name finds its row: the read by id it stands for, and where the name sits. */
const READS = [
  {
    by: /^\/api\/companies\/by-nickname\/([^/]+)$/,
    byId: (_: string) => /^GET \/api\/companies\/[^/]+$/,
    name: ['company', 'nickname'],
    missing: 'NOT_FOUND',
  },
  {
    by: /^\/api\/companies\/([^/]+)\/projects\/by-name\/([^/]+)$/,
    byId: (company: string) => new RegExp(`^GET /api/companies/${company}/projects/[^/]+$`),
    name: ['project', 'addressName'],
    missing: 'NOT_FOUND',
  },
  {
    by: /^\/api\/companies\/([^/]+)\/connections\/by-slug\/([^/]+)$/,
    byId: (company: string) => new RegExp(`^GET /api/companies/${company}/connections/[^/]+$`),
    name: ['connection', 'slug'],
    missing: 'CONNECTION_NOT_FOUND',
  },
] as const

/**
 * The Hub's reads by a name (#2136), as the server answers them: the reply to the read by id of the
 * company, Projeto or connection that has that name, so a state gives only the reads by id; not
 * found when no read by id has the name. Nothing for a path that is no read by a name.
 */
export function byName<R extends Reply>(
  replies: Record<string, R>,
  path: string,
): R | Reply | undefined {
  for (const read of READS) {
    const matched = path.match(read.by)
    if (matched === null) continue
    const name = decodeURIComponent(matched.at(-1) ?? '')
    const byId = read.byId(matched.length > 2 ? (matched[1] ?? '') : '')
    const found = Object.entries(replies).find(
      ([key, reply]) => byId.test(key) && at(reply.json, ...read.name) === name,
    )
    if (found !== undefined) return found[1]
    return { status: FAILURES[read.missing].status, json: problemOf(read.missing) }
  }
  return undefined
}
