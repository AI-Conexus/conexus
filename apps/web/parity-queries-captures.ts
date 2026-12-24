import type { Capture, Region } from './parity.ts'
import { box, desktop, inSheet, PANEL, SHEET, title } from './parity-frame.ts'
import { FOOT_NO_TABLE, NO_ERROR_MARK, PANEL_TABS, RUN_200 } from './parity-words.ts'

// The three captures of Consultas of card #2182 (U5), measured on the PNG in `conexus-notes`: the
// frame is the r3's, the page is the query, its buttons and what the lake answered.

const RUN = 'Rodar · 100 linhas'
const HINT = ['Ctrl Enter', 'roda. Ler fica no Registro de leituras.']
const PANEL_WORDS = [
  'Consultas',
  'Lugares de Dados',
  'Consultas',
  'Tabelas',
  'Salvas',
  'Recentes',
  'Rafael, ontem',
]
const SAVED_NAMES =
  /^(Vendas de hoje por loja|Hoje por forma de pagamento|O que está acabando|Vendas por vendedor no mês.*)$/
const OWNERS = /^(Rafael|Marina), ontem$/

/** What the three captures share: the editor, its two buttons and the panel's tabs. */
function shared(name: string, newTitle: Region): Record<string, Region> {
  return {
    title: newTitle,
    editor: inSheet('[data-slot=code-gutter] >> xpath=..', box(372, 104, 967, 143)),
    run: inSheet('role=button[name=/^Rodar/]', box(372, 256, 153, 32)),
    save: inSheet('role=button[name="Salvar"s]', box(534, 256, 89, 32)),
    tabs: { locator: `${PANEL} >> role=tablist`, box: box(82, 96, 263, 30) },
    ...(name === 'normal'
      ? {
          pill: inSheet('[data-slot=badge]', box(548, 70, 43, 20)),
          current: {
            locator: `${PANEL} >> ul >> [data-status=active]`,
            box: box(81, 168, 264, 50),
          },
        }
      : {}),
  }
}

const WAITING = {
  // Recentes is the server's read of one's own queries, card #2234 (#2182's U9).
  'panel:Recentes': '#2234',
} as const

function capture(
  name: string,
  state: string,
  heading: Region,
  page: {
    regions: Record<string, Region>
    sheet: readonly string[]
    waiting?: Capture['waiting']
    accepted?: Capture['accepted']
  },
): Capture {
  return desktop(`r3-consultas-${name}-claro-1366x900`, state, 'r3', {
    panel: PANEL_WORDS,
    own: true,
    data: [SAVED_NAMES, OWNERS],
    regions: { ...shared(name, heading), ...page.regions },
    sheet: page.sheet,
    accepted: [PANEL_TABS, RUN_200, ...(page.accepted ?? [])],
    waiting: { ...WAITING, ...page.waiting },
  })
}

export const QUERIES_CAPTURES: readonly Capture[] = [
  capture(
    'normal',
    'Consultas, uma salva aberta com o resultado na grade',
    title(372, 72, 168, 17),
    {
      regions: {
        head: inSheet('thead', box(352, 298, 1006, 38)),
        foot: {
          locator: `${SHEET} >> [data-slot=grid-foot] > span:nth-child(2)`,
          box: box(1073, 866, 265, 16),
          text: true,
        },
      },
      sheet: ['Salva', 'Nova', RUN, 'Salvar', ...HINT],
      accepted: [FOOT_NO_TABLE],
    },
  ),
  capture('vazio', 'Consultas, a página em branco', title(372, 72, 101, 16), {
    regions: {
      glyph: {
        locator: `${SHEET} >> [data-slot=grid-glyph]`,
        box: box(713, 509, 284, 51),
        page: true,
        centered: true,
      },
    },
    sheet: [
      'Nova',
      RUN,
      'Salvar',
      ...HINT,
      'Rode uma consulta para ver o resultado aqui',
      'Escreva o SQL ou comece por uma salva. Para citar uma tabela, abra Tabelas no painel ao lado.',
    ],
  }),
  capture('falha', 'Consultas, a consulta recusada', title(372, 72, 101, 16), {
    regions: {
      alert: inSheet('[data-slot=alert-box]', box(372, 298, 966, 48)),
      // The box is 10px shorter without "Trocar por from" (NO_ERROR_MARK): the icon keeps its middle.
      alertIcon: inSheet('[data-slot=alert-box] svg', box(386, 309, 16, 16)),
    },
    sheet: ['Nova', RUN, 'Salvar', ...HINT],
    accepted: [NO_ERROR_MARK],
  }),
]
