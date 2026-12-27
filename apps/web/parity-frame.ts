import { DESKTOP, PHONE } from './layout-harness.ts'
import type { Accepted, Box, Capture, Region } from './parity.ts'
import { FOLDER_PARITY_STATES } from './parity-states.ts'
import { TABLE_PARITY_STATES } from './parity-table-states.ts'
import { CLOSE_LINE, P1, PLANNED_LOOK, R3, WIDE_PANEL } from './parity-words.ts'
import type { State } from './sweep-kit.ts'
import { STATES } from './sweep-states.ts'

// The pieces of the parity sheet (card #2265): the frame each round of the prototype draws, the
// structure labels of its panels, and what the frame still lacks today, by the unit that brings it.

const RAIL = '[data-slot=sidebar-container] [data-slot=sidebar-rail-column]'
export const PANEL = '[data-slot=sidebar-container] [data-sidebar=sidebar]'
export const SHEET = '[data-slot=sidebar-inset]'
const DRAWER = 'role=dialog[name="Navegação"]'

export function box(x: number, y: number, width: number, height: number): Box {
  return { x, y, width, height }
}

export function title(x: number, y: number, width: number, height: number): Region {
  return { locator: `${SHEET} h1`, box: box(x, y, width, height), text: true, page: true }
}

export function inSheet(locator: string, measured: Box): Region {
  return { locator: `${SHEET} >> ${locator}`, box: measured, page: true }
}

const RAIL_LABELS = [
  'Início',
  'Conversas',
  'Dados',
  'Agentes',
  'Apps',
  'Buscar',
  'Avisos',
  'Ajustes',
]
export const PLACES = [
  'Dados',
  'Nova conversa',
  'Buscar ou ir para…',
  'Ctrl K',
  'Visão geral',
  'Trazer',
  'Fontes',
  'Execuções',
  'Explorar',
  'Catálogo',
  'Consultas',
  'Conhecimento',
  'Transformar',
  'Tratamentos',
  'Linhagem',
  'Governar',
  'Registro de leituras',
  'Permissões',
]
export const TREE_P1 = [
  'Catálogo',
  'Lugares de Dados',
  'Buscar nos dados',
  'Camadas',
  'Bronze',
  'Prata',
  'Ouro',
  'Nova pasta',
]
/** The made-up data the closed regions show: the company, its initials, the folders and the tables. */
const DATA = [
  /^[A-Z]{1,2}$/,
  /^Empresa de Nome/,
  /^[Ss]ankhya$/,
  /^(vendas|notas|pedidos|venda)$/,
  /^(whatsapp|planilhas|estoque|financeiro)$/,
  /^(itens_pedido|clientes|produtos|mensagens|escala)$/,
  /^regiao_/,
  /^norte$/,
  /^metas_de_vendas_/,
]
export const TREE_R3 = ['Catálogo', 'Lugares de Dados', 'Camadas', 'Apps']
export const TABS = ['Linhas', 'Colunas', 'Linhagem', 'Execuções', 'Qualidade', 'Permissões']

export type Waiting = Capture['waiting']

/** The panel of the places, which a screen may extend with the counts it says. */
function isPlaces(panel: readonly string[]): boolean {
  return panel.includes('Explorar')
}

/** What each panel still lacks today, by the unit or card that brings it. */
const PLACES_WAITING: Waiting = {}
/** The founder put the Apps group header in the tree (2026-12-17), which the p1 round's tree does not draw: it is the cartão's difference (#2265). */
const APPS_LINE = '#2265'
const TREE_WAITING: Waiting = { 'panel:+Apps': APPS_LINE }

/** `r4` is the prototype of card 2444, which replaces the earlier rounds on the screens it redrew. */
type Round = 'p1' | 'r3' | 'r3-narrow' | 'r4'

/** The frame at 1366 px: the rail, the panel and the sheet, as each round of the prototype draws them. */
function frame(round: Round, panel: readonly string[], own: boolean) {
  const sheet = {
    p1: box(360, 8, 998, 884),
    r3: box(352, 8, 1006, 884),
    'r3-narrow': box(312, 8, 1046, 884),
    // Card 2444's prototype draws the sheet flush, so its boxes are read as they are.
    r4: undefined,
  }
  const width = round === 'r3-narrow' ? 240 : 280
  const tree = !isPlaces(panel) && !own
  const places = isPlaces(panel)
  return {
    regions: {
      rail: { locator: RAIL, box: box(0, 0, 72, 900) },
      panel: { locator: PANEL, box: box(72, 0, width, 900) },
      // Flush against the panel and the window (founder's "B", 2026-12-24).
      sheet: {
        locator: SHEET,
        box: box(72 + width, 0, DESKTOP.width - 72 - width, DESKTOP.height),
        ...(sheet[round] === undefined ? {} : { inset: sheet[round] }),
      },
      ...(places
        ? {
            // r3's head sits in its 240 px panel at 226 px; the 280 px panel (WIDE_PANEL) gives the
            // same head 264 px, so the width is the one the build must draw and y and height are r3's.
            newChat: { locator: `${PANEL} [data-planned]`, box: box(80, 56, 264, 36) },
            panelSearch: {
              locator: `${PANEL} [data-slot=panel-search]`,
              box: box(80, 100, 264, 32),
            },
          }
        : {}),
      ...(tree
        ? {
            panelSearch: { locator: `${PANEL} [data-slot=input-group]`, box: box(81, 94, 264, 32) },
          }
        : {}),
    },
    labels: { rail: RAIL_LABELS, panel },
  }
}

export function desktop(
  name: string,
  state: string,
  round: Round,
  page: {
    panel: readonly string[]
    regions?: Readonly<Record<string, Region>>
    sheet: readonly string[]
    accepted?: readonly Accepted[]
    waiting?: Waiting
    /** The panel is the place's own, with neither Dados' search nor its Apps line. */
    own?: true
    /** More made-up data the closed regions show. */
    data?: readonly RegExp[]
  },
): Capture {
  const shell = frame(round, page.panel, page.own === true)
  const regions = page.regions ?? {}
  return {
    name,
    viewport: DESKTOP,
    state,
    regions: { ...shell.regions, ...regions },
    labels: { ...shell.labels, sheet: page.sheet },
    closed: ['rail', 'panel'],
    data: [...DATA, ...(page.data ?? [])],
    ...('title' in regions ? { anchor: 'title' } : {}),
    accepted: [
      ...(round === 'p1' ? P1 : R3),
      ...(round === 'r3-narrow' ? [WIDE_PANEL] : []),
      ...(isPlaces(page.panel) ? [PLANNED_LOOK] : []),
      ...(page.accepted ?? []),
    ],
    waiting: {
      ...(isPlaces(page.panel) ? PLACES_WAITING : page.panel === TREE_P1 ? TREE_WAITING : {}),
      ...page.waiting,
    },
  }
}

/** The phone's drawer open over a state: the rail and the panel together. */
function withDrawer(state: string): State {
  const under = STATES.find((one) => one.name === state)
  if (under === undefined) throw new Error(`no state "${state}"`)
  return {
    ...under,
    name: `${state}, a gaveta aberta`,
    settle: async (page) => {
      await under.settle(page)
      await page.getByRole('button', { name: /^Abrir navegação/ }).click()
      await page.getByRole('dialog', { name: 'Navegação' }).waitFor()
    },
  }
}

/** A table's page with its side panel open. */
function withDetails(state: string): State {
  const under = [...STATES, ...TABLE_PARITY_STATES].find((one) => one.name === state)
  if (under === undefined) throw new Error(`no state "${state}"`)
  return {
    ...under,
    name: `${state}, com o painel aberto`,
    settle: async (page) => {
      await under.settle(page)
      await page.getByRole('button', { name: 'Detalhes da tabela' }).click()
      await page.getByRole('complementary').waitFor()
    },
  }
}

/** The states only the captures read: a phone's drawer, a table's side panel, opened over a page. */
export const PARITY_STATES: readonly State[] = [
  ...FOLDER_PARITY_STATES,
  ...TABLE_PARITY_STATES,
  withDetails('Paridade, uma tabela do Bronze'),
  withDrawer('Dados, a raiz do Catálogo'),
  withDrawer('Dados, uma pasta da Prata com tabelas'),
]

export function drawer(
  name: string,
  state: string,
  panel: readonly string[],
  accepted: readonly Accepted[],
  waiting: Waiting,
): Capture {
  return {
    name,
    viewport: PHONE,
    state: `${state}, a gaveta aberta`,
    regions: { drawer: { locator: DRAWER, box: box(0, 0, 352, 844) } },
    labels: { drawer: [...RAIL_LABELS, ...panel] },
    closed: ['drawer'],
    data: [...DATA, /^Navegação$/],
    accepted: [...accepted, CLOSE_LINE],
    waiting: { ...(panel === TREE_P1 ? { 'drawer:+Apps': APPS_LINE } : {}), ...waiting },
  }
}

export const TOP = { locator: `${SHEET} > header`, box: box(0, 0, 390, 52) }
export const PHONE_SHEET = { locator: SHEET, box: box(0, 0, 390, 844) }

export const LAYER_LIST = '[data-slot=layer-list]'
/** The grid's own room, which scrolls: what the capture draws as the grid, however many rows it holds. */
export const GRID = '[role=grid] >> xpath=..'
export const GRID_ROW = '[role=grid] tbody tr'
export const DIALOG = 'role=dialog'
