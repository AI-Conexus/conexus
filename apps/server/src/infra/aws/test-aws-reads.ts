import assert from 'node:assert/strict'
import { awsRecording } from './test-aws.ts'
import type { Received } from './test-aws-wire.ts'
import { session } from './test-aws-wire.ts'

/** Where each of a table's probes answers, as recorded on a table the reader holds, one the lake withholds and one that is not there. */
export type Probe = Readonly<{ start?: string; run?: string; result?: string }>

export const PROBES: readonly (readonly [string, Probe, Probe, Probe])[] = [
  [
    'select',
    { run: 'athena-select-concedida-execucao', result: 'athena-select-concedida-resultado' },
    { run: 'athena-select-retida-execucao' },
    { run: 'athena-select-ausente-execucao' },
  ],
  [
    'describe',
    { run: 'athena-describe-concedida-execucao', result: 'athena-describe-concedida-resultado' },
    { start: 'athena-describe-retida-inicio' },
    { start: 'athena-describe-ausente-inicio' },
  ],
  [
    'show-columns',
    {
      run: 'athena-show-columns-concedida-execucao',
      result: 'athena-show-columns-concedida-resultado',
    },
    { start: 'athena-show-columns-retida-inicio' },
    { start: 'athena-show-columns-ausente-inicio' },
  ],
  [
    'show-create',
    {
      run: 'athena-show-create-concedida-execucao',
      result: 'athena-show-create-concedida-resultado',
    },
    { run: 'athena-show-create-retida-execucao' },
    { run: 'athena-show-create-ausente-execucao' },
  ],
  [
    'explain',
    { run: 'athena-explain-concedida-execucao', result: 'athena-explain-concedida-resultado' },
    { run: 'athena-explain-retida-execucao' },
    { run: 'athena-explain-ausente-execucao' },
  ],
  [
    'snapshots',
    { run: 'athena-snapshots-concedida-execucao', result: 'athena-snapshots-concedida-resultado' },
    { run: 'athena-snapshots-retida-execucao' },
    { run: 'athena-snapshots-ausente-execucao' },
  ],
  [
    'files',
    { run: 'athena-files-concedida-execucao', result: 'athena-files-concedida-resultado' },
    { run: 'athena-files-retida-execucao' },
    { run: 'athena-files-ausente-execucao' },
  ],
  [
    'history',
    { run: 'athena-history-concedida-execucao', result: 'athena-history-concedida-resultado' },
    { run: 'athena-history-retida-execucao' },
    { run: 'athena-history-ausente-execucao' },
  ],
  [
    'partitions',
    {
      run: 'athena-partitions-concedida-execucao',
      result: 'athena-partitions-concedida-resultado',
    },
    { run: 'athena-partitions-retida-execucao' },
    { run: 'athena-partitions-ausente-execucao' },
  ],
  [
    'information-schema',
    {
      run: 'athena-information-schema-concedida-execucao',
      result: 'athena-information-schema-concedida-resultado',
    },
    {
      run: 'athena-information-schema-retida-execucao',
      result: 'athena-information-schema-retida-resultado',
    },
    {
      run: 'athena-information-schema-ausente-execucao',
      result: 'athena-information-schema-ausente-resultado',
    },
  ],
  [
    'with',
    { run: 'athena-with-concedida-execucao', result: 'athena-with-concedida-resultado' },
    { run: 'athena-with-retida-execucao', result: 'athena-with-retida-resultado' },
    { run: 'athena-with-ausente-execucao', result: 'athena-with-ausente-resultado' },
  ],
  [
    'current',
    { run: 'athena-current-concedida-execucao', result: 'athena-current-concedida-resultado' },
    { run: 'athena-current-retida-execucao' },
    { run: 'athena-current-ausente-execucao' },
  ],
  [
    'qualificada',
    {
      run: 'athena-qualificada-concedida-execucao',
      result: 'athena-qualificada-concedida-resultado',
    },
    { run: 'athena-qualificada-retida-execucao' },
    { run: 'athena-qualificada-ausente-execucao' },
  ],
]

export type Script = Partial<
  Record<
    'StartQueryExecution' | 'GetQueryExecution' | 'GetQueryResults' | 'StopQueryExecution',
    readonly string[]
  >
>

/** The recordings answer each Athena call in order, the last one for every call after; the session is the recorded one. */
export function scripted(script: Script) {
  const next = new Map(Object.entries(script).map(([action, names]) => [action, [...names]]))
  return ({ action }: Received) => {
    if (action === 'AssumeRole') return session()
    const names = next.get(action)
    assert.ok(names !== undefined && names[0] !== undefined, `no answer for ${action}`)
    return awsRecording(names.length > 1 ? (names.shift() ?? '') : names[0])
  }
}

export const RUNNING = {
  StartQueryExecution: ['athena-inicio'],
  GetQueryExecution: ['athena-execucao-andamento', 'athena-andamento-execucao'],
  GetQueryResults: ['athena-andamento-resultado'],
} as const

export const OK = {
  StartQueryExecution: ['athena-inicio'],
  GetQueryExecution: ['athena-execucao-andamento', 'athena-leitura-3-execucao'],
  GetQueryResults: ['athena-leitura-3-resultado'],
} as const

/** A recorded end of a query with its reason put in other words (the type stays the recorded one). */
export function withReason(recording: string, reason: string) {
  const { body, ...rest } = awsRecording(recording)
  const parsed = JSON.parse(body)
  parsed.QueryExecution.Status.StateChangeReason = reason
  return { ...rest, body: JSON.stringify(parsed) }
}

/**
 * The Athena double of a Hub test: each read answers as the probe last chosen was recorded, the
 * recorded read of three rows before any is chosen.
 */
export function probing() {
  const chosen: { probe: Probe; finishesAt: number } = { probe: {}, finishesAt: 0 }
  return {
    use(probe: Probe) {
      chosen.probe = probe
    },
    /** The queries from now on stay running for `ms`, then end as the chosen probe. */
    finishAfter(ms: number) {
      chosen.finishesAt = performance.now() + ms
    },
    reply({ action }: Received) {
      const { start, run, result } = chosen.probe
      if (action === 'AssumeRole') return session()
      if (action === 'StartQueryExecution') return awsRecording(start ?? 'athena-inicio')
      if (action === 'StopQueryExecution') return awsRecording('athena-parar')
      if (action === 'GetQueryExecution' && performance.now() < chosen.finishesAt)
        return awsRecording('athena-execucao-andamento')
      if (action === 'GetQueryExecution') return awsRecording(run ?? 'athena-leitura-3-execucao')
      return awsRecording(result ?? 'athena-leitura-3-resultado')
    },
  }
}
