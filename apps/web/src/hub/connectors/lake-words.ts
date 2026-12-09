import type {
  LakeFullRead,
  LakeInterval,
  LakeRetriedCode,
  LakeRun,
  LakeTablesOfConnection,
  LakeTableTotals,
} from '@conexus/hub-api'
import { LAKE_ATTEMPTS, LAKE_FULL_READS, LAKE_INTERVALS } from '@conexus/hub-api'
import { clockOf, count } from '../../platform/dates.ts'

const INTERVAL_LABELS = {
  '15m': '15 min',
  '30m': '30 min',
  '1h': '1 h',
  '2h': '2 h',
  '6h': '6 h',
  '24h': '24 h',
  MANUAL: 'Só manual',
} as const satisfies Record<LakeInterval, string>

export function intervalText(interval: LakeInterval): string {
  return INTERVAL_LABELS[interval]
}

/** The choices of the interval select, "Só manual" last. */
export const INTERVAL_ITEMS = LAKE_INTERVALS.map((value) => ({
  value,
  label: INTERVAL_LABELS[value],
}))

const FULL_READ_LABELS = {
  WEEKLY: 'Todo domingo de madrugada',
  OFF: 'Desligada',
} as const satisfies Record<LakeFullRead, string>

export function fullReadText(fullRead: LakeFullRead): string {
  return FULL_READ_LABELS[fullRead]
}

export const FULL_READ_ITEMS = LAKE_FULL_READS.map((value) => ({
  value,
  label: FULL_READ_LABELS[value],
}))

type Mode = LakeTablesOfConnection['tables'][number]['mode']

/** How a table is read, said as the card words it: "Só o que mudou, por DTALTER", "Janela por mês, por X" or "Inteira". */
export function modeText(mode: Mode): string {
  switch (mode.kind) {
    case 'CHANGED':
      return `Só o que mudou, por ${mode.column}`
    case 'WINDOW':
      return `Janela por mês, por ${mode.column}`
    case 'FULL':
      return 'Inteira'
  }
}

/** A day of the lake's `YYYY-MM-DD` as the person reads it: "24/11/2021". */
export function isoDayText(day: string): string {
  const [year, month, date] = day.split('-')
  return `${date}/${month}/${year}`
}

type Failed = Extract<LakeRun, { outcome: 'ERROR' }>

/** What happened, in the failures the Hub tries again; what comes next is said by the round. */
const OUTAGES = {
  COPY_LAKE_UNAVAILABLE: () => 'A AWS não iniciou a cópia',
  COPY_TASK_LOST: () => 'A cópia parou antes de terminar',
  COPY_LAKE_WRITE_FAILED: () => 'Não deu para gravar no lago',
  COPY_SOURCE_UNREACHABLE: (system) => `${system} não respondeu`,
} as const satisfies Record<LakeRetriedCode, (system: string) => string>

const RUN_FAILURES = {
  COPY_PUBLISH_FAILED: () =>
    'Não deu para entregar uma tabela a um app. O lago está em dia; a próxima rodada tenta de novo.',
  COPY_SOURCE_NEEDS_REAUTH: (system) =>
    `${system} recusou o login da ligação. Reconecte a ligação.`,
  COPY_SOURCE_REFUSED: (system) => `${system} recusou a leitura.`,
  COPY_SOURCE_UNREADABLE: (system) =>
    `${system} respondeu algo que o Conexus não entende. A próxima rodada tenta de novo.`,
  // "uma tabela": until #1702 every table of the failed round shows this sentence.
  COPY_SOURCE_EMPTIED: (system) =>
    `${system} devolveu uma tabela sem nenhuma linha. O lago guardou as linhas dela e atualizou as outras tabelas. A próxima rodada lê de novo.`,
} as const satisfies Record<Exclude<Failed['code'], LakeRetriedCode>, (system: string) => string>

function isOutage(code: Failed['code']): code is LakeRetriedCode {
  return code in OUTAGES
}

/** What a round that ended with an error says: its code, and whether the Hub tries again. */
export function runFailureText(run: Failed, system: string): string {
  const { code } = run
  if (!isOutage(code)) return RUN_FAILURES[code](system)
  const happened = OUTAGES[code](system)
  if (run.retryAt !== null)
    return `${happened}. O Conexus tenta de novo às ${clockOf(run.retryAt)}.`
  const spent = run.attempt >= LAKE_ATTEMPTS ? ` em ${LAKE_ATTEMPTS} tentativas` : ''
  return `${happened}${spent}. A próxima rodada tenta de novo.`
}

/** Which try a round is, for a round that follows a failed one; null on a first one. */
export function attemptText(attempt: number): string | null {
  // Non-breaking spaces: a narrow cell wraps before the count, never inside it.
  return attempt > 1 ? `tentativa\u00a0${attempt}\u00a0de\u00a0${LAKE_ATTEMPTS}` : null
}

/** The sentence of a failed round, after where it stopped: its table by name, or only that it was another when the viewer does not read it. */
export function stoppedRunText(run: Failed, system: string): string {
  const where = run.hiddenTable ? 'outra tabela' : run.failedTable
  const failure = runFailureText(run, system)
  return where === null ? failure : `Parou em ${where}. ${failure}`
}

/**
 * A whole read's totals in words. The system keeps working during the read, so it is counted before
 * and after: a lake between the two counts is normal, and outside them it is a warning.
 */
export function totalsText(
  { before, after, lake }: LakeTableTotals,
  system: string,
): Readonly<{ text: string; warning: boolean }> {
  const low = Math.min(before, after)
  const high = Math.max(before, after)
  const text =
    low === high
      ? `No ${system} ${count(low)}, no lago ${count(lake)}`
      : `No ${system}, de ${count(low)} a ${count(high)} durante a leitura; no lago, ${count(lake)}`
  if (lake >= low && lake <= high) return { text, warning: false }
  const outside =
    'Pode ser movimento durante a leitura. Se a próxima leitura inteira repetir, há linhas que não estão vindo.'
  return { text: `${text}. ${outside}`, warning: true }
}
