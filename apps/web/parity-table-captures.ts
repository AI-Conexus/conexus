import { DESKTOP, PHONE } from './layout-harness.ts'
import type { Capture } from './parity.ts'
import {
  box,
  DIALOG,
  desktop,
  drawer,
  GRID,
  GRID_ROW,
  inSheet,
  PHONE_SHEET,
  PLACES,
  TABS,
  TOP,
  TREE_P1,
  TREE_R3,
  title,
} from './parity-frame.ts'
import {
  COPY_AGAIN,
  MOVE_REFUSES_LESS,
  MOVE_REWRITES,
  MOVE_STAYS,
  NO_WEEK,
  oneScale,
  P1,
  P1_ROOT,
  P1_TITLE_INSET,
  R3,
  TABLE_TABS_STAY,
} from './parity-words.ts'

// The table pages, the move dialog, Tratamentos and the phone's captures of the parity sheet.

const MOVE_LABELS = ['Mover tabela', 'Cancelar', 'Mover']

/** The grid filling the sheet under its strip, and its first row, which says how tall a row is. */
function grid(measured: ReturnType<typeof box>, first: ReturnType<typeof box>) {
  return {
    grid: { ...inSheet(GRID, measured), stretched: true },
    row: inSheet(GRID_ROW, first),
  } as const
}

export const TABLE_CAPTURES: readonly Capture[] = [
  desktop(
    'p1-tabela-metas-claro-1366x900',
    'Dados, uma tabela da Prata de nome comprido em duas pastas',
    'p1',
    {
      panel: TREE_P1,
      regions: { title: title(393, 124, 317, 19) },
      sheet: [
        'Dados',
        'Prata',
        'Mover',
        'Acessos',
        'Linhas',
        'Frescor',
        'Vem de',
        'Quem usa',
        'Quem lê',
        'Quem',
        'Lê?',
        'De onde vem',
      ],
      accepted: [TABLE_TABS_STAY],
      waiting: {},
    },
  ),
  desktop('r3-tabela-tratada-claro-1366x900', 'Dados, a tabela tratada', 'r3', {
    panel: TREE_R3,
    regions: {
      title: title(372, 135, 163, 14),
      ...grid(box(352, 251, 1006, 604), box(352, 289, 1006, 34)),
    },
    sheet: ['Catálogo', 'Abrir o tratamento', 'Consultar', ...TABS, 'Ver mais em Consultas'],
    accepted: [oneScale(['row']), P1_ROOT, P1_TITLE_INSET],
    waiting: {},
  }),
  desktop('r3-tabela-bruta-fechado-claro-1366x900', 'Paridade, uma tabela do Bronze', 'r3', {
    panel: TREE_R3,
    regions: {
      title: title(373, 135, 193, 15),
      ...grid(box(352, 251, 1006, 604), box(352, 289, 1006, 34)),
    },
    sheet: ['Catálogo', 'Rodar agora', 'Consultar', ...TABS, 'Ver mais em Consultas'],
    accepted: [oneScale(['row']), P1_ROOT, P1_TITLE_INSET],
    waiting: {},
  }),
  desktop(
    'r3-tabela-bruta-aberto-claro-1366x900',
    'Paridade, uma tabela do Bronze, com o painel aberto',
    'r3',
    {
      panel: TREE_R3,
      regions: {
        title: title(373, 135, 193, 15),
        grid: { ...inSheet(GRID, box(352, 251, 670, 604)), stretched: true },
        details: {
          ...inSheet('role=complementary', box(1022, 241, 336, 651)),
          docked: true,
          stretched: true,
        },
      },
      sheet: [
        'Catálogo',
        'Rodar agora',
        'Consultar',
        ...TABS,
        'Detalhes',
        'Tamanho',
        'Atualizada',
        'Criada',
        'Fonte',
      ],
      accepted: [NO_WEEK, P1_ROOT, P1_TITLE_INSET],
      waiting: {},
    },
  ),
  desktop('r3-tabela-bruta-falha-claro-1366x900', 'Paridade, uma tabela do Bronze caída', 'r3', {
    panel: TREE_R3,
    regions: {
      title: title(372, 134, 184, 16),
      ...grid(box(352, 310, 1006, 545), box(352, 348, 1006, 34)),
    },
    sheet: ['Catálogo', 'Consultar', ...TABS, 'Religar', 'Ver mais em Consultas'],
    accepted: [oneScale(['row']), P1_ROOT, P1_TITLE_INSET, COPY_AGAIN],
    waiting: {},
  }),
  desktop('r3-tabela-negocio-claro-1366x900', 'Dados, a tabela do Ouro', 'r3', {
    panel: TREE_R3,
    regions: { title: title(373, 134, 232, 16) },
    sheet: ['Catálogo', ...TABS],
    accepted: [P1_ROOT, P1_TITLE_INSET],
    waiting: {},
  }),
  desktop(
    'r3-tabela-qualidade-claro-1366x900',
    'Paridade, a Qualidade de uma tabela do Bronze caída',
    'r3',
    {
      panel: TREE_R3,
      regions: { title: title(372, 134, 184, 16) },
      sheet: ['Catálogo', 'Consultar', ...TABS, 'Religar'],
      accepted: [P1_ROOT, P1_TITLE_INSET, COPY_AGAIN],
      waiting: {},
    },
  ),
  // The founder took E1 "B" (2026-12-10, "Reescreve") over the "Recusa" and "Avisa" the prototype
  // also drew, so the Hub moves a table its treatments read and refuses only SQL it cannot rewrite
  // (MOVE_REWRITES).
  ...(
    [
      [
        'p1-mover-normal-claro-1366x900',
        'Paridade, mover sem tratamento que leia',
        box(298, 235, 770, 430),
        MOVE_LABELS,
        P1,
      ],
      [
        'p1-mover-avisa-claro-1366x900',
        'Paridade, mover com quem lê',
        box(298, 211, 770, 479),
        MOVE_LABELS,
        [...P1, MOVE_REWRITES],
      ],
      [
        'p1-mover-reescreve-claro-1366x900',
        'Dados, Mover com quem lê e o alcance',
        box(298, 221, 770, 458),
        MOVE_LABELS,
        [...P1, MOVE_STAYS],
      ],
      [
        'p1-mover-recusa-claro-1366x900',
        'Paridade, mover recusado',
        box(298, 293, 770, 314),
        ['Mover tabela', 'Não dá para mover agora.', 'Entendi'],
        [...P1, MOVE_REFUSES_LESS],
      ],
    ] as const
  ).map(
    ([name, state, measured, labels, accepted]): Capture => ({
      name,
      viewport: DESKTOP,
      state,
      regions: { dialog: { locator: DIALOG, box: measured } },
      labels: { dialog: labels },
      accepted,
      waiting: {},
    }),
  ),
  desktop(
    'r3-tratamentos-claro-1366x900',
    'Dados, Tratamentos com a proposta à espera',
    'r3-narrow',
    {
      panel: PLACES,
      regions: { title: title(344, 87, 111, 15) },
      sheet: [
        'Tratamentos',
        'Novo tratamento',
        'Rodar agora',
        'Tratamento',
        'Lê de',
        'Versão',
        'Última',
      ],
      waiting: {},
    },
  ),
  drawer('r3-catalogo-gaveta-aberta-claro-390x844', 'Dados, a raiz do Catálogo', TREE_R3, R3, {}),
  drawer(
    'p1-pasta-vendas-gaveta-claro-390x844',
    'Dados, uma pasta da Prata com tabelas',
    TREE_P1,
    P1,
    {},
  ),
  {
    name: 'r3-camada-claro-390x844',
    viewport: PHONE,
    state: 'Dados, a camada Bronze com a pasta de um sistema',
    regions: {
      top: TOP,
      sheet: PHONE_SHEET,
      title: title(16, 162, 66, 15),
      tree: inSheet(':is(a, button):has-text("Ver a árvore do catálogo")', box(15, 248, 360, 34)),
    },
    labels: { sheet: ['Catálogo', 'Ver a árvore do catálogo'] },
    anchor: 'title',
    accepted: R3,
    waiting: {},
  },
  {
    name: 'r3-tabela-tratada-claro-390x844',
    viewport: PHONE,
    state: 'Dados, a tabela tratada',
    regions: {
      top: TOP,
      sheet: PHONE_SHEET,
      title: title(16, 148, 139, 15),
      tree: inSheet('button[aria-label="Ver a árvore do catálogo"]', box(16, 107, 28, 28)),
    },
    labels: { sheet: ['Catálogo', 'Linhas'] },
    anchor: 'title',
    accepted: [...R3, P1_ROOT],
    waiting: {},
  },
]
