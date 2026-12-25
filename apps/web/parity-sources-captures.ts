import type { Capture } from './parity.ts'
import { desktop, PLACES, title } from './parity-frame.ts'
import { COPY_AGAIN } from './parity-words.ts'

// Fontes of card #2183, measured on the PNG in `conexus-notes`: the frame is the r3's with its
// narrow panel, the page is the title, the sentence, the way to Integrações and the table.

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
]
