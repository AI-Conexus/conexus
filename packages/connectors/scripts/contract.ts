// The connectors as a commit holds them, and the public contract of one: what apps, the agent and a
// running copy name, which changes only with a higher version.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Connector } from '@conexus/connector-sdk'
import { z } from 'zod'
import { Refused } from './facts.ts'
import type { Kit, Read } from './requests.ts'
import { KIT } from './requests.ts'
import { inputSchema } from './samples.ts'
import type { Judged, Verdict } from './verdict.ts'
import { noFact, ok, red } from './verdict.ts'

/** A text a person reads, one per language. */
const Text = z.strictObject({ 'pt-BR': z.string(), en: z.string() })

const ROOT = join(import.meta.dirname, '../../..')

/** `kit` is the SDK the tree holds. `close` removes what was unpacked; a working tree has none. */
export type Tree = {
  connectors: readonly Connector[]
  kit: Kit
  folder: string
  close?: () => void
}

async function connectorsIn(root: string): Promise<readonly Connector[]> {
  const module = await import(join(root, 'packages/connectors/src/index.ts'))
  return module.CONNECTORS
}

/**
 * The connectors of the working tree, or of a commit with the SDK of that commit, unpacked outside
 * the repository: a branch is read without checking it out.
 */
export async function treeAt(ref?: string, root = ROOT): Promise<Tree> {
  if (ref === undefined)
    return {
      connectors: await connectorsIn(root),
      kit: KIT,
      folder: join(root, 'packages/connectors/src'),
    }
  const unpacked = mkdtempSync(join(tmpdir(), 'connector-check-'))
  function close(): void {
    rmSync(unpacked, { recursive: true, force: true })
  }
  function run(command: string, args: string[]): void {
    const done = spawnSync(command, args, { encoding: 'utf8' })
    if (done.status !== 0) {
      close()
      throw new Refused(`${command} ${args.join(' ')}: ${done.stderr.trim()}`)
    }
  }
  const tar = join(unpacked, 'tree.tar')
  const paths = ['packages/connectors', 'packages/connector-sdk']
  run('git', ['-C', root, 'archive', '-o', tar, ref, ...paths])
  run('tar', ['-xf', tar, '-C', unpacked])
  mkdirSync(join(unpacked, 'node_modules/@conexus'), { recursive: true })
  symlinkSync(
    join(unpacked, 'packages/connector-sdk'),
    join(unpacked, 'node_modules/@conexus/connector-sdk'),
  )
  const zod = createRequire(join(root, 'packages/connectors/package.json')).resolve(
    'zod/package.json',
  )
  symlinkSync(dirname(zod), join(unpacked, 'node_modules/zod'))
  return {
    connectors: await connectorsIn(unpacked),
    kit: await import(join(unpacked, 'packages/connector-sdk/src/index.ts')),
    folder: join(unpacked, 'packages/connectors/src'),
    close,
  }
}

/** A reword changes nothing a user of the connector names: a person's text, or a schema's note. */
function isProse(key: string, value: unknown): boolean {
  if (Text.safeParse(value).success) return true
  return (key === 'description' || key === 'title') && typeof value === 'string'
}

/** `value` with its texts left out and its keys sorted, so only a change of shape differs. */
function shapeText(value: unknown): string {
  return JSON.stringify(value, (key, node) => {
    if (isProse(key, node)) return undefined
    if (node === null || typeof node !== 'object' || Array.isArray(node)) return node
    return Object.fromEntries(Object.entries(node).toSorted())
  })
}

function outputSchema(operation: Read): z.core.JSONSchema.JSONSchema {
  return z.toJSONSchema(operation.output, { io: 'output', unrepresentable: 'any' })
}

/** An output built by a transform has no shape a schema can write: nothing guards it. */
function shaped(operation: Read): boolean {
  return Object.keys(outputSchema(operation)).some((key) => key !== '$schema')
}

function loginOf(auth: Connector['auth']): unknown {
  const own =
    auth.kind === 'client_credentials'
      ? z.toJSONSchema(auth.credential)
      : [auth.authorize.params ?? null, auth.app ?? null]
  return [auth.kind, auth.credentialClass, own]
}

/** Whether a user of an operation (an app, the agent, a copy) meets the field when it changes. */
const OPERATION: Record<keyof Read, 'CONTRACT' | 'INSIDE'> = {
  id: 'CONTRACT',
  class: 'CONTRACT',
  input: 'CONTRACT',
  output: 'CONTRACT',
  fixed: 'CONTRACT',
  list: 'CONTRACT',
  subject: 'INSIDE',
  idempotent: 'INSIDE',
  summary: 'INSIDE',
  label: 'INSIDE',
  from: 'INSIDE',
  probe: 'INSIDE',
  request: 'INSIDE',
  answer: 'INSIDE',
}

function fieldOf(operation: Read, field: keyof Read): unknown {
  if (field === 'input') return inputSchema(operation)
  if (field === 'output') return outputSchema(operation)
  // The page size is the read's own; the kind of paging and the change filter reach the copy.
  if (field === 'list')
    return [operation.list?.paging.kind ?? null, operation.list?.changed ?? null]
  return operation[field] ?? null
}

function isField(key: string): key is keyof Read {
  return key in OPERATION
}

function contractFields(operation: Read): string {
  const fields = Object.keys(OPERATION).filter(isField)
  return shapeText(
    fields
      .filter((field) => OPERATION[field] === 'CONTRACT')
      .map((field) => [field, fieldOf(operation, field)]),
  )
}

type Entries = [string, string][]

function operationEntries(name: string, operations: readonly Read[]): Entries {
  return operations.map((one) => [`${name} ${one.id}`, contractFields(one)])
}

/**
 * Each field of a connector: what it adds to the public contract, or null when no user of the
 * connector meets it. A field the kit gains does not compile until it is placed here.
 */
const CONTRACT: Record<keyof Connector, ((connector: Connector) => Entries) | null> = {
  origin: ({ origin }) => [['origin', origin]],
  origins: ({ origins = {} }) =>
    Object.entries(origins).map(([name, origin]) => [`origin ${name}`, origin]),
  auth: ({ auth }) => [['login', shapeText(loginOf(auth))]],
  account: ({ account }) => [['account', account.kind]],
  perProject: ({ perProject }) => [['perProject', perProject]],
  numbers: ({ numbers }) => [['numbers', numbers]],
  operations: ({ operations }) => operationEntries('read', operations),
  writes: ({ writes = [] }) => operationEntries('write', writes),
  readDoor: ({ readDoor = {} }) => operationEntries('door', Object.values(readDoor)),
  tables: ({ tables }) =>
    (tables?.declared ?? []).map((table) => [`table ${table.name}`, shapeText(table)]),
  id: null,
  name: null,
  version: null,
  category: null,
  summary: null,
  logo: null,
  subjects: null,
  callLimit: null,
  refusals: null,
  check: null,
  skill: null,
}

/** Each thing a user of the connector meets, with its declaration: a change is a new contract. */
function contractOf(connector: Connector): Map<string, string> {
  return new Map(Object.values(CONTRACT).flatMap((entries) => entries?.(connector) ?? []))
}

type Versions = { before: Connector; after: Connector }

function wentUp({ before, after }: Versions): boolean {
  return after.version.localeCompare(before.version, 'en', { numeric: true }) > 0
}

/** The names that changed between the two while the version did not go up; none when it did. */
export function unversionedChanges({ before, after }: Versions): string[] {
  if (wentUp({ before, after })) return []
  const was = contractOf(before)
  const is = contractOf(after)
  return [...new Set([...was.keys(), ...is.keys()])].filter(
    (name) => was.get(name) !== is.get(name),
  )
}

/** The answers the contract cannot guard: how many, and the writes among them by name. */
function answersGuarded({ operations, writes = [], readDoor = {} }: Connector): Verdict {
  const hidden = [...operations, ...writes, ...Object.values(readDoor)].filter(
    (operation) => !shaped(operation),
  )
  const named = hidden.filter(({ class: use }) => use !== 'read').map(({ id }) => id)
  const listed = named.length === 0 ? '' : `; writes: ${named.join(', ')}`
  return hidden.length === 0
    ? ok('every answer has a shape')
    : noFact(
        `the answers of ${hidden.length} operations are built by code, their shape is not guarded${listed}`,
      )
}

function contractKept(connector: Connector, base: Tree | undefined): Verdict {
  if (base === undefined) return noFact('no --base given')
  const before = base.connectors.find(({ id }) => id === connector.id)
  if (before === undefined) return ok('new: no contract to keep')
  const changed = unversionedChanges({ before, after: connector })
  return changed.length === 0
    ? ok(`kept since ${before.version}`)
    : red(`changed with the version still ${connector.version}: ${changed.join(', ')}`)
}

/** A connector's public contract against the one of the base commit, and what of it has no guard. */
export function contractJudged(connector: Connector, base: Tree | undefined): Judged[] {
  const where = 'contract'
  return [
    { where, rule: 'contractKept', verdict: contractKept(connector, base) },
    { where, rule: 'answersGuarded', verdict: answersGuarded(connector) },
  ]
}

/** The connectors of the base this tree no longer has: no version is left to say so. */
export function removedJudged(head: Tree, base: Tree | undefined): Judged[] {
  return (base?.connectors ?? [])
    .filter(({ id }) => !head.connectors.some((one) => one.id === id))
    .map(({ id }) => ({
      where: `${id} contract`,
      rule: 'contractKept',
      verdict: noFact(`${id} is gone since the base: whether a company still uses it`),
    }))
}
