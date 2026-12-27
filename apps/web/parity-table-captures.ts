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
import { COPY_AGAIN, NO_WEEK, P1, P1_ROOT, R3, TABLE_TABS_STAY } from './parity-words.ts'

// The table pages, the move dialog, Tratamentos and the phone's captures of the parity sheet.

const MOVE_LABELS = ['Mover tabela', 'Cancelar', 'Mover']

/** The grid filling the sheet under the table's header. */
function grid(measured: ReturnType<typeof box>) {
  const first = box(measured.x, measured.y + 32, measured.width, 28)
  return {
    grid: { ...inSheet(GRID, measured), stretched: true },
    row: inSheet('role=grid >> tbody tr >> nth=0', first),
  } as const
}

export const TABLE_CAPTURES: readonly Capture[] = [
  desktop(
    'p1-tabela-metas-claro-1366x900',
    'Dados, uma tabela da Prata de nome comprido em duas pastas',
    'r4',
    {
      panel: TREE_P1,
      regions: { title: title(377, 63, 213, 21) },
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
  desktop('r3-tabela-tratada-claro-1366x900', 'Dados, a tabela tratada', 'r4', {
    panel: TREE_R3,
    regions: {
      title: title(377, 63, 213, 21),
      ...grid(box(353, 193, 1013, 707)),
    },
    sheet: ['Catálogo', 'Abrir o tratamento', 'Consultar', ...TABS, 'Ver mais em Consultas'],
    accepted: [P1_ROOT],
    waiting: {},
  }),
  desktop('r3-tabela-bruta-fechado-claro-1366x900', 'Paridade, uma tabela do Bronze', 'r4', {
    panel: TREE_R3,
    regions: {
      title: title(377, 63, 213, 21),
      ...grid(box(353, 193, 1013, 707)),
    },
    sheet: ['Catálogo', 'Rodar agora', 'Consultar', ...TABS, 'Ver mais em Consultas'],
    accepted: [P1_ROOT],
    waiting: {},
  }),
  desktop(
    'r3-tabela-bruta-aberto-claro-1366x900',
    'Paridade, uma tabela do Bronze, com o painel aberto',
    'r4',
    {
      panel: TREE_R3,
      regions: {
        title: title(377, 63, 213, 21),
        grid: { ...inSheet(GRID, box(353, 193, 677, 707)), stretched: true },
        details: {
          ...inSheet('role=complementary', box(1030, 184, 336, 716)),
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
      accepted: [NO_WEEK, P1_ROOT],
      waiting: {},
    },
  ),
  desktop('r3-tabela-bruta-falha-claro-1366x900', 'Paridade, uma tabela do Bronze caída', 'r4', {
    panel: TREE_R3,
    regions: {
      title: title(377, 63, 213, 21),
      grid: { ...inSheet(GRID, box(353, 232, 1013, 668)), across: true },
    },
    sheet: ['Catálogo', 'Consultar', ...TABS, 'Religar', 'Ver mais em Consultas'],
    accepted: [P1_ROOT, COPY_AGAIN],
    waiting: {},
  }),
  desktop('r3-tabela-negocio-claro-1366x900', 'Dados, a tabela do Ouro', 'r4', {
    panel: TREE_R3,
    regions: { title: title(377, 63, 174, 21) },
    sheet: ['Catálogo', ...TABS],
    accepted: [P1_ROOT],
    waiting: {},
  }),
  desktop(
    'r3-tabela-qualidade-claro-1366x900',
    'Paridade, a Qualidade de uma tabela do Bronze caída',
    'r4',
    {
      panel: TREE_R3,
      regions: { title: title(377, 63, 300, 21) },
      sheet: ['Catálogo', 'Consultar', ...TABS, 'Religar'],
      accepted: [P1_ROOT, COPY_AGAIN],
      waiting: {},
    },
  ),
  // The founder took E1 "B" (2026-12-10, "Reescreve") over the "Recusa" and "Avisa" the prototype
  // also drew, so the Hub moves a table its treatments read and refuses only SQL it cannot rewrite.
  ...(
    [
      [
        'p1-mover-normal-claro-1366x900',
        'Paridade, mover sem tratamento que leia',
        box(443, 173, 480, 430),
        MOVE_LABELS,
        P1,
      ],
      [
        'p1-mover-avisa-claro-1366x900',
        'Paridade, mover com quem lê',
        box(443, 173, 480, 479),
        MOVE_LABELS,
        [...P1],
      ],
      [
        'p1-mover-reescreve-claro-1366x900',
        'Dados, Mover com quem lê e o alcance',
        box(443, 173, 480, 458),
        MOVE_LABELS,
        [...P1],
      ],
      [
        'p1-mover-recusa-claro-1366x900',
        'Paridade, mover recusado',
        box(443, 173, 480, 314),
        ['Mover tabela', 'Não dá para mover agora.', 'Entendi'],
        [...P1],
      ],
    ] as const
  ).map(
    ([name, state, measured, labels, accepted]): Capture => ({
      name,
      viewport: DESKTOP,
      state,
      // Card 2444 drew the window 480 px wide; its height is the made-up folders'.
      regions: { dialog: { locator: DIALOG, box: measured, across: true } },
      labels: { dialog: labels },
      accepted,
      waiting: {},
    }),
  ),
  desktop('r3-tratamentos-claro-1366x900', 'Dados, Tratamentos com a proposta à espera', 'r4', {
    panel: PLACES,
    regions: { title: title(385, 25, 111, 26) },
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
  }),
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
      title: title(64, 137, 60, 26),
      // The prototype draws this button 44 px tall; the Hub's one button is drawn 32 and
      // touched 44, so only its left edge and width are compared.
      tree: {
        ...inSheet(':is(a, button):has-text("Ver a árvore do catálogo")', box(16, 284, 358, 44)),
        across: true,
      },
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
