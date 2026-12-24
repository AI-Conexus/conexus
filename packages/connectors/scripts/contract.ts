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

const ROOT = join(import.meta.dirname, '../../..')

/** `close` removes what was unpacked; a working tree has none. */
export type Tree = { connectors: readonly Connector[]; folder: string; close?: () => void }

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
    folder: join(unpacked, 'packages/connectors/src'),
    close,
  }
}

function fieldsOf(input: z.ZodType): string[] {
  const schema = z.toJSONSchema(input, { io: 'input', unrepresentable: 'any' })
  return Object.keys(schema.properties ?? {}).sort()
}

/** Each id a user of the connector can name, with what it is: a change to one is a new contract. */
export function contractOf(connector: Connector): Map<string, string> {
  const contract = new Map<string, string>()
  for (const operation of [...connector.operations, ...(connector.writes ?? [])])
    contract.set(
      `${operation.class} ${operation.id}`,
      JSON.stringify([fieldsOf(operation.input), operation.list?.paging.kind ?? null]),
    )
  for (const table of connector.tables?.declared ?? []) {
    const { columns } = table
    contract.set(
      `table ${table.name}`,
      JSON.stringify([
        table.source.kind === 'OPERATION' ? table.source.operation : table.source.table,
        table.key,
        table.mode,
        columns.kind === 'DECLARED'
          ? columns.columns.map(({ name, type }) => `${name}:${type}`)
          : columns,
      ]),
    )
  }
  return contract
}

function higher(version: string, than: string): boolean {
  return version.localeCompare(than, 'en', { numeric: true }) > 0
}

/** The names that changed between the two while the version did not go up; none when it did. */
export function unversionedChanges(before: Connector, after: Connector): string[] {
  if (higher(after.version, before.version)) return []
  const was = contractOf(before)
  const is = contractOf(after)
  return [...new Set([...was.keys(), ...is.keys()])].filter(
    (name) => was.get(name) !== is.get(name),
  )
}
