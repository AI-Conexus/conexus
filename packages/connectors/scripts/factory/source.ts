// U1: the pinned sources of a connector and the evidence each operation stands on.
import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { ConnectorId } from '@conexus/connector-sdk'
import { parse } from 'yaml'
import { z } from 'zod'
import { digestOf, Refused, sha256 } from './canonical.ts'

export const Hex = z.string().regex(/^[0-9a-f]{64}$/)
export const OperationName = z.string().regex(/^[a-z][a-zA-Z0-9]{1,39}$/)

const Source = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/),
  kind: z.enum(['narrative', 'openapi']),
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  path: z.string().min(1),
  sha256: Hex,
})
export type Source = z.infer<typeof Source>

export const Evidence = z.union([
  z.strictObject({
    lines: z.array(z.tuple([z.number().int().min(1), z.number().int().min(1)])).min(1),
  }),
  z.strictObject({ method: z.enum(['get', 'post', 'put', 'patch', 'delete']), path: z.string() }),
])
export type Evidence = z.infer<typeof Evidence>

export const Pins = z.strictObject({
  connector: z.strictObject({ id: ConnectorId, name: z.string().min(1) }),
  sources: z.array(Source).min(1),
  operations: z
    .array(
      z.strictObject({
        id: OperationName,
        source: z.string(),
        evidence: Evidence,
        status: z.enum(['ready', 'review']),
        reason: z.string().optional(),
      }),
    )
    .min(1),
})
export type Pins = z.infer<typeof Pins>

export type Inventory = {
  sources: { id: string; sha256: string }[]
  operations: { id: string; source: string; ref: string; digest: string }[]
}

export function loadJson<T>(schema: z.ZodType<T>, file: string): T {
  const parsed = schema.safeParse(JSON.parse(readFileSync(file, 'utf8')))
  if (!parsed.success) throw new Refused(`${file}: ${z.prettifyError(parsed.error)}`)
  return parsed.data
}

/** The source file at its pinned commit, at the first range of lines when the evidence has lines. */
export function evidenceUrl(
  source: Pick<Source, 'repo' | 'commit' | 'path'>,
  evidence: Evidence,
): string {
  const base = `https://github.com/${source.repo}/blob/${source.commit}/${source.path}`
  const [first] = 'lines' in evidence ? evidence.lines : []
  return first === undefined ? base : `${base}#L${first[0]}-L${first[1]}`
}

function pathPointer(path: string): string {
  return `#/paths/${path.replaceAll('~', '~0').replaceAll('/', '~1')}`
}

function pointerGet(doc: unknown, pointer: string): unknown {
  let node = doc
  for (const part of pointer.slice(2).split('/')) {
    const key = part.replaceAll('~1', '/').replaceAll('~0', '~')
    if (node === null || typeof node !== 'object' || !(key in node))
      throw new Refused(`$ref ${pointer} points at nothing`)
    node = (node as Record<string, unknown>)[key]
  }
  return node
}

/** The nodes an operation reaches through `$ref`, by pointer: a single file, so none may leave it. */
function closureOf(doc: unknown, root: unknown): Record<string, unknown> {
  const found: Record<string, unknown> = {}
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (node === null || typeof node !== 'object') return
    for (const [key, value] of Object.entries(node)) {
      if (key !== '$ref' || typeof value !== 'string') walk(value)
      else if (!value.startsWith('#/'))
        throw new Refused(
          `$ref ${value} leaves the file: the single-file profile does not follow it`,
        )
      else if (!(value in found)) {
        found[value] = null
        found[value] = pointerGet(doc, value)
        walk(found[value])
      }
    }
  }
  walk(root)
  return found
}

function narrativeEvidence(text: string, lines: [number, number][], id: string) {
  const all = text.split('\n')
  const ranges = lines.map(([from, to]) => {
    if (from > to || to > all.length)
      throw new Refused(`${id}: lines ${from}-${to} are not in the source`)
    return { lines: [from, to], sha256: sha256(all.slice(from - 1, to).join('\n')) }
  })
  return { ref: lines.map(([from, to]) => `L${from}-L${to}`).join(','), digest: digestOf(ranges) }
}

function openapiEvidence(doc: unknown, evidence: { method: string; path: string }, id: string) {
  const item = pointerGet(doc, pathPointer(evidence.path)) as Record<string, unknown>
  const node = item[evidence.method]
  if (node === undefined)
    throw new Refused(`${id}: ${evidence.method} ${evidence.path} is not in the source`)
  const root = { node, shared: item.parameters }
  return {
    ref: `${pathPointer(evidence.path)}/${evidence.method}`,
    digest: digestOf({ root, closure: closureOf(doc, root) }),
  }
}

/** Reads each pinned source from `dir`, refuses a file that is not the pin, and digests each operation's evidence. */
export function snapshot(pins: Pins, dir: string): Inventory {
  const texts = new Map<string, string>()
  for (const source of pins.sources) {
    const bytes = readFileSync(join(dir, `${source.id}${extname(source.path)}`))
    if (sha256(bytes) !== source.sha256)
      throw new Refused(`source pin changed: ${source.id}; re-plan`)
    texts.set(source.id, bytes.toString('utf8'))
  }
  const docs = new Map<string, unknown>()
  const operations = pins.operations.map((operation) => {
    const source = pins.sources.find((candidate) => candidate.id === operation.source)
    const text = texts.get(operation.source)
    if (source === undefined || text === undefined)
      throw new Refused(`${operation.id}: source ${operation.source} is not in the pins file`)
    const { evidence } = operation
    if (source.kind === 'narrative' && 'lines' in evidence)
      return {
        id: operation.id,
        source: source.id,
        ...narrativeEvidence(text, evidence.lines, operation.id),
      }
    if (source.kind === 'openapi' && 'method' in evidence) {
      if (!docs.has(source.id)) docs.set(source.id, parse(text))
      return {
        id: operation.id,
        source: source.id,
        ...openapiEvidence(docs.get(source.id), evidence, operation.id),
      }
    }
    throw new Refused(`${operation.id}: the evidence does not fit a ${source.kind} source`)
  })
  return { sources: pins.sources.map(({ id, sha256 }) => ({ id, sha256 })), operations }
}
