// The link and parameter edits of scripts/codemod-company-address.ts (#2136, unit 6), read on each
// file's syntax tree: a link's ids become the page's own parameters or the Projeto's and the
// connection's names, and a company page reads its ids from its route's context.
import ts from 'typescript'
import { parse } from './codemod-imports.ts'

const ROUTES = 'apps/web/src/routes/_app'
const HOUSE = '/$company'
const PROJECT = '/$company/projects/$project'
/** The parameters a company's page now reads from its route's context (`enterHouse` and kin). */
const FROM_CONTEXT = ['companyId', 'projectId', 'connectionId']

type Edit = { start: number; end: number; text: string }

function stringOf(node: ts.Node | undefined): string | undefined {
  if (node === undefined) return undefined
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (ts.isJsxExpression(node)) return stringOf(node.expression)
  return undefined
}

function objectOf(node: ts.Node | undefined): ts.ObjectLiteralExpression | undefined {
  if (node === undefined) return undefined
  if (ts.isObjectLiteralExpression(node)) return node
  if (ts.isJsxExpression(node)) return objectOf(node.expression)
  return undefined
}

type Entry = { name: string; node: ts.Node; value: ts.Node | undefined }

/** The `to`, `from` and `params` of a link: an object's properties or a JSX element's attributes. */
function entriesOf(node: ts.Node): Entry[] | undefined {
  if (ts.isObjectLiteralExpression(node))
    return node.properties.flatMap((one) =>
      ts.isPropertyAssignment(one) && ts.isIdentifier(one.name)
        ? [{ name: one.name.text, node: one, value: one.initializer }]
        : [],
    )
  if (ts.isJsxAttributes(node))
    return node.properties.flatMap((one) =>
      ts.isJsxAttribute(one) && ts.isIdentifier(one.name)
        ? [{ name: one.name.text, node: one, value: one.initializer }]
        : [],
    )
  return undefined
}

export type Hand = { file: string; line: number; why: string }

/** What becomes of one parameter of a link to a company's page. */
type Fate =
  | { kind: 'keep' }
  | { kind: 'write'; text: string; hand?: string }
  | { kind: 'inherit'; from: string }
  | { kind: 'other' }

const KEEP: Fate = { kind: 'keep' }

function ownerOf(value: string): string | undefined {
  return /^([\w.]+)\.id$/.exec(value)?.[1]
}

/**
 * The page's own company (`companyId`, `props.companyId`) is kept by the router from the page; any
 * other value names another company, whose link keeps its id.
 */
function companyFate(value: string): Fate {
  if (value === 'params.companyId') return { kind: 'write', text: 'company: params.company' }
  return /^([\w.]+\.)?companyId$/.test(value) ? { kind: 'inherit', from: HOUSE } : { kind: 'other' }
}

function projectFate(value: string, to: string): Fate {
  if (!to.startsWith(PROJECT)) return KEEP
  if (value === 'projectId') return { kind: 'inherit', from: PROJECT }
  if (value === 'params.projectId') return { kind: 'write', text: 'project: params.project' }
  const owner = ownerOf(value)
  if (owner !== undefined)
    return { kind: 'write', text: `project: ${owner}.addressName ?? ${owner}.id` }
  const hand = `a Projeto linked by ${value}, not by its address name`
  return { kind: 'write', text: `project: ${value}`, hand }
}

function connectionFate(value: string, to: string): Fate {
  if (!to.startsWith(`${HOUSE}/integrations/$connection`)) return KEEP
  if (value === 'params.connectionId')
    return { kind: 'write', text: 'connection: params.connection' }
  const owner = ownerOf(value)
  return { kind: 'write', text: `connection: ${owner === undefined ? value : `${owner}.slug`}` }
}

const FATES: Record<string, (value: string, to: string) => Fate> = {
  companyId: companyFate,
  projectId: projectFate,
  connectionId: connectionFate,
}

type Parameter = { node: ts.Node; name: string | undefined; value: string }

function parameterOf(source: ts.SourceFile, property: ts.ObjectLiteralElementLike): Parameter {
  const named = ts.isShorthandPropertyAssignment(property) || ts.isPropertyAssignment(property)
  const name = named ? property.name.getText(source) : undefined
  const value = ts.isPropertyAssignment(property)
    ? property.initializer.getText(source)
    : (name ?? '')
  return { node: property, name, value }
}

function fateOf(parameter: Parameter, to: string): Fate {
  const rule = parameter.name === undefined ? undefined : FATES[parameter.name]
  return rule === undefined ? KEEP : rule(parameter.value, to)
}

/** A link to a company's page whose `params` is written out: an object's or a JSX element's. */
type Link = {
  entries: Entry[]
  to: string
  toEntry: Entry
  params: Entry
  object: ts.ObjectLiteralExpression
  jsx: boolean
}

function linkOf(node: ts.Node): Link | undefined {
  const entries = entriesOf(node)
  const toEntry = entries?.find((one) => one.name === 'to')
  const to = stringOf(toEntry?.value)
  const params = entries?.find((one) => one.name === 'params')
  const object = objectOf(params?.value)
  if (entries === undefined || toEntry === undefined || to === undefined) return undefined
  if (!to.startsWith(HOUSE) || params === undefined || object === undefined) return undefined
  return { entries, to, toEntry, params, object, jsx: ts.isJsxAttributes(node) }
}

function lineOf(source: ts.SourceFile, node: ts.Node): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
}

/** A link to another company goes back to the address by its id, which opens any company. */
function otherCompanyEdits(
  source: ts.SourceFile,
  link: Link,
  parameter: Parameter,
  hands: Hand[],
): Edit[] {
  if (link.to === HOUSE) {
    const at = link.toEntry.value ?? link.toEntry.node
    const text = link.jsx ? '"/companies/$companyId"' : "'/companies/$companyId'"
    return [{ start: at.getStart(source), end: at.getEnd(), text }]
  }
  const why = `a link to another company, ${parameter.value}, under ${link.to}`
  hands.push({ file: source.fileName, line: lineOf(source, parameter.node), why })
  return []
}

function paramsEdit(source: ts.SourceFile, link: Link, kept: string[]): Edit {
  const inner = kept.join(', ')
  const text = kept.length === 0 ? '' : link.jsx ? `params={{ ${inner} }}` : `params: { ${inner} }`
  const after = /^\s*,\s*/.exec(source.text.slice(link.params.node.getEnd()))?.[0].length ?? 0
  const end = link.params.node.getEnd() + (text === '' && !link.jsx ? after : 0)
  return { start: link.params.node.getStart(source), end, text }
}

function fromEdits(source: ts.SourceFile, link: Link, from: string | undefined): Edit[] {
  if (from === undefined || link.entries.some((one) => one.name === 'from')) return []
  const at = link.toEntry.node.getStart(source)
  return [{ start: at, end: at, text: link.jsx ? `from="${from}" ` : `from: '${from}', ` }]
}

function linkEdits(source: ts.SourceFile, node: ts.Node, hands: Hand[]): Edit[] {
  const link = linkOf(node)
  if (link === undefined) return []
  const decided = link.object.properties.map((property) => {
    const parameter = parameterOf(source, property)
    return { parameter, fate: fateOf(parameter, link.to) }
  })
  const other = decided.find(({ fate }) => fate.kind === 'other')
  if (other !== undefined) return otherCompanyEdits(source, link, other.parameter, hands)
  const kept: string[] = []
  const inherited: string[] = []
  for (const { parameter, fate } of decided) {
    if (fate.kind === 'keep') kept.push(parameter.node.getText(source))
    if (fate.kind === 'write') kept.push(fate.text)
    if (fate.kind === 'inherit') inherited.push(fate.from)
    if (fate.kind === 'write' && fate.hand !== undefined)
      hands.push({ file: source.fileName, line: lineOf(source, parameter.node), why: fate.hand })
  }
  const from = inherited.sort((a, b) => b.length - a.length)[0]
  return [paramsEdit(source, link, kept), ...fromEdits(source, link, from)]
}

/** The route id an expression's `useParams` reads: `Route`'s file route, or a `getRouteApi`. */
function routeIdsOf(source: ts.SourceFile): Map<string, string> {
  const ids = new Map<string, string>()
  function visit(node: ts.Node): void {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const call = node.initializer
      const head = ts.isCallExpression(call) ? call : undefined
      const inner = head && ts.isCallExpression(head.expression) ? head.expression : head
      const callee = inner?.expression.getText(source)
      const id = stringOf(inner?.arguments[0])
      if (id !== undefined && (callee === 'getRouteApi' || callee === 'createFileRoute'))
        ids.set(node.name.text, id)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return ids
}

/** `const { companyId, tableId } = route.useParams()`: the ids now come from the route's context. */
function contextEdits(source: ts.SourceFile, node: ts.Node, ids: Map<string, string>): Edit[] {
  if (!ts.isVariableDeclaration(node) || !ts.isObjectBindingPattern(node.name)) return []
  const call = node.initializer
  if (call === undefined || !ts.isCallExpression(call) || call.arguments.length > 0) return []
  const access = call.expression
  if (!ts.isPropertyAccessExpression(access) || access.name.text !== 'useParams') return []
  const api = access.expression.getText(source)
  if (!ids.get(api)?.startsWith('/_app/$company')) return []
  const names = node.name.elements.map((one) => one.getText(source))
  const moved = names.filter((name) => FROM_CONTEXT.includes(name))
  if (moved.length === 0) return []
  const stay = names.filter((name) => !FROM_CONTEXT.includes(name))
  const context = `{ ${moved.join(', ')} } = ${api}.useRouteContext()`
  const text =
    stay.length === 0 ? context : `${context}\n  const { ${stay.join(', ')} } = ${api}.useParams()`
  return [{ start: node.getStart(source), end: node.getEnd(), text }]
}

export function astEdited(file: string, text: string, hands: Hand[]): string {
  const source = parse(file, text)
  const ids = routeIdsOf(source)
  const edits: Edit[] = []
  function visit(node: ts.Node): void {
    edits.push(...linkEdits(source, node, hands), ...contextEdits(source, node, ids))
    ts.forEachChild(node, visit)
  }
  visit(source)
  return edits
    .sort((a, b) => b.start - a.start || b.end - a.end)
    .reduce((out, edit) => out.slice(0, edit.start) + edit.text + out.slice(edit.end), text)
}

function usesName(body: ts.Node, name: string): boolean {
  let found = false
  function visit(node: ts.Node): void {
    if (ts.isIdentifier(node) && node.text === name) {
      const parent = node.parent
      found ||= !(ts.isPropertyAccessExpression(parent) && parent.name === node)
    }
    if (!found) ts.forEachChild(node, visit)
  }
  visit(body)
  return found
}

/** A route option's `({ context, params })` names what its body now reads, and no more. */
function bindingEdits(source: ts.SourceFile, node: ts.Node): Edit[] {
  if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node)) return []
  const pattern = node.parameters[0]?.name
  if (pattern === undefined || !ts.isObjectBindingPattern(pattern)) return []
  const names = pattern.elements.map((one) => one.getText(source))
  if (!names.includes('params') && !names.includes('context')) return []
  const kept = names.filter((name) => name !== 'params' || usesName(node.body, 'params'))
  if (!kept.includes('context') && usesName(node.body, 'context')) kept.unshift('context')
  if (kept.join() === names.join()) return []
  return [
    { start: pattern.getStart(source), end: pattern.getEnd(), text: `{ ${kept.join(', ')} }` },
  ]
}

/** A company route's options read the ids its route's `beforeLoad` put in the context. */
export function fromContext(file: string, text: string): string {
  if (!file.startsWith(`${ROUTES}/$company/`)) return text
  const worded = text
    .replace(/\bparams\.(companyId|projectId|connectionId)\b/g, 'context.$1')
    .replace(/const \{ ([\w, ]+) \} = params\b/g, (whole, names: string) =>
      names.split(', ').every((name) => FROM_CONTEXT.includes(name))
        ? `const { ${names} } = context`
        : whole,
    )
  const source = parse(file, worded)
  const edits: Edit[] = []
  function visit(node: ts.Node): void {
    edits.push(...bindingEdits(source, node))
    ts.forEachChild(node, visit)
  }
  visit(source)
  return edits
    .sort((a, b) => b.start - a.start)
    .reduce((out, edit) => out.slice(0, edit.start) + edit.text + out.slice(edit.end), worded)
}
