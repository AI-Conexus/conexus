import type { ModelRunView, RunView, TableRef } from '@conexus/hub-api'
import { TreatmentRunFailure } from '@conexus/hub-api'
import { clockOf, count, dayAndMonth, dayMonthAndHour } from '../../platform/dates.ts'

/** The words of the Tratado and Negócio screens; the founder approves them at the step's end. */
export const READ_FAILED =
  'Não deu para ler o catálogo agora. Nada foi apagado. Tente de novo em instantes.'
export const NO_ACCESS = 'Seu papel ainda não lê nenhuma tabela. Peça a quem administra a empresa.'
export const OUTDATED_LAKE = 'Apague e crie o lago de novo na Central para tratar'
export const NO_TREATED =
  'Nenhuma tabela tratada. As tabelas de um sistema com molde aparecem aqui quando ele copia.'
export const NO_TREATMENT = 'Nenhum tratamento ainda'
const WAITING = 'Esperando a próxima cópia'
export const NOT_HERE_ANYMORE = 'Esta tabela não existe mais'
export const DATA_PAGE = 'Dados'
export const RUN_NOW = 'Tratar agora'
export const STOP = 'Parar'
export const STOPPING = 'Parando…'
export const STOP_TITLE = 'Parar a rodada de tratamento?'
export const STOP_LEAD =
  'As tabelas que a rodada já gravou ficam; as outras entram na próxima rodada, como as que falharam.'
export const CANCEL = 'Cancelar'
export const NEW_TREATMENT = 'Novo tratamento'
export const PROPOSE_CHANGE = 'Propor mudança'
export const APPROVE = 'Ligar'
export const PROPOSAL = 'Proposta, à espera do sim'
export const NAME_LABEL = 'Nome'
export const DESCRIPTION_LABEL = 'O que conta como esta tabela'
export const SQL_LABEL = 'SQL'
export const SAVE = 'Salvar'
export const SAVING = 'Salvando…'
export const NAME_INVALID = 'Use letras minúsculas, números e _, começando por uma letra.'
export const SQL_REQUIRED = 'Escreva o SELECT do tratamento.'
export const APPROVING = 'Ligando…'
export const APPROVE_EFFECT =
  'A rodada seguinte passa a gravar esta tabela com este SQL. Nada roda agora.'
export const PROPOSAL_CHANGED = 'A proposta mudou enquanto você lia. Esta é a nova.'
export const READS = 'Tabelas que o SQL lê'
export const NOTHING_READ = 'Nenhuma'
export const NO_READER = 'Nenhuma tabela lê esta ainda.'
const NOT_RUN = 'Não rodou na última rodada'
const HELD = 'Retida na última rodada'
export const UNCONFIRMED_NEXT = 'Veja a lista de tratamentos antes de salvar de novo.'
export const UNCONFIRMED_WHAT = 'a proposta'
export const TABS = {
  overview: 'Visão geral',
  columns: 'Colunas',
  sql: 'SQL',
  quality: 'Qualidade',
  from: 'De onde vem',
  readBy: 'Quem lê',
  versions: 'Versões',
} as const
export const COLUMN_COLUMNS = ['Coluna', 'Tipo', 'Descrição'] as const
export const COLUMNS_LABEL = 'Colunas da tabela'
const LAYER_NAMES = { bronze: 'Copiado', silver: 'Tratado', gold: 'Negócio' } as const
export const TREATED_LAYER = LAYER_NAMES.silver
export const BUSINESS_LAYER = LAYER_NAMES.gold
export const LAST_RUN = 'Última rodada'
export const ACTIVE = 'Ligada'
export const NO_ACTIVE = 'Nenhuma versão ligada'
const RUN_FAILED = 'A última rodada falhou'
const RUN_NOT_ENDED = 'A última rodada não terminou'

/** What a run's failure says: a closed set, so a new code of the Hub does not typecheck until it has its words (code C22). */
const RUN_REASONS = {
  TREAT_START_FAILED: 'a rodada não conseguiu começar',
  TREAT_TASK_STOPPED: 'a rodada parou antes de terminar',
  TREAT_SPEC_INVALID: 'o pedido da rodada não passou na conferência',
  TREAT_ENGINE_FAILED: 'o motor de tratamento falhou',
} as const satisfies Record<TreatmentRunFailure, string>

/** The Athena's own types, which stay open: a model run that failed in the SQL carries one of them. */
const ATHENA_REASONS: Readonly<Record<string, string>> = {
  COLUMN_NOT_FOUND: 'coluna que não existe',
}

function withLine(reason: string, line: number | null): string {
  return line === null ? reason : `${reason}, na linha ${line}`
}

/** A model run's failure is one of the run's codes or an Athena type. */
function modelReasonText(code: string, line: number | null): string {
  const run = TreatmentRunFailure.safeParse(code)
  const reason = run.success
    ? RUN_REASONS[run.data]
    : (ATHENA_REASONS[code] ?? `o Athena recusou o SQL (${code})`)
  return withLine(reason, line)
}

/** The one failure of a model that says what the person has, not what broke: the old table stays. */
const SWAP_FAILED = 'A troca da tabela falhou; a versão anterior segue no ar.'

function failedText(code: string, line: number | null): string {
  if (code === 'TREAT_SWAP_FAILED') return SWAP_FAILED
  return `${RUN_FAILED}: ${modelReasonText(code, line)}`
}

function rowsText(rows: number, at: string): string {
  return `${count(rows)} linhas · tratada às ${clockOf(at)}`
}

/** A stopped run whose stopper is not known: no name is made up. */
const STOPPED = 'Parada.'

function stoppedByText(name: string, at: string): string {
  return `Parada por ${name} às ${clockOf(at)}`
}

export function tableSentence(table: string): string {
  return ` Tabela: ${table}.`
}

export function proposalLine(number: number): string {
  return `Proposta: v${number}, à espera do sim`
}

type Bound = { number: number; approvedBy: string | null; approvedAt: string | null }

/** The bound version without its label, for a place that already says Ligada: "v2 · ligada por Ana em 25/11". */
export function activeValue(version: Bound): string {
  const by = version.approvedBy === null ? '' : ` · ligada por ${version.approvedBy}`
  const at = version.approvedAt === null ? '' : ` em ${dayAndMonth(version.approvedAt)}`
  return `v${version.number}${by}${at}`
}

export function activeLine(version: Bound): string {
  return `${ACTIVE}: ${activeValue(version)}`
}

export function versionLine(version: {
  proposedBy: string
  proposedAt: string
  approvedBy: string | null
  approvedAt: string | null
}): string {
  const proposed = `proposta por ${version.proposedBy} em ${dayMonthAndHour(version.proposedAt)}`
  if (version.approvedBy === null || version.approvedAt === null) return proposed
  return `${proposed}, ligada por ${version.approvedBy} em ${dayMonthAndHour(version.approvedAt)}`
}

/** A table the SQL reads by its place: a treated table shows its label when the list gives it. */
export function refText(ref: TableRef, label: string | null = null): string {
  return `${LAYER_NAMES[ref.layer]} › ${ref.layer === 'silver' ? (label ?? ref.table) : ref.table}`
}

/** The line a table shows under its name: its rows and hour, why the last round did not build it, or that it waits. */
export function runText(run: ModelRunView | null): string {
  if (run === null) return WAITING
  switch (run.status) {
    case 'BUILT':
      return rowsText(run.rows, run.at)
    case 'FAILED':
      return failedText(run.failure, run.line)
    case 'HELD':
      return HELD
    case 'SKIPPED':
      return NOT_RUN
    default:
      return run satisfies never
  }
}

/** The line at the top of Tratado for a run that did not end well; null for one open or done. */
export function runTopText(run: RunView | null): string | null {
  if (run === null) return null
  switch (run.state) {
    case 'STARTING':
    case 'RUNNING':
    case 'DONE':
      return null
    case 'FAILED':
      return `${RUN_NOT_ENDED}: ${RUN_REASONS[run.failure]}`
    case 'STOPPED':
      return run.stoppedBy === null ? STOPPED : stoppedByText(run.stoppedBy.name, run.at)
    default:
      return run satisfies never
  }
}
