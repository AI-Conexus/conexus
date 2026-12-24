// What an OpenAPI file says about one operation, each statement with the node it was read from.
import { z } from 'zod'
import type { Says } from './facts.ts'
import { Refused, RouteName } from './facts.ts'

export type Node = Record<string, unknown>

export function isNode(value: unknown): value is Node {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function nodeOf(value: unknown): Node {
  return isNode(value) ? value : {}
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** A `$ref` inside the file, followed to its node. A reference that leaves the file is not followed. */
function deref(api: Node, value: unknown): Node {
  let node = nodeOf(value)
  for (let hop = 0; hop < 20 && typeof node.$ref === 'string'; hop++) {
    if (!node.$ref.startsWith('#/'))
      throw new Refused(`$ref ${node.$ref} leaves the file; give the bundled file`)
    node = node.$ref
      .slice(2)
      .split('/')
      .reduce<Node>((at, key) => nodeOf(at[key.replaceAll('~1', '/').replaceAll('~0', '~')]), api)
  }
  return node
}

/** The keys of a schema a fact is read from: prose and examples left out, so a reword changes nothing. */
function shapeOf(api: Node, value: unknown): Node {
  const schema = deref(api, value)
  const shape: Node = {}
  for (const key of ['type', 'format', 'default', 'enum', 'maximum', 'maxItems'])
    if (schema[key] !== undefined) shape[key] = schema[key]
  if (schema.items !== undefined) shape.items = shapeOf(api, schema.items)
  return shape
}

export type Stated = { says: Says; excerpt: string }

function parameterFact(
  api: Node,
  name: string,
  place: 'query' | 'path' | 'header' | 'body',
  required: boolean,
  schema: unknown,
): Stated {
  const shape = shapeOf(api, schema)
  const items = nodeOf(shape.items)
  const byDefault = shape.default ?? items.default
  const values = shape.enum ?? items.enum
  const says: Says = {
    about: 'parameter',
    name,
    in: place,
    required,
    // An empty text is no default: it filters nothing.
    ...(byDefault === undefined || byDefault === '' ? {} : { default: byDefault }),
    ...(typeof shape.maximum === 'number' ? { max: shape.maximum } : {}),
    ...(Array.isArray(values) ? { values } : {}),
  }
  return { says, excerpt: JSON.stringify({ name, in: place, required, schema: shape }) }
}

/** The object schema's properties, with those of its `allOf` parts. */
function propertiesOf(api: Node, value: unknown): [string, Node][] {
  const schema = deref(api, value)
  return [
    ...listOf(schema.allOf).flatMap((part) => propertiesOf(api, part)),
    ...Object.entries(nodeOf(schema.properties)).map(([name, property]): [string, Node] => [
      name,
      deref(api, property),
    ]),
  ]
}

function responseFacts(api: Node, responses: Node): Stated[] {
  const found: Stated[] = []
  for (const [status, value] of Object.entries(responses)) {
    const response = deref(api, value)
    if (Number(status) >= 400) {
      const description = String(response.description ?? '').slice(0, 200)
      found.push({
        says: { about: 'error', status },
        excerpt: JSON.stringify({ status, description }),
      })
      continue
    }
    if (!status.startsWith('2')) continue
    let schema = deref(api, nodeOf(nodeOf(response.content)['application/json']).schema)
    // A list of one page is how some files write an envelope; a list of rows is its own rows.
    if (schema.type === 'array') {
      found.push({ says: { about: 'rows', field: '' }, excerpt: '{"type":"array"}' })
      schema = deref(api, schema.items)
    }
    const properties = propertiesOf(api, schema)
    const nested = properties.flatMap(([name, property]) =>
      propertiesOf(api, property).map(([inner, node]): [string, Node] => [
        `${name}.${inner}`,
        node,
      ]),
    )
    const envelope = JSON.stringify(
      Object.fromEntries(properties.map(([name, property]) => [name, property.type ?? 'object'])),
    )
    for (const [field, property] of [...properties, ...nested]) {
      if (property.type === 'array' && !field.includes('.'))
        found.push({ says: { about: 'rows', field }, excerpt: envelope })
      if (['integer', 'number'].includes(String(property.type)) && /total/i.test(field))
        found.push({
          says: { about: 'total', field },
          excerpt: JSON.stringify({ [field]: property.type }),
        })
    }
  }
  return found
}

/** What an OpenAPI file says about `METHOD /path`, or a refusal when it does not have the operation. */
export function extract(api: Node, route: string): Stated[] {
  const [verb = '', path = ''] = RouteName.parse(route).split(' ')
  const item = deref(api, nodeOf(api.paths)[path])
  const method = verb.toLowerCase()
  const operation = item[method]
  if (!isNode(operation)) throw new Refused(`${route} is not in the source`)
  const stated: Stated[] = [
    {
      says: { about: 'route' },
      excerpt: JSON.stringify({ route, operationId: operation.operationId ?? null }),
    },
  ]
  const parameters = new Map<string, Node>()
  for (const value of [...listOf(item.parameters), ...listOf(operation.parameters)]) {
    const parameter = deref(api, value)
    parameters.set(`${parameter.in}:${parameter.name}`, parameter)
  }
  for (const parameter of parameters.values()) {
    const place = z.enum(['query', 'path', 'header']).safeParse(parameter.in).data
    if (place === undefined) continue
    stated.push(
      parameterFact(
        api,
        String(parameter.name),
        place,
        parameter.required === true,
        parameter.schema,
      ),
    )
  }
  const body = deref(api, operation.requestBody)
  const schema = deref(api, nodeOf(nodeOf(body.content)['application/json']).schema)
  const required = listOf(schema.required)
  for (const [name, property] of propertiesOf(api, schema))
    stated.push(parameterFact(api, name, 'body', required.includes(name), property))
  return [...stated, ...responseFacts(api, nodeOf(operation.responses))]
}

/** The path the file of the API gives for a recorded route, which may carry a prefix before it. */
export function documentRoute(api: Node, route: string): string | undefined {
  const [verb = '', path = ''] = route.split(' ')
  return Object.keys(nodeOf(api.paths))
    .filter((known) => path.endsWith(known) && nodeOf(api.paths)[known] !== undefined)
    .filter((known) => isNode(deref(api, nodeOf(api.paths)[known])[verb.toLowerCase()]))
    .sort((one, other) => other.length - one.length)
    .map((known) => `${verb} ${known}`)[0]
}

/** The part of the path every server of the file puts before its routes. */
export function serverPrefix(api: Node): string {
  const url = nodeOf(listOf(api.servers)[0]).url
  if (typeof url !== 'string' || !URL.canParse(url)) return ''
  return new URL(url).pathname.replace(/\/$/, '')
}
