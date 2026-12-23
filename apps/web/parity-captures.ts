import type { Capture } from './parity.ts'
import {
  box,
  desktop,
  inSheet,
  LAYER_LIST,
  PLACES,
  TREE_P1,
  TREE_R3,
  title,
} from './parity-frame.ts'
import { QUERIES_CAPTURES } from './parity-queries-captures.ts'
import { RUNS_CAPTURES } from './parity-runs-captures.ts'
import { SOURCES_CAPTURES } from './parity-sources-captures.ts'
import { TABLE_CAPTURES } from './parity-table-captures.ts'

// The parity sheet of card #2265: each approved capture in `conexus-notes`,
// `cards/2182-dados-parte-1-o-painel-em-blocos-a-visao-geral/` (the two 390 px pages of card 2044
// in its own folder), measured on the PNG: the boxes of the frame and of the page, and the order of
// the structure labels. Every other number on the screens is made-up data and is not compared.

export { PARITY_STATES } from './parity-frame.ts'

export const CAPTURES: readonly Capture[] = [
  desktop(
    'r3-visao-a-normal-claro-1366x900',
    'Dados, a Visão geral com o que espera o sim',
    'r3-narrow',
    {
      panel: PLACES,
      regions: {
        title: title(344, 87, 97, 19),
        layers: inSheet('role=region[name="Camadas"]', box(343, 187, 984, 149)),
        needs: inSheet('role=region[name="Precisa de você"]', box(343, 390, 984, 68)),
      },
      sheet: [
        'Visão geral',
        'Camadas',
        'Abrir o Catálogo',
        'Precisa de você',
        'Fontes',
        'Execuções',
      ],
      waiting: { title: 'U7', layers: 'U8', needs: 'U8' },
    },
  ),
  desktop(
    'r3-visao-a-falha-claro-1366x900',
    'Dados, a Visão geral com o que espera o sim',
    'r3-narrow',
    {
      panel: PLACES,
      regions: {
        title: title(344, 87, 97, 19),
        layers: inSheet('role=region[name="Camadas"]', box(343, 187, 984, 149)),
        needs: inSheet('role=region[name="Precisa de você"]', box(343, 390, 984, 125)),
      },
      sheet: [
        'Visão geral',
        'Camadas',
        'Abrir o Catálogo',
        'Precisa de você',
        'Religar',
        'Fontes',
        'Execuções',
      ],
      waiting: {
        title: 'U7',
        layers: 'U8',
        needs: 'U8',
        'sheet:Religar': 'U8',
      },
    },
  ),
  desktop('r3-catalogo-hoje-normal-claro-1366x900', 'Dados, a raiz do Catálogo', 'r3', {
    panel: TREE_R3,
    regions: {
      title: title(384, 114, 79, 20),
      layers: inSheet('role=region[name="As camadas agora"]', box(383, 217, 944, 131)),
      changes: inSheet('role=region[name="O que mudou hoje"]', box(383, 404, 944, 274)),
    },
    sheet: ['Catálogo', 'As camadas agora', 'O que mudou hoje'],
    waiting: { title: 'U7', layers: 'U8', changes: 'U8' },
  }),
  desktop('r3-catalogo-hoje-falha-claro-1366x900', 'Dados, a raiz do Catálogo', 'r3', {
    panel: TREE_R3,
    regions: {
      title: title(384, 114, 79, 20),
      needs: inSheet('role=region[name="Precisa de você"]', box(383, 218, 944, 92)),
      layers: inSheet('role=region[name="As camadas agora"]', box(383, 367, 944, 131)),
    },
    sheet: ['Catálogo', 'Precisa de você', 'Religar', 'As camadas agora', 'O que mudou hoje'],
    waiting: {
      title: 'U7',
      layers: 'U8',
      needs: 'U8',
      'sheet:Religar': 'U8',
    },
  }),
  desktop(
    'p1-camada-bronze-claro-1366x900',
    'Dados, a camada Bronze com a pasta de um sistema',
    'p1',
    {
      panel: TREE_P1,
      regions: {
        title: title(393, 125, 58, 15),
        list: inSheet(LAYER_LIST, box(391, 285, 936, 190)),
      },
      sheet: ['Dados', 'Bronze', 'Acessos', 'Nome', 'Descrição', 'Frescor', 'Linhas'],
      waiting: { title: 'U7', list: 'U7' },
    },
  ),
  desktop('p1-camada-prata-claro-1366x900', 'Dados, a camada Prata com pastas', 'p1', {
    panel: TREE_P1,
    regions: { title: title(393, 125, 45, 15), list: inSheet(LAYER_LIST, box(391, 197, 936, 238)) },
    sheet: ['Dados', 'Prata', 'Nova pasta', 'Acessos', 'Nome', 'Descrição', 'Frescor', 'Linhas'],
    waiting: { title: 'U7', list: 'U7' },
  }),
  desktop('p1-pasta-vendas-claro-1366x900', 'Dados, uma pasta da Prata com tabelas', 'p1', {
    panel: TREE_P1,
    regions: { title: title(448, 125, 64, 15), list: inSheet(LAYER_LIST, box(391, 197, 936, 190)) },
    sheet: ['Dados', 'Prata', 'Nova pasta', 'Acessos', 'Nome', 'Descrição', 'Frescor', 'Linhas'],
    waiting: { title: 'U7', list: 'U7' },
  }),
  desktop('p1-pasta-sankhya-claro-1366x900', 'Dados, uma pasta do Bronze', 'p1', {
    panel: TREE_P1,
    regions: { title: title(444, 125, 59, 18), list: inSheet(LAYER_LIST, box(391, 265, 936, 334)) },
    sheet: ['Dados', 'Bronze', 'Acessos', 'Nome', 'Descrição', 'Frescor', 'Linhas'],
    waiting: { title: 'U7', list: 'U7' },
  }),
  desktop('p1-pasta-vazia-claro-1366x900', 'Dados, uma pasta vazia', 'p1', {
    panel: TREE_P1,
    regions: { title: title(448, 125, 87, 15) },
    sheet: ['Dados', 'Prata', 'Nova pasta', 'Acessos', 'Pasta vazia', 'Mover uma tabela para cá'],
    waiting: { title: 'U7', 'sheet:Nova pasta': 'U8', 'sheet:Mover uma tabela para cá': 'U8' },
  }),
  desktop('r3-pasta-falha-claro-1366x900', 'Dados, uma pasta da Prata com tabelas', 'r3', {
    panel: TREE_R3,
    sheet: ['Catálogo', 'Permissões', 'Religar', 'Nome', 'Descrição', 'Frescor', 'Criada'],
    waiting: {
      'sheet:Catálogo': 'U7',
      'sheet:Permissões': 'U7',
      'sheet:Religar': 'U8',
      'sheet:Criada': 'U8',
    },
  }),
  ...TABLE_CAPTURES,
  ...QUERIES_CAPTURES,
  ...RUNS_CAPTURES,
  ...SOURCES_CAPTURES,
]
