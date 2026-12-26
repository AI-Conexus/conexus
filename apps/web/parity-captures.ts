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
import {
  COPY_AGAIN,
  FOLDER_WITHOUT_CREATED,
  noUnderline,
  oneScale,
  P1_ACCESS,
  P1_ROOT,
  TODAY_AS_BUILT,
} from './parity-words.ts'

// The parity sheet of card #2265: each approved capture in `conexus-notes`,
// `cards/2182-dados-parte-1-o-painel-em-blocos-a-visao-geral/` (the two 390 px pages of card 2044
// in its own folder), measured on the PNG: the boxes of the frame and of the page, and the order of
// the structure labels. Every other number on the screens is made-up data and is not compared.

export { PARITY_STATES } from './parity-frame.ts'

export const CAPTURES: readonly Capture[] = [
  desktop('r3-visao-a-normal-claro-1366x900', 'Paridade, a Visão geral', 'r3-narrow', {
    panel: PLACES,
    regions: {
      title: title(344, 87, 97, 19),
      layers: inSheet('role=region[name="Camadas"]', box(343, 187, 984, 149)),
      needs: inSheet('role=region[name="Precisa de você"]', box(343, 390, 984, 68)),
    },
    sheet: ['Visão geral', 'Camadas', 'Abrir o Catálogo', 'Precisa de você', 'Fontes', 'Execuções'],
    accepted: [noUnderline(['needs', 'layers'])],
  }),
  desktop('r3-visao-a-falha-claro-1366x900', 'Paridade, a Visão geral com uma queda', 'r3-narrow', {
    panel: PLACES.flatMap((place) => (place === 'Fontes' ? [place, '1 caiu'] : [place])),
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
    accepted: [noUnderline(['needs', 'layers']), COPY_AGAIN],
  }),
  desktop('r3-catalogo-hoje-normal-claro-1366x900', 'Paridade, a raiz do Catálogo', 'r3', {
    panel: TREE_R3,
    regions: {
      title: title(384, 114, 79, 20),
      layers: inSheet('role=region[name="As camadas agora"]', box(383, 217, 944, 131)),
      changes: inSheet('role=region[name="O que mudou hoje"]', box(383, 404, 944, 274)),
    },
    sheet: ['Catálogo', 'As camadas agora', 'O que mudou hoje'],
    // The capture boxes the day's list alone and draws it lower; the region is the whole section.
    accepted: [TODAY_AS_BUILT],
  }),
  desktop(
    'r3-catalogo-hoje-falha-claro-1366x900',
    'Paridade, a raiz do Catálogo com uma queda',
    'r3',
    {
      panel: TREE_R3,
      regions: {
        title: title(384, 114, 79, 20),
        needs: inSheet('role=region[name="Precisa de você"]', box(383, 218, 944, 92)),
        layers: inSheet('role=region[name="As camadas agora"]', box(383, 367, 944, 131)),
      },
      sheet: ['Catálogo', 'Precisa de você', 'Religar', 'As camadas agora', 'O que mudou hoje'],
      accepted: [COPY_AGAIN],
    },
  ),
  desktop('p1-camada-bronze-claro-1366x900', 'Paridade, a camada Bronze', 'p1', {
    panel: TREE_P1,
    regions: {
      title: title(393, 125, 58, 15),
      list: inSheet(LAYER_LIST, box(391, 285, 936, 190)),
    },
    sheet: ['Dados', 'Bronze', 'Acessos', 'Nome', 'Descrição', 'Frescor', 'Linhas'],
    accepted: [oneScale(['list'])],
  }),
  desktop('p1-camada-prata-claro-1366x900', 'Paridade, a camada Prata', 'p1', {
    panel: TREE_P1,
    regions: { title: title(393, 125, 45, 15), list: inSheet(LAYER_LIST, box(391, 197, 936, 238)) },
    sheet: ['Dados', 'Prata', 'Nova pasta', 'Acessos', 'Nome', 'Descrição', 'Frescor', 'Linhas'],
    accepted: [oneScale(['list'])],
  }),
  desktop('p1-pasta-vendas-claro-1366x900', 'Paridade, uma pasta da Prata', 'p1', {
    panel: TREE_P1,
    regions: { title: title(448, 125, 64, 15), list: inSheet(LAYER_LIST, box(391, 197, 936, 190)) },
    sheet: ['Dados', 'Prata', 'Nova pasta', 'Acessos', 'Nome', 'Descrição', 'Frescor', 'Linhas'],
    accepted: [oneScale(['list'])],
  }),
  desktop('p1-pasta-sankhya-claro-1366x900', 'Paridade, uma pasta do Bronze', 'p1', {
    panel: TREE_P1,
    regions: { title: title(444, 125, 59, 18), list: inSheet(LAYER_LIST, box(391, 265, 936, 334)) },
    sheet: ['Dados', 'Bronze', 'Acessos', 'Nome', 'Descrição', 'Frescor', 'Linhas'],
    accepted: [oneScale(['list'])],
  }),
  desktop('p1-pasta-vazia-claro-1366x900', 'Paridade, uma pasta vazia', 'p1', {
    // The empty folder is open in the tree, and says so under its name there too.
    panel: TREE_P1.flatMap((label) => (label === 'Prata' ? [label, 'Pasta vazia'] : [label])),
    regions: { title: title(448, 125, 87, 15) },
    sheet: [
      'Dados',
      'Prata',
      'Criada hoje, ainda vazia.',
      'Nova pasta',
      'Acessos',
      'Pasta vazia',
      'Mover uma tabela para cá',
    ],
    waiting: { 'panel:+Apps': '#2265' },
  }),
  desktop('r3-pasta-falha-claro-1366x900', 'Paridade, uma pasta caída', 'r3', {
    panel: TREE_R3,
    sheet: ['Catálogo', 'Permissões', 'Religar', 'Nome', 'Descrição', 'Frescor', 'Criada'],
    // The 10/12 round (p1) draws the folder's list without "Criada".
    accepted: [P1_ROOT, P1_ACCESS, FOLDER_WITHOUT_CREATED, COPY_AGAIN],
  }),
  ...TABLE_CAPTURES,
  ...QUERIES_CAPTURES,
  ...RUNS_CAPTURES,
  ...SOURCES_CAPTURES,
]
