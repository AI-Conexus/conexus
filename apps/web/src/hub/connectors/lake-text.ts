import type { LakeCopyRunTable, LakeTableProgress, LakeTablesOfConnection } from '@conexus/hub-api'
import { CONNECTION_LINK_MINUTES } from '@conexus/hub-api'
import { count, lengthText } from '../../platform/dates.ts'
import { i18n } from '../../platform/i18n.ts'
import { isoDayText, READ_AGAIN_CONFIRM } from './lake-words.ts'

/** The words of the window "Ligar" and of the section "Tabelas no lago" (U9). */
export const STEPS = ['Acesso', 'Testando e lendo', 'O que copiar', 'Quando copiar'] as const
export const STEPS_LABEL = 'Passos'
export const STEP_DONE = 'feito'
export const LINKED_STEP = 'Ligado'

export function phoneStepText(step: number | null): string {
  const name = step === null ? undefined : STEPS[step]
  return name === undefined ? LINKED_STEP : `Passo ${(step ?? 0) + 1} de ${STEPS.length} · ${name}`
}

export const CONTINUE = 'Continuar'
export const BACK = 'Voltar'
export const CANCEL = 'Cancelar'
export const CLOSE = 'Fechar'
export const SEND_LINK = 'Enviar link'
export const SEND_TITLE = 'Outra pessoa tem a senha?'
export const SEND_LEAD =
  'Escolha o que ela preenche. Ela abre um link, sem entrar no Conexus, e as chaves não passam por você.'
export const SEND_PICK = 'Marque o que a outra pessoa preenche. O que você não marcar, ela não vê.'
export const NAME_LABEL = 'Nome da ligação'
export const NAME_NEEDED = 'Dê um nome à ligação, de até 60 letras.'
export const MAKE_LINK = 'Gerar o link'
export const MAKING_LINK = 'Gerando…'
export const COPY_LINK = 'Copiar'
export const BACK_TO_ACCESS = 'Voltar ao acesso'

/** What happens after the link is sent; who cannot choose what to copy is told whom to ask instead of where to click. */
export function linkNextText(mayManageCopies: boolean): string {
  const arrives = 'Quando a outra pessoa enviar, a ligação nova aparece em Integrações.'
  return `${arrives} ${mayManageCopies ? `Abra-a e clique em ${CHOOSE_WHAT}.` : ASK_COPY_MANAGER}`
}

export function linkValidText(expiresAt: string, clock: (instant: string) => string): string {
  return `Vale até ${clock(expiresAt)}.`
}

export const SINCE = 'Desde'
export const WHOLE_HISTORY = 'Todo o histórico'
export const SINCE_HELP_EMPTY = `${WHOLE_HISTORY}. Ponha uma data para ler só o que veio desde ela.`
export const SINCE_HELP_SET =
  'Vale para as tabelas que seguem uma data de alteração. Cadastros e tabelas inteiras vêm sempre inteiros.'
export const SINCE_FUTURE = 'A data não pode ser depois de hoje.'

export const TESTING_LINE = 'Testando a ligação…'

export function readingText(name: string): string {
  return `Lendo o que o ${name} oferece`
}

export function refusedKeysText(name: string): string {
  return `O ${name} recusou as chaves`
}

export const PREFIX = 'Prefixo'
export const PREFIX_HELP = 'Vale para o nome de todas as tabelas.'
export const SEARCH_TABLE = 'Buscar tabela'
export const NO_TABLE_FOUND = 'Nenhuma tabela com esse nome.'
export const LAKE_NAME = 'Nome no lago'
export const DICTIONARY_OUT = 'Não deu para ler o dicionário agora.'
export const PICK_ONE = 'Marque ao menos uma tabela para continuar.'

export function groupBoxText(group: string): string {
  return `Marcar o grupo ${group}`
}

export function columnsText(count: number): string {
  return count === 1 ? '1 coluna' : `${count} colunas`
}

export function markedText(marked: number, limited: number): string {
  const tables = `${marked} ${marked === 1 ? 'tabela marcada' : 'tabelas marcadas'}`
  if (limited === 0) return tables
  return `${tables}, ${limited} ${limited === 1 ? 'limitada' : 'limitadas'} pela data`
}

export const INTERVAL = 'Intervalo'
export const REVIEW = 'Revisão'
export const LINK_AND_COPY = 'Ligar e copiar agora'
export const LINKING = 'Ligando…'

export function everyText(interval: string): string {
  return `A cada ${interval}, a partir de agora.`
}

export const MANUAL_HELP = 'A ligação só copia quando você clicar em Rodar agora.'
export const WEEKLY_HELP = 'Todo domingo de madrugada, a ligação lê tudo de novo.'
export const FULL_READ = 'Leitura inteira'
export const FULL_READ_MANUAL = 'Com Só manual, nada roda sozinho.'

export function nextFullText(when: string): string {
  return `Próxima: ${when}`
}

export function reviewSinceText(since: string): string {
  return since === ''
    ? `${WHOLE_HISTORY}.`
    : `Desde ${isoDayText(since)} nas tabelas que a data limita.`
}

export const STARTED = 'A primeira carga começou.'

export function startedText(tables: number, system: string): string {
  const [going, where, each] =
    tables === 1
      ? ['1 tabela está', 'ela está', 'ela']
      : [`${tables} tabelas estão`, 'cada tabela está', 'cada uma']
  return `${going} indo para o lago da empresa. Em Dados você vê onde ${where}, e ${each} vira ${UP_TO_DATE} quando termina. No ${system} de uma empresa grande a primeira carga leva horas; você pode fechar esta janela.`
}
export const SEE_IN_DATA = 'Ver em Dados'
export const ASK_COPY_MANAGER = 'Peça a quem gerencia as cópias para escolher o que copiar.'

export const LAKE_TABLES = 'Tabelas no lago'
export const OVERVIEW = 'Visão geral'
export const TABLES_TAB = i18n.t('connectors:tablesTab')
export const NOTHING_COPIED = 'Nada desta ligação é copiado para o lago.'
export const CHOOSE_WHAT = 'Escolher o que copiar'
export const NAME_FIXED = 'o nome não muda mais'
export const ONLY_COPY_MANAGER = 'Só quem gerencia as cópias muda o que se copia.'
export const LINES_STAY = 'As linhas ficam no lago da empresa.'
export const SECTION_LEAD = `${LINES_STAY} Marque outra tabela e salve: ela começa inteira, numa rodada só dela. O nome das que já existem não muda mais.`
export const WHOLE_HISTORY_ROW = '· todo o histórico'

export function chooseLeadText(system: string): string {
  return `Escolha as tabelas do ${system}, quando copiar e desde que data. ${LINES_STAY}`
}
export const SAVE = 'Salvar'
export const RUN_NOW = 'Rodar agora'
export const READ_AGAIN = i18n.t('connectors:readEverythingAgain')
export { READ_AGAIN_CONFIRM }
export const REALLY_EMPTY = 'Está vazia mesmo'
export function emptyTitle(label: string): string {
  return `Esvaziar ${label} no lago?`
}
export const EMPTY_LEAD =
  'O Conexus lê a tabela de novo agora. Se ela vier vazia outra vez, as linhas dela saem do lago.'
export const EMPTY_CONFIRM = 'Esvaziar no lago'
export function readTableAgainTitle(label: string): string {
  return `Ler ${label} de novo?`
}
export const READ_TABLE_AGAIN_LEAD = 'O lago troca o que tem desta tabela.'
export function columnBackText(name: string, kind: string): string {
  return `A coluna ${name} volta como ${kind}.`
}
const RUNNING = 'Rodando…'
export const UP_TO_DATE = 'Em dia'
export const WITH_ERROR = 'Com erro'
export const INTERRUPTED = 'Interrompida.'
const QUEUED = 'Na fila'
const COPYING = 'Copiando'
const COPIED = 'Copiada'
const UPDATING = 'Atualizando o lago'

function rowsReadText(rows: number): string {
  return rows === 1 ? '1 linha' : `${count(rows)} linhas`
}

/** Where a table of an open round is; with no progress the Hub does not know. */
export function runningText(progress: LakeTableProgress | null): string {
  if (progress === null) return RUNNING
  switch (progress.state) {
    case 'QUEUED':
      return QUEUED
    case 'COPYING':
      return `${COPYING} · ${rowsReadText(progress.read)}`
    case 'COPIED':
      return `${COPIED} · ${rowsReadText(progress.read)}`
    case 'UPDATING':
      return UPDATING
    case 'FAILED':
      return WITH_ERROR
    default:
      return progress.state satisfies never
  }
}

/** The state of one table in the tab "Rodadas", where its rows have a column of their own. */
export function tableStateText(state: LakeCopyRunTable['state'], open: boolean): string {
  if (state === null) return open ? RUNNING : NO_VALUE
  return TABLE_STATES[state]
}

const TABLE_STATES = {
  QUEUED,
  COPYING,
  COPIED,
  UPDATING,
  FAILED: WITH_ERROR,
  STOPPED: 'Parou no meio',
  NOT_REACHED: 'Não chegou',
} as const satisfies Record<NonNullable<LakeCopyRunTable['state']>, string>

export const NO_VALUE = '—'
export const RUNS_TAB = 'Rodadas'
export const RUNS_LABEL = 'Rodadas da cópia'
export const RUNS_COLUMNS = ['Começou', 'Duração', 'Linhas lidas', 'Estado'] as const
export const RUN_TABLE_COLUMNS = ['Tabela', 'Início', 'Fim', 'Duração', 'Linhas', 'Estado'] as const
export const COPY_NEVER_RAN = 'Esta cópia ainda não rodou.'
export const RUN_WITHOUT_RESULT = 'A rodada fechou sem o placar das tabelas.'
export const RUN_WITHOUT_YOURS = 'Nenhuma tabela que você lê estava nesta rodada.'

export function runTablesLabel(startedAt: string): string {
  return `Tabelas da rodada de ${startedAt}`
}

/** The line under a name on a phone: how long and how many rows, each only when there is one. */
export function phoneCountsText(length: string, read: number | null): string {
  const parts = [length === NO_VALUE ? null : length, read === null ? null : rowsReadText(read)]
  return parts.filter((part) => part !== null).join(' · ')
}

/** How long an open round had run when the screen last read it, so it moves with each read. */
export function runningForText(startedAt: string, readAt: number): string {
  return `Rodando · há ${lengthText(startedAt, new Date(readAt).toISOString())}`
}

export const STOP_COPY = 'Parar cópia'
export const STOPPING = 'Parando…'
export const STOP_TITLE = 'Parar a cópia?'
export const STOP_LEAD = 'As linhas já lidas ficam no lago; a próxima cópia continua de onde parou.'
export const STOP_OTHERS =
  'Nas outras tabelas, as linhas já lidas ficam no lago e a próxima cópia continua de onde parou.'

export function stopFirstLoadLead(count: number): string {
  return count === 1
    ? 'Esta tabela ainda não terminou a primeira carga. A próxima cópia a começa do zero:'
    : 'Estas tabelas ainda não terminaram a primeira carga. A próxima cópia começa cada uma do zero:'
}

export function stoppedByText(name: string, time: string): string {
  return `Parada por ${name} às ${time}`
}

export function readingDictionaryText(name: string): string {
  return `Lendo o dicionário do ${name}…`
}

export function otherTablesText(name: string, count: number): string {
  return `Outras tabelas do ${name} (${count})`
}

export function sinceOfTableText(since: string): string {
  return `Desde ${isoDayText(since)}`
}

export function sinceOfRowText(since: string): string {
  return `· desde ${isoDayText(since)}`
}

export function lastRunText(when: string): string {
  return `Última rodada ${when}`
}

const NEWER = 'A data nova vale a partir da próxima rodada.'
const BY_MONTH_STAY = 'nas tabelas lidas por mês, elas ficam.'
const CONTINUE_WHERE_STOPPED = 'As próximas rodadas continuam de onde pararam.'

/**
 * What saving another date did, said once saved; null when the date did not change. `weekly`: a
 * whole read comes by itself, so the date applies there without the button.
 */
export function dateEffectText(before: string, after: string, weekly: boolean): string | null {
  if (before === after) return null
  if (after !== '' && (before === '' || after > before)) {
    return weekly
      ? `${NEWER} Na próxima leitura inteira, as linhas de antes dela saem do lago; ${BY_MONTH_STAY}`
      : `${NEWER} As linhas de antes dela continuam no lago até você clicar ${READ_AGAIN}; ${BY_MONTH_STAY}`
  }
  const since = after === '' ? 'desde o começo' : `desde ${isoDayText(after)}`
  return weekly
    ? `${CONTINUE_WHERE_STOPPED} As linhas ${since} entram na próxima leitura inteira. Para trazer agora, clique ${READ_AGAIN}.`
    : `${CONTINUE_WHERE_STOPPED} Para trazer as linhas ${since}, clique ${READ_AGAIN}.`
}

export function comesWithText(label: string, system: string): string {
  return `Vem junto com ${label}: é por ela que o que o ${system} exclui sai do lago.`
}

export const READ_AGAIN_TITLE = `${READ_AGAIN}?`

export const READ_AGAIN_LEAD = 'O lago troca o que tem destas tabelas:'
export function leaveTitle(count: number): string {
  return count === 1 ? 'Tirar 1 tabela do lago?' : `Tirar ${count} tabelas do lago?`
}

export const LEAVE_LEAD = 'O lago apaga estas tabelas e as linhas delas:'
export const LEAVE_CONFIRM = 'Tirar do lago'
export const OTHERS_STAY = 'As outras tabelas seguem como sempre.'

/** What a whole read changes in one table; `DATE_*` where a saved start date limits it. */
export function readAgainEffectText(
  effect: 'DATE_CHANGED' | 'DATE_WINDOW' | 'WHOLE',
  system: string,
): string {
  switch (effect) {
    case 'DATE_WINDOW':
      return 'Janela por mês: trocam-se só os meses desde o mês da data.'
    case 'DATE_CHANGED':
      return `Só o que mudou: o que veio antes da data, ou foi apagado no ${system}, sai do lago.`
    case 'WHOLE':
      return `Vem inteira: o que foi apagado no ${system} sai do lago.`
  }
}

const KEYS_GO = 'O Conexus apaga as chaves que guardou'

/** A connection has a copy exactly when its read has an `interval`, `MANUAL` included. */
export function unlinkText(lake: LakeTablesOfConnection | undefined, failed: boolean): string {
  if (lake === undefined) {
    return failed
      ? `${KEYS_GO}. Se esta ligação tem tabelas no lago, elas também são apagadas.`
      : `${KEYS_GO}. Vendo se esta ligação tem tabelas no lago…`
  }
  return lake.interval === null
    ? `${KEYS_GO}.`
    : `${KEYS_GO} e as tabelas desta ligação que estão no lago, copiadas e tratadas.`
}

export const SEND_KEYS = 'Enviar'

export function linkPageTitle(system: string): string {
  return `Acesso do ${system}`
}

export function linkAskedText(askedBy: string, system: string, company: string): string {
  return `${askedBy} pediu o acesso do ${system} para ${company}.`
}

export function linkOnceText(askedBy: string): string {
  return `O link vale por ${CONNECTION_LINK_MINUTES} minutos e funciona uma vez. O que você escrever aqui vai para o Conexus, não para ${askedBy}.`
}

export const LINK_GONE = 'Este link venceu ou já foi usado'
export const LINK_GONE_NEXT = 'Peça um novo a quem enviou.'

export function linkDoneTitle(system: string): string {
  return `Pronto, o ${system} está ligado`
}

export function linkDoneText(askedBy: string): string {
  return `${askedBy} já pode escolher o que copiar. Você pode fechar esta página.`
}
