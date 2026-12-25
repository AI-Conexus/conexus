// facts.json: what a provider's documentation says about each route a connector calls. It sits in the
// connector's folder; `connector-source` writes it and `connector-check` compares the connector with it.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import type { ProviderRequest } from '@conexus/connector-sdk'
import { z } from 'zod'

/** A refusal the tool explains to the person who ran it; the command prints it and exits 1. */
export class Refused extends Error {}

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

/** What a source limits a value to. A limit it does not state is absent, never a limit that passes. */
const LIMITS = {
  min: z.number().optional(),
  max: z.number().optional(),
  // Exclusive ones: the value itself is not allowed.
  above: z.number().optional(),
  below: z.number().optional(),
  values: z.array(z.json()).optional(),
  // It takes a list, and the limits are of each item.
  list: z.literal(true).optional(),
  // The fields of an object, each with its default: the check names them, it reads none inside.
  inside: z.array(z.string()).optional(),
  // The other limits the source writes, by name: the check compares none of them.
  unread: z.array(z.string()).optional(),
}

// What the source says beside the schema, each in words; the check compares none of it.
const ALSO = z.array(z.string()).optional()

export const Says = z.discriminatedUnion('about', [
  z.strictObject({
    about: z.literal('route'),
    bodyRequired: z.literal(true).optional(),
    also: ALSO,
  }),
  z.strictObject({
    about: z.literal('parameter'),
    name: z.string().min(1),
    in: z.enum(['query', 'path', 'header', 'cookie', 'body']),
    required: z.boolean(),
    // This parameter pages the list: it asks which page, or how large.
    pages: z.boolean().optional(),
    default: z.json().optional(),
    // It states no default, and its description speaks of one.
    proseDefault: z.literal(true).optional(),
    also: ALSO,
    ...LIMITS,
  }),
  // Where the answer keeps a list; null when the source shows an answer with no list in it.
  z.strictObject({ about: z.literal('rows'), field: z.string().nullable() }),
  z.strictObject({ about: z.literal('total'), field: z.string() }),
  z.strictObject({ about: z.literal('error'), status: z.string() }),
])
export type Says = z.infer<typeof Says>

/** Every plain value inside a JSON value. */
function plainOf(value: z.core.util.JSONType | undefined): string[] {
  if (value === undefined) return []
  if (value === null || typeof value !== 'object') return [String(value)]
  return Object.values(value).flatMap(plainOf)
}

/** The text holds the word by itself: `10` is not in `100`. */
function holdsWord(text: string, word: string): boolean {
  const literal = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?<![\\p{L}\\p{N}_])${literal}(?![\\p{L}\\p{N}_])`, 'u').test(text)
}

/**
 * The words quoted for a parameter hold its name and each value the fact states, or a page that
 * changed one of them would still read as unchanged.
 */
function unquoted({ says, excerpt }: { says: Says; excerpt: string }): string[] {
  if (says.about !== 'parameter') return []
  const { name, default: byDefault, min, max, above, below, values } = says
  const stated = [byDefault, min, max, above, below, values].flatMap(plainOf)
  // A page may write a thousand as `1,000` or `1.000`, a fact as 1000.
  const plain = excerpt.replace(/(?<=\d)[.,](?=\d{3}(?!\d))/g, '')
  return [name, ...stated].filter(
    (word) => word !== '' && !holdsWord(excerpt, word) && !holdsWord(plain, word),
  )
}

function assertQuoted(stated: { says: Says; excerpt: string }, context: z.core.ParsePayload) {
  for (const word of unquoted(stated))
    context.issues.push({
      code: 'custom',
      message: `the excerpt does not hold "${word}"`,
      input: stated.excerpt,
    })
}

const Fact = z
  .strictObject({
    says: Says,
    // `tool`: read out of an OpenAPI file. `agent`: stated from a text, whose excerpt the tool found.
    by: z.enum(['tool', 'agent']),
    // A web address only: a machine's file path never lands in the repository (S40).
    address: z.url({ protocol: /^https?$/ }),
    date: z.iso.date(),
    excerpt: z.string().min(1),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .refine((fact) => sha256(fact.excerpt) === fact.sha256, 'the SHA-256 is not of the excerpt')
  // The tool's excerpt is the part of the file itself, compared whole by `--check`.
  .check((payload) => {
    if (payload.value.by === 'agent') assertQuoted(payload.value, payload)
  })
export type Fact = z.infer<typeof Fact>

export const RouteName = z.string().regex(/^(GET|POST|PUT|PATCH|DELETE) \/\S*$/)

/** What an agent states from a text: the route, what it says and the words that say it. */
export const Statement = z
  .strictObject({ route: RouteName, says: Says, excerpt: z.string().min(1).max(1000) })
  .check((payload) => assertQuoted(payload.value, payload))
export type Statement = z.infer<typeof Statement>

export const Facts = z.strictObject({
  version: z.literal(1),
  // The addresses the scope card allows, for the API and for the login.
  origins: z.array(z.url()),
  routes: z.record(RouteName, z.array(Fact).min(1)),
  // A source default that a table does not send, answered by a person or an agent.
  answers: z.array(
    z.strictObject({
      table: z.string().min(1),
      parameter: z.string().min(1),
      // The default that was answered for: another one is a new question.
      default: z.json(),
      answer: z.enum(['hides-no-row', 'gate-2']),
      why: z.string().min(1),
    }),
  ),
})
export type Facts = z.infer<typeof Facts>

export function today(): string {
  return new Date().toISOString().slice(0, 10)
}

export const NO_FACTS: Facts = { version: 1, origins: [], routes: {}, answers: [] }

export function parseFacts(text: string, file: string): Facts {
  const parsed = Facts.safeParse(JSON.parse(text))
  if (!parsed.success) throw new Refused(`${file}: ${z.prettifyError(parsed.error)}`)
  return parsed.data
}

export function readFacts(file: string): Facts | undefined {
  return existsSync(file) ? parseFacts(readFileSync(file, 'utf8'), file) : undefined
}

export type Routed = {
  route: string
  /** What the request puts in each `{part}` of the route. */
  parts: { name: string; value: string }[]
}

function matched(route: string, method: string, path: string): Routed | null {
  const [verb = '', template = ''] = route.split(' ')
  if (verb !== method) return null
  const names = [...template.matchAll(/\{([^}]*)\}/g)].map(([, name = '']) => name)
  const literal = template
    .split(/\{[^}]*\}/)
    .map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const found = new RegExp(`^${literal.join('([^/]+)')}$`).exec(path)
  if (found === null) return null
  return { route, parts: names.map((name, at) => ({ name, value: found[at + 1] ?? '' })) }
}

/** The route of the facts a request falls under; a `{part}` of the route takes one segment. */
export function routeFor(
  facts: Facts,
  { method, path }: Pick<ProviderRequest, 'method' | 'path'>,
): Routed | undefined {
  const sent = decodeURIComponent(path)
  return Object.keys(facts.routes)
    .toSorted((one, other) => one.split('{').length - other.split('{').length)
    .map((route) => matched(route, method, sent))
    .find((found) => found !== null)
}
