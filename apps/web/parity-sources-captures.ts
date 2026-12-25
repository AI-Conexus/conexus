import type { Capture } from './parity.ts'
import { desktop, PLACES, title } from './parity-frame.ts'
import { COPY_AGAIN } from './parity-words.ts'

// Fontes of card #2183, measured on the PNG in `conexus-notes`: the frame is the r3's with its
// narrow panel, the page is the title, the sentence, the way to Integrações and the table.

/** The tabs of a source's page, which say how many tables and copies the source has. */
const SOURCE_COUNTS = [/^Tabelas · \d+$/, /^Execuções · \d+$/]

export const SOURCES_CAPTURES: readonly Capture[] = [
  desktop('r3-fontes-falha-claro-1366x900', 'Dados, as fontes com uma que caiu', 'r3-narrow', {
    panel: PLACES.flatMap((place) => (place === 'Fontes' ? [place, '1 caiu'] : [place])),
    regions: { title: title(332, 81, 50, 15) },
    sheet: [
      'Fontes',
      'Ligar outro sistema',
      'Sistema',
      'Estado',
      'Tabelas',
      'De quanto em quanto',
      'Hoje',
      'WhatsApp da loja',
      'Religar',
    ],
    accepted: [COPY_AGAIN],
  }),
  // The r2 round sets its page at margins of its own, so these two compare the frame and the words.
  // "Rodar agora", at the top of the normal one, is left out of card #2334 ("Fica de fora").
  desktop('r2-fonte-a-normal-1366-claro', 'Dados, a fonte em dia', 'r3-narrow', {
    panel: PLACES,
    data: SOURCE_COUNTS,
    sheet: [
      'Fontes',
      'Abrir em Integrações',
      'O dia',
      'Abrir',
      'Ligado por',
      'Copia para',
      'De quanto em quanto',
      'Última vez',
      'Próxima',
      'Quem leu o que vem daqui, nesta semana',
    ],
  }),
  desktop('r2-fonte-a-falha-1366-claro', 'Dados, a fonte que caiu', 'r3-narrow', {
    panel: PLACES.flatMap((place) => {
      if (place === 'Fontes') return [place, '1 caiu']
      return place === 'Execuções' ? [place, '1 falhou'] : [place]
    }),
    data: SOURCE_COUNTS,
    sheet: [
      'Fontes',
      'Abrir em Integrações',
      'Religar',
      'O dia',
      'Caiu · ainda parado',
      '↑',
      'Abrir',
      'Ligado por',
      'Copia para',
      'De quanto em quanto',
      'Última vez',
      'Próxima',
      'Quem leu o que vem daqui, nesta semana',
    ],
    accepted: [COPY_AGAIN],
  }),
]
