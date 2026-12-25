// Gate 1 of the connector (no real access): each body is the shape Atlassian's documentation shows,
// with every value invented, never a recording of the real service. `shape: 'DOCUMENTATION'` and the
// `page` say so on each file. Testing T29 asks for real recordings: the session with the founder's
// test site (gate 2) replaces each file and its `shape`.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

const Recording = z.object({
  service: z.literal('Jira'),
  connector: z.literal('jira'),
  case: z.string().min(1),
  shape: z.literal('DOCUMENTATION'),
  page: z.url(),
  readAt: z.iso.date(),
  note: z.string().min(1),
  route: z.object({
    method: z.enum(['GET', 'POST']),
    path: z.string().startsWith('/'),
    query: z.array(z.string()),
  }),
  status: z.number().int(),
  replaced: z.array(z.string()),
  body: z.unknown(),
})
type Recording = z.infer<typeof Recording>

export type Case =
  | 'sites-um'
  | 'sites-dois'
  | 'troca'
  | 'renovacao'
  | 'recusa-app'
  | 'recusa-codigo'
  | 'recusa-renovacao'
  | 'recusa-chave-errada'
  | 'recusa-jql'
  | `tarefas-${1 | 2}`
  | 'tarefas-vazia'
  | `projetos-${1 | 2}`
  | 'campos'

const kept = new Map<Case, Recording>()

export function recording(name: Case): Recording {
  const found = kept.get(name)
  if (found !== undefined) return found
  const read = Recording.parse(
    JSON.parse(readFileSync(join(import.meta.dirname, 'recordings', `${name}.json`), 'utf8')),
  )
  kept.set(name, read)
  return read
}

const Issue = z.looseObject({
  id: z.string(),
  key: z.string(),
  fields: z.looseObject({ updated: z.string() }),
})
const Issues = z.object({ issues: z.array(Issue) })
const Projects = z.object({ values: z.array(z.looseObject({ id: z.string() })) })
const Sites = z.array(z.looseObject({ id: z.string(), name: z.string() }))

/** Every issue of the site, as the whole search read it, page after page. */
export function recordedIssues() {
  return ([1, 2] as const).flatMap((page) => Issues.parse(recording(`tarefas-${page}`).body).issues)
}

/** Every project of the site, page after page. */
export function recordedProjects() {
  return ([1, 2] as const).flatMap(
    (page) => Projects.parse(recording(`projetos-${page}`).body).values,
  )
}

/** The one site of the single-site grant: its id is the cloud id in every API path. */
export function recordedSite() {
  const [site] = Sites.parse(recording('sites-um').body)
  if (site === undefined) throw new Error('sites-um holds no site')
  return site
}
