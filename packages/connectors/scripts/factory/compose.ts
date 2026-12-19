// U3: compose a plan into staging, refuse drift, and publish by an expected head.
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { Refused, sha256 } from './canonical.ts'
import type { Approval, Plan } from './plan.ts'
import { checkApproval, checkFresh, readyOf } from './plan.ts'
import { formatted, operationSource } from './render.ts'
import type { Pins } from './source.ts'
import { Hex } from './source.ts'

const ROOT = join(import.meta.dirname, '../../../..')
export const MANIFEST = 'factory.manifest.json'
/** The files a person wires an operation into: the Factory never writes them after the scaffold. */
const WIRING = ['operations/index.ts', 'definition.ts', 'fake.ts']

const Entry = z.strictObject({
  path: z.string(),
  owner: z.enum(['generated', 'manual']),
  sha256: Hex.optional(),
  previousSha256: Hex.optional(),
  pending: z.boolean().optional(),
})
export const Manifest = z.strictObject({
  version: z.literal(1),
  plan: Hex,
  approval: z.strictObject({ approver: z.string(), card: z.string() }),
  base: z.string(),
  tools: z.strictObject({ biome: z.string() }),
  sources: z.array(z.record(z.string(), z.string())),
  operations: z.array(
    z.strictObject({ id: z.string(), source: z.string(), ref: z.string(), files: z.array(Entry) }),
  ),
})
type Manifest = z.infer<typeof Manifest>

const Stage = z.strictObject({
  id: z.string(),
  existed: z.boolean(),
  head: z.string(),
  /** Each generated path, old or new, and the live hash it had when composed (null: no file). */
  live: z.record(z.string(), Hex.nullable()),
  retired: z.array(z.string()),
  manifest: Hex.nullable(),
})

function hashOf(file: string) {
  return existsSync(file) ? sha256(readFileSync(file)) : null
}

function generatedOf(manifest: Manifest) {
  return manifest.operations.flatMap(({ files }) =>
    files.filter(({ owner }) => owner === 'generated'),
  )
}

function manifestText(id: string, manifest: Manifest) {
  return formatted(`packages/connectors/src/${id}/${MANIFEST}`, JSON.stringify(manifest))
}

function codeOf(error: unknown) {
  return error instanceof Error && 'code' in error ? error.code : undefined
}

export type Composed = { folder: string; diff: string; written: string[] }
type Options = {
  plan: Plan
  approval: Approval
  pins: Pins
  sourcesDir: string
  connectorsDir: string
  staging: string
  head: string
}

/** `before` holds the live folder as it is, `after` what it becomes: a copy, or the scaffold of a new connector. */
function stage(options: Options): { existed: boolean; before: string; after: string } {
  const { id, name } = options.plan.connector
  if (existsSync(options.staging) && readdirSync(options.staging).length > 0)
    throw new Refused(`staging ${options.staging} is not empty; use a new folder`)
  const live = join(options.connectorsDir, id)
  const existed = existsSync(live)
  const before = join(options.staging, 'before', id)
  const after = join(options.staging, 'after', id)
  mkdirSync(before, { recursive: true })
  if (existed) {
    cpSync(live, before, { recursive: true })
    cpSync(live, after, { recursive: true })
  } else {
    const made = spawnSync(
      process.execPath,
      [
        join(import.meta.dirname, '../new-connector.ts'),
        id,
        name,
        '--into',
        join(options.staging, 'after'),
      ],
      { encoding: 'utf8', env: {} },
    )
    if (made.status !== 0) throw new Refused(made.stderr.trim())
  }
  symlinkSync(join(ROOT, 'node_modules'), join(options.staging, 'node_modules'))
  return { existed, before, after }
}

/** The generated files the manifest of the folder owns, each checked to be as the Factory wrote it. */
function ownedBy(after: string, id: string) {
  const file = join(after, MANIFEST)
  if (!existsSync(file)) return []
  const owned = generatedOf(Manifest.parse(JSON.parse(readFileSync(file, 'utf8'))))
  for (const entry of owned) {
    const path = join(after, entry.path)
    if (!existsSync(path)) {
      if (entry.pending !== true)
        throw new Refused(`generated file ${id}/${entry.path} was removed by hand`)
    } else if (![entry.sha256, entry.previousSha256].includes(sha256(readFileSync(path))))
      throw new Refused(`generated file ${id}/${entry.path} was edited by hand`)
  }
  return owned
}

function manifestOf(options: Options, written: Record<string, string>): Manifest {
  const { plan, approval, head } = options
  const biome = z
    .looseObject({ version: z.string() })
    .parse(JSON.parse(readFileSync(join(ROOT, 'node_modules/@biomejs/biome/package.json'), 'utf8')))
  return {
    version: 1,
    plan: plan.digest,
    approval: { approver: approval.approver, card: approval.card },
    base: head,
    tools: { biome: biome.version },
    sources: plan.sources,
    operations: readyOf(plan).map(({ id, source, ref }) => ({
      id,
      source,
      ref,
      files: [
        {
          path: `operations/${id}.ts`,
          owner: 'generated',
          sha256: sha256(written[`operations/${id}.ts`] ?? ''),
        },
        ...WIRING.map((path) => ({ path, owner: 'manual' as const })),
      ],
    })),
  }
}

export function compose(options: Options): Composed {
  const { plan, approval, pins, head } = options
  checkApproval(plan, approval, head)
  checkFresh(plan, pins, options.sourcesDir)
  const { id } = plan.connector
  const { existed, after } = stage(options)
  const owned = ownedBy(after, id)

  const written: Record<string, string> = {}
  for (const operation of readyOf(plan)) {
    const path = `operations/${operation.id}.ts`
    if (existsSync(join(after, path)) && !owned.some((entry) => entry.path === path))
      throw new Refused(`collision: ${id}/${path} is not the factory's`)
    written[path] = formatted(
      `packages/connectors/src/${id}/${path}`,
      operationSource(plan, operation),
    )
  }
  const retired = owned.map(({ path }) => path).filter((path) => !(path in written))
  for (const [path, text] of Object.entries(written)) writeFileSync(join(after, path), text)
  for (const path of retired) rmSync(join(after, path), { force: true })
  writeFileSync(join(after, MANIFEST), manifestText(id, manifestOf(options, written)))

  const live = join(options.connectorsDir, id)
  const paths = [...new Set([...owned.map(({ path }) => path), ...Object.keys(written)])]
  const state: z.infer<typeof Stage> = {
    id,
    existed,
    head,
    live: Object.fromEntries(paths.map((path) => [path, hashOf(join(live, path))])),
    retired,
    manifest: hashOf(join(live, MANIFEST)),
  }
  writeFileSync(join(options.staging, 'plan.json'), `${JSON.stringify(plan)}\n`)
  writeFileSync(join(options.staging, 'stage.json'), `${JSON.stringify(state)}\n`)
  const diff = spawnSync(
    'git',
    ['diff', '--no-index', '--no-color', '--no-ext-diff', 'before', 'after'],
    { cwd: options.staging, encoding: 'utf8' },
  )
  if (diff.status !== 0 && diff.status !== 1) throw new Refused(`git diff failed: ${diff.stderr}`)
  writeFileSync(join(options.staging, 'change.diff'), diff.stdout)
  return { folder: after, diff: diff.stdout, written: Object.keys(written) }
}

function lockOf(file: string): () => void {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(file, String(process.pid), { flag: 'wx' })
      return () => rmSync(file, { force: true })
    } catch (error) {
      if (codeOf(error) !== 'EEXIST') throw error
      const pid = Number(readFileSync(file, 'utf8'))
      try {
        process.kill(pid, 0)
      } catch (dead) {
        if (codeOf(dead) !== 'ESRCH') throw dead
        rmSync(file, { force: true })
        continue
      }
      throw new Refused(`another publish is running (pid ${pid})`)
    }
  }
  throw new Refused('the publish lock could not be taken')
}

function writeAtomic(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.factory-tmp`, text)
  renameSync(`${file}.factory-tmp`, file)
}

type Publishing = {
  staging: string
  connectorsDir: string
  head: string
  /** Called after each write, in order: a test throws from it to stop the publish there. */
  after?: (step: number) => void
}

/** The manifest as it stands while a publish is under way: a file about to change keeps its old hash. */
function interimOf(next: Manifest, stage: z.infer<typeof Stage>): Manifest {
  return {
    ...next,
    operations: next.operations.map((operation) => ({
      ...operation,
      files: operation.files.map((entry) => {
        const was = entry.owner === 'generated' ? stage.live[entry.path] : undefined
        if (entry.owner !== 'generated' || was === entry.sha256) return entry
        return was === null || was === undefined
          ? { ...entry, pending: true }
          : { ...entry, previousSha256: was }
      }),
    })),
  }
}

function publishChange(
  stage: z.infer<typeof Stage>,
  next: Manifest,
  finalText: string,
  options: Publishing,
  tick: () => void,
) {
  const live = join(options.connectorsDir, stage.id)
  const after = join(options.staging, 'after', stage.id)
  const interimText = manifestText(stage.id, interimOf(next, stage))
  if (
    ![stage.manifest, sha256(interimText), sha256(finalText)].includes(hashOf(join(live, MANIFEST)))
  )
    throw new Refused(`conflict: ${stage.id}/${MANIFEST} changed since compose`)
  for (const [path, composed] of Object.entries(stage.live))
    if (![composed, hashOf(join(after, path))].includes(hashOf(join(live, path))))
      throw new Refused(`conflict: ${stage.id}/${path} changed since compose`)

  writeAtomic(join(live, MANIFEST), interimText)
  tick()
  for (const entry of generatedOf(next)) {
    writeAtomic(join(live, entry.path), readFileSync(join(after, entry.path), 'utf8'))
    tick()
  }
  for (const path of stage.retired) {
    rmSync(join(live, path), { force: true })
    tick()
  }
  writeAtomic(join(live, MANIFEST), finalText)
  tick()
}

/** Writes the staged result into the connector's folder if HEAD and the live generated files are as composed. */
export function publish(options: Publishing): void {
  const stage = Stage.parse(JSON.parse(readFileSync(join(options.staging, 'stage.json'), 'utf8')))
  if (stage.head !== options.head)
    throw new Refused(
      `head moved: composed on ${stage.head.slice(0, 12)}, HEAD ${options.head.slice(0, 12)}`,
    )
  const finalText = readFileSync(join(options.staging, 'after', stage.id, MANIFEST), 'utf8')
  const next = Manifest.parse(JSON.parse(finalText))
  for (const entry of generatedOf(next))
    if (hashOf(join(options.staging, 'after', stage.id, entry.path)) !== entry.sha256)
      throw new Refused(`staged ${stage.id}/${entry.path} changed after compose; compose again`)
  const live = join(options.connectorsDir, stage.id)
  const release = lockOf(join(tmpdir(), `conexus-factory-${sha256(live).slice(0, 16)}.lock`))
  let step = 0
  function tick(): void {
    options.after?.(++step)
  }
  try {
    if (stage.existed) {
      publishChange(stage, next, finalText, options, tick)
      return
    }
    if (existsSync(live)) throw new Refused(`${live} appeared since compose`)
    const part = join(options.connectorsDir, `.${stage.id}.factory-${process.pid}`)
    cpSync(join(options.staging, 'after', stage.id), part, { recursive: true })
    tick()
    renameSync(part, live)
    tick()
  } finally {
    release()
  }
}
