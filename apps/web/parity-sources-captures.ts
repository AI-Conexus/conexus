import type { Capture } from './parity.ts'
import { desktop, PLACES, title } from './parity-frame.ts'
import { CONNECTOR_SCREENS } from './parity-words.ts'

// Fontes of card #2445, which replaced the pictures of card #2183: the frame is the r3's with its
// narrow panel; the page is the founder's approved new screen, drawn with the harness's made-up data.

/** The tabs of a source's page, which say how many tables and copies the source has. */
const SOURCE_COUNTS = [/^Tabelas · \d+$/, /^Execuções · \d+$/]

/** The facts a source's page says beside its day. */
const FACTS = [
  'Ligado por',
  'Copia para',
  'Bronze',
  'De quanto em quanto',
  'Última vez',
  'Próxima',
  'Quem leu o que vem daqui, nesta semana',
]

export const SOURCES_CAPTURES: readonly Capture[] = [
  desktop('r3-fontes-falha-claro-1366x900', 'Dados, as fontes com uma que caiu', 'r3-narrow', {
    panel: PLACES.flatMap((place) => (place === 'Fontes' ? [place, '1 caiu'] : [place])),
    regions: { title: title(344, 33, 50, 15) },
    sheet: [
      'Fontes',
      'Os sistemas da empresa. Os que copiam vão para o Bronze; os outros são lidos na hora.',
      'Ligadas',
      'Conectores',
      'WhatsApp da loja',
      'Sankhya',
      '1 tabela',
      'a cada 24 h',
      '0 linhas',
      'Copiar de novo',
      'Ligar outro sistema',
    ],
    accepted: [CONNECTOR_SCREENS],
  }),
  // Card #2334 leaves "Rodar agora" out of the source's page ("Fica de fora").
  desktop('r2-fonte-a-normal-1366-claro', 'Dados, a fonte em dia', 'r3-narrow', {
    panel: PLACES,
    data: SOURCE_COUNTS,
    regions: { title: title(400, 113, 128, 15) },
    sheet: [
      'Fontes',
      'WhatsApp da loja',
      'Funcionando',
      'Testar',
      'O dia',
      'Tabelas · 1',
      'Execuções · 0',
      'Acesso',
      'Abrir',
      ...FACTS,
    ],
    accepted: [CONNECTOR_SCREENS],
  }),
  desktop('r2-fonte-a-falha-1366-claro', 'Dados, a fonte que caiu', 'r3-narrow', {
    panel: PLACES.flatMap((place) => {
      if (place === 'Fontes') return [place, '1 caiu']
      return place === 'Execuções' ? [place, '1 falhou'] : [place]
    }),
    data: SOURCE_COUNTS,
    regions: { title: title(400, 113, 128, 15) },
    sheet: [
      'Fontes',
      'WhatsApp da loja',
      'Testar',
      'Copiar de novo',
      'O dia',
      'Tabelas · 1',
      'Execuções · 0',
      'Acesso',
      'Caiu · ainda parado',
      '↑',
      'Abrir',
      ...FACTS,
    ],
    accepted: [CONNECTOR_SCREENS],
  }),
]
