// What an OpenAPI file says about one operation, each statement with the node it was read from.
import { z } from 'zod'
import { Refused, RouteName, Says } from './facts.ts'
import type { Api, Placed, Shape } from './schema.ts'
import { itemOf, kindOf, propertiesOf, read, shapeOf, speaksOfDefault } from './schema.ts'

const Content = z.record(z.string(), z.looseObject({ schema: z.unknown().optional() }))

const Parameter = z.looseObject({
  name: z.string(),
  in: z.enum(['query', 'path', 'header', 'cookie']),
  required: z.boolean().optional(),
  schema: z.unknown().optional(),
  content: Content.optional(),
  description: z.string().optional(),
  deprecated: z.boolean().optional(),
  style: z.string().optional(),
  explode: z.boolean().optional(),
})

/** A request body or a response: what it carries, by media type. */
const Body = z.looseObject({ required: z.boolean().optional(), content: Content.optional() })

const Operation = z.looseObject({
  operationId: z.string().optional(),
  parameters: z.array(z.unknown()).optional(),
  requestBody: z.unknown().optional(),
  responses: z.record(z.string(), z.unknown()).optional(),
  deprecated: z.boolean().optional(),
  security: z.array(z.record(z.string(), z.array(z.string()))).optional(),
})

const PathItem = z.looseObject({ parameters: z.array(z.unknown()).optional() })

/**
 * The parameters that page a list, by the names providers give them. A shortcut to the red only: a
 * list no name of these pages is not checked, never taken for one that does not page.
 */
const PAGING_NAMES =
  /^(\$?(top|skip)|page|pagina|offset|start|startat|cursor|page_?token|next_?page_?token|after|limit|limite|size|per_page|page_?size|maxresults|tamanho_pagina|registros_por_pagina)$/i

export type Stated = { says: Says; excerpt: string }

function stated(says: Says, excerpt: object): Stated {
  return { says, excerpt: JSON.stringify(excerpt) }
}

/** The schema's node before any `$ref` is followed. */
function at(node: unknown): Placed {
  return { node, seen: new Set() }
}

/** Keys that say nothing about what a request sends. Any other one is named, never dropped. */
const PARAMETER_NOTES = new Set(['example', 'examples'])
const BODY_NOTES = new Set(['description'])
const OPERATION_NOTES = new Set(['summary', 'description', 'tags', 'externalDocs'])

function unknownKeys(node: object, shape: object, notes: ReadonlySet<string>): string[] {
  return Object.keys(node).filter(
    (key) => !(key in shape || notes.has(key) || key.startsWith('x-')),
  )
}

/** How the source writes a list in the query, when it is not the one text with commas the kit sends. */
function listForm(parameter: z.infer<typeof Parameter>, list: boolean): string[] {
  const { in: place, style = place === 'query' || place === 'cookie' ? 'form' : 'simple' } =
    parameter
  if (style !== 'form' && style !== 'simple') return [`written in style ${style}`]
  if (place !== 'query' || !list || !(parameter.explode ?? style === 'form')) return []
  return ['a list is the name repeated (a=1&a=2), and the kit sends one value per name']
}

function parameterAlso(parameter: z.infer<typeof Parameter>, list: boolean): string[] {
  return [
    ...(parameter.deprecated ? ['deprecated'] : []),
    ...listForm(parameter, list),
    ...unknownKeys(parameter, Parameter.shape, PARAMETER_NOTES),
  ]
}

/** What the operation says beside its parameters, its body and its answers. */
function routeAlso(api: Api, operation: z.infer<typeof Operation>): string[] {
  const asked = operation.security ?? api.security ?? []
  const scopes = [...new Set(asked.flatMap((one) => Object.values(one).flat()))]
  return [
    ...(operation.deprecated ? ['deprecated'] : []),
    ...(scopes.length === 0 ? [] : [`the login scopes ${scopes.join(', ')}`]),
    ...unknownKeys(operation, Operation.shape, OPERATION_NOTES),
  ]
}

type Named = {
  name: string
  in: 'query' | 'path' | 'header' | 'cookie' | 'body'
  required: boolean
  also?: string[]
  prose?: boolean
}

function parameterStated(named: Named, shape: Shape): Stated {
  const { name, in: place, required, also = [] } = named
  const { items } = shape
  const pages = (place === 'query' || place === 'body') && PAGING_NAMES.test(name)
  // The limits of a list are those of each item.
  const { min, max, above, below, values } = items ?? shape
  const inside = [...shape.inside, ...(items?.inside ?? [])]
  const unread = [...shape.unread, ...(items?.unread ?? [])]
  const byDefault = shape.default ?? items?.default
  const inProse = named.prose || shape.prose || items?.prose
  const beside = {
    proseDefault: byDefault === undefined && inProse ? (true as const) : undefined,
    also: also.length === 0 ? undefined : also,
  }
  const said = {
    about: 'parameter' as const,
    name,
    in: place,
    required,
    pages: pages || undefined,
    default: byDefault,
    ...beside,
    ...{ min, max, above, below, values },
    list: items === undefined ? undefined : (true as const),
    inside: inside.length === 0 ? undefined : inside,
    unread: unread.length === 0 ? undefined : unread,
  }
  // What the file does not say is left out, so a fact reads the same from the file and from disk.
  const says = Says.parse(JSON.parse(JSON.stringify(said)))
  return stated(says, { name, in: place, required, schema: shape, ...beside })
}

/** The parameters of the path and of the operation; the operation's replaces the path's. */
function parameterFacts(api: Api, nodes: unknown[], where: string): Stated[] {
  const byKey = new Map(
    nodes
      .map((node) => read(Parameter, api, node, where))
      .map((parameter) => [`${parameter.in}:${parameter.name}`, parameter]),
  )
  return [...byKey.values()].map((parameter) => {
    const { name, in: place, required = false, schema, content, description } = parameter
    const written = schema ?? Object.values(content ?? {})[0]?.schema ?? {}
    const shape = shapeOf(api, at(written), where)
    const also = parameterAlso(parameter, shape.items !== undefined)
    const prose = speaksOfDefault(description)
    return parameterStated({ name, in: place, required, also, prose }, shape)
  })
}

/** The schema of a body: its JSON media type, else the first one written. */
function jsonSchemaOf(content: z.infer<typeof Content> = {}): unknown {
  const types = Object.keys(content)
  const chosen = types.find((type) => type.includes('json')) ?? types[0]
  return chosen === undefined ? undefined : content[chosen]?.schema
}

type Asked = { required: boolean; facts: Stated[]; also: string[] }

function bodyFacts(api: Api, requestBody: unknown, where: string): Asked {
  if (requestBody === undefined) return { required: false, facts: [], also: [] }
  const body = read(Body, api, requestBody, where)
  const { required = false, content } = body
  const types = Object.keys(content ?? {})
  const unsendable = types.length > 0 && !types.some((type) => type.includes('json'))
  const also = [
    ...(unsendable ? [`a body only as ${types.join(', ')}, and the kit sends JSON`] : []),
    ...unknownKeys(body, Body.shape, BODY_NOTES),
  ]
  const facts = propertiesOf(api, at(jsonSchemaOf(content) ?? {}), where).map((property) =>
    parameterStated({ ...property, in: 'body' }, shapeOf(api, property, where)),
  )
  return { required, facts, also }
}

type Field = { field: string; kind: string }

/** The fields of an answer, those inside its objects too; what a list holds is a row, not a field. */
function fieldsOf(api: Api, placed: Placed, where: string, inside = ''): Field[] {
  return propertiesOf(api, placed, where).flatMap((property) => {
    const field = `${inside}${property.name}`
    const kind = kindOf(api, property, where)
    const own = [{ field, kind }]
    return kind === 'object' ? [...own, ...fieldsOf(api, property, where, `${field}.`)] : own
  })
}

function rowsOf(kind: string, fields: Field[], envelope: object): Stated[] {
  const lists = fields.filter((one) => one.kind === 'array').map(({ field }) => field)
  // A bare list is its own rows.
  const all = kind === 'array' ? ['', ...lists] : lists
  if (all.length > 0) return all.map((field) => stated({ about: 'rows', field }, envelope))
  const open = kind === 'open' || fields.some((one) => one.kind === 'open')
  return open ? [] : [stated({ about: 'rows', field: null }, envelope)]
}

/** Where a successful answer keeps its rows and its total. */
function answerFacts(api: Api, schema: unknown, where: string): Stated[] {
  const kind = kindOf(api, at(schema), where)
  // Some files write an envelope as a list of one page: the fields of a list's item count too.
  const page = kind === 'array' ? itemOf(api, at(schema), where) : at(schema)
  const all = page === null ? [] : fieldsOf(api, page, where)
  const top = all.filter(({ field }) => !field.includes('.'))
  const envelope = Object.fromEntries(top.map(({ field, kind }) => [field, kind]).toSorted())
  const totals = all
    .filter(({ field, kind }) => /total/i.test(field) && ['integer', 'number'].includes(kind))
    .map(({ field, kind }) => stated({ about: 'total', field }, { [field]: kind }))
  const rows =
    kind === 'array' ? rowsOf(kind, top, { type: kind, ...envelope }) : rowsOf(kind, all, envelope)
  return [...rows, ...totals]
}

type Response = { status: string; node: unknown }

function responseFacts(api: Api, { status, node }: Response, where: string): Stated[] {
  // An error keeps its status alone: its description is prose, and a reword is no change.
  if (!status.startsWith('2')) return [stated({ about: 'error', status }, { status })]
  const schema = jsonSchemaOf(read(Body, api, node, where).content)
  return schema === undefined ? [] : answerFacts(api, schema, where)
}

/** The operation of `METHOD /path` and the parameters its path shares, or null. */
function operationAt(api: Api, route: string): { node: unknown; shared: unknown[] } | null {
  const [verb = '', path = ''] = route.split(' ')
  if (api.paths[path] === undefined) return null
  const item = read(PathItem, api, api.paths[path], route)
  const node = item[verb.toLowerCase()]
  return node === undefined ? null : { node, shared: item.parameters ?? [] }
}

/** What the file says about `METHOD /path`, or a refusal when it does not have the operation. */
export function extract(api: Api, route: string): Stated[] {
  const found = operationAt(api, RouteName.parse(route))
  if (found === null) throw new Refused(`${route} is not in the source`)
  const operation = read(Operation, api, found.node, route)
  const body = bodyFacts(api, operation.requestBody, route)
  const operationId = operation.operationId ?? null
  const also = [...routeAlso(api, operation), ...body.also]
  const said = {
    ...(body.required ? { bodyRequired: true as const } : {}),
    ...(also.length === 0 ? {} : { also }),
  }
  return [
    stated({ about: 'route', ...said }, { route, operationId, ...said }),
    ...parameterFacts(api, [...found.shared, ...(operation.parameters ?? [])], route),
    ...body.facts,
    ...Object.entries(operation.responses ?? {}).flatMap(([status, node]) =>
      responseFacts(api, { status, node }, route),
    ),
  ]
}

/** The route as the file writes it for a recorded one, which may carry a prefix before the path. */
export function documentRoute(api: Api, route: string): string | undefined {
  const [verb = '', path = ''] = route.split(' ')
  return Object.keys(api.paths)
    .filter((known) => path.endsWith(known) && operationAt(api, `${verb} ${known}`) !== null)
    .toSorted((one, other) => other.length - one.length)
    .map((known) => `${verb} ${known}`)[0]
}

/** The part of the path every server of the file puts before its routes. */
export function serverPrefix(api: Api): string {
  const url = api.servers?.[0]?.url
  return url === undefined || !URL.canParse(url) ? '' : new URL(url).pathname.replace(/\/$/, '')
}
