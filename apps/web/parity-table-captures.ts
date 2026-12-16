import { DESKTOP, PHONE } from './layout-harness.ts'
import type { Capture } from './parity.ts'
import {
  box,
  DIALOG,
  desktop,
  drawer,
  GRID,
  inSheet,
  PHONE_SHEET,
  PLACES,
  TABS,
  TOP,
  TREE_P1,
  TREE_R3,
  title,
} from './parity-frame.ts'
import { NO_WEEK, P1, R3 } from './parity-words.ts'

// The table pages, the move dialog, Tratamentos and the phone's captures of the parity sheet.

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
      waiting: {
        title: 'U7',
        'sheet:Frescor': 'U9',
        'sheet:Vem de': 'U9',
        'sheet:Quem usa': 'U9',
        'sheet:Quem lê': 'U9',
        'sheet:Quem': 'U9',
        'sheet:Lê?': 'U9',
        'sheet:De onde vem': 'U9',
      },
    },
  ),
  desktop('r3-tabela-tratada-claro-1366x900', 'Dados, a tabela tratada', 'r3', {
    panel: TREE_R3,
    regions: { title: title(372, 135, 163, 14), grid: inSheet(GRID, box(352, 251, 1006, 604)) },
    sheet: ['Catálogo', 'Abrir o tratamento', 'Consultar', ...TABS, 'Ver mais em Consultas'],
    waiting: {
      grid: 'U9',
      'sheet:Catálogo': 'U7',
      'sheet:Colunas': 'U9',
      'sheet:Ver mais em Consultas': '#2194',
    },
  }),
  desktop('r3-tabela-bruta-fechado-claro-1366x900', 'Dados, uma tabela do Bronze', 'r3', {
    panel: TREE_R3,
    regions: { title: title(373, 135, 193, 15), grid: inSheet(GRID, box(352, 251, 1006, 604)) },
    sheet: ['Catálogo', 'Rodar agora', 'Consultar', ...TABS, 'Ver mais em Consultas'],
    waiting: {
      grid: 'U9',
      'sheet:Catálogo': 'U7',
      'sheet:Colunas': 'U9',
      'sheet:Ver mais em Consultas': '#2194',
    },
  }),
  desktop(
    'r3-tabela-bruta-aberto-claro-1366x900',
    'Dados, uma tabela do Bronze, com o painel aberto',
    'r3',
    {
      panel: TREE_R3,
      regions: {
        title: title(373, 135, 193, 15),
        grid: inSheet(GRID, box(352, 251, 670, 604)),
        details: inSheet('role=complementary', box(1022, 241, 336, 651)),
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
      accepted: [NO_WEEK],
      waiting: {
        grid: 'U9',
        details: 'U9',
        'sheet:Catálogo': 'U7',
        'sheet:Colunas': 'U9',
        'sheet:Tamanho': 'U9',
        'sheet:Criada': 'U9',
      },
    },
  ),
  desktop('r3-tabela-bruta-falha-claro-1366x900', 'Dados, uma tabela do Bronze', 'r3', {
    panel: TREE_R3,
    regions: { title: title(372, 134, 184, 16), grid: inSheet(GRID, box(352, 310, 1006, 545)) },
    sheet: ['Catálogo', 'Consultar', ...TABS, 'Religar', 'Ver mais em Consultas'],
    waiting: {
      grid: 'U9',
      'sheet:Catálogo': 'U7',
      'sheet:Colunas': 'U9',
      'sheet:Religar': 'U9',
      'sheet:Ver mais em Consultas': '#2194',
    },
  }),
  desktop('r3-tabela-negocio-claro-1366x900', 'Dados, a tabela do Ouro', 'r3', {
    panel: TREE_R3,
    regions: { title: title(373, 134, 232, 16) },
    sheet: ['Catálogo', ...TABS],
    waiting: { 'sheet:Catálogo': 'U7', 'sheet:Colunas': 'U9' },
  }),
  desktop(
    'r3-tabela-qualidade-claro-1366x900',
    'Dados, a aba Qualidade de uma tabela travada',
    'r3',
    {
      panel: TREE_R3,
      regions: { title: title(372, 134, 184, 16) },
      sheet: ['Catálogo', 'Consultar', ...TABS, 'Religar'],
      waiting: {
        'sheet:Catálogo': 'U7',
        'sheet:Colunas': 'U9',
        'sheet:Religar': 'U9',
      },
    },
  ),
  ...(
    [
      [
        'p1-mover-normal-claro-1366x900',
        'Dados, Mover com quem lê e o alcance',
        box(298, 235, 770, 430),
      ],
      [
        'p1-mover-avisa-claro-1366x900',
        'Dados, Mover com quem lê e o alcance',
        box(298, 211, 770, 479),
      ],
      [
        'p1-mover-reescreve-claro-1366x900',
        'Dados, Mover com quem lê e o alcance',
        box(298, 221, 770, 458),
      ],
      ['p1-mover-recusa-claro-1366x900', 'Dados, Mover recusado', box(298, 293, 770, 314)],
    ] as const
  ).map(
    ([name, state, measured]): Capture => ({
      name,
      viewport: DESKTOP,
      state,
      regions: { dialog: { locator: DIALOG, box: measured } },
      labels: { dialog: ['Mover tabela', 'Cancelar', 'Mover'] },
      accepted: P1,
      waiting: { dialog: 'U9' },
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
      waiting: { title: 'U7' },
    },
  ),
  drawer('r3-catalogo-gaveta-aberta-claro-390x844', 'Dados, a raiz do Catálogo', TREE_R3, R3, {}),
  drawer(
    'p1-pasta-vendas-gaveta-claro-390x844',
    'Dados, uma pasta da Prata com tabelas',
    TREE_P1,
    P1,
    {
      'drawer:Buscar nos dados': 'U4',
      'drawer:Nova pasta': 'U4',
    },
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
    waiting: { tree: 'U8', 'sheet:Ver a árvore do catálogo': 'U8' },
  },
  {
    name: 'r3-tabela-tratada-claro-390x844',
    viewport: PHONE,
    state: 'Dados, a tabela tratada',
    regions: { top: TOP, sheet: PHONE_SHEET },
    labels: { sheet: ['Catálogo', 'Linhas'] },
    accepted: R3,
    waiting: { 'sheet:Catálogo': 'U7' },
  },
]
