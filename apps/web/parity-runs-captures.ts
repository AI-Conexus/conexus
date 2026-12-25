import type { Capture } from './parity.ts'
import { box, desktop, inSheet, PLACES, title } from './parity-frame.ts'
import { COPY_AGAIN } from './parity-words.ts'

// The three captures of Execuções of card #2183, measured on the PNG in `conexus-notes`: the frame
// is the r3's with its narrow panel, the page is the hour strip, the filters, the list and the detail.

const FILTERS = [
  'Execuções',
  'Todas',
  'Falharam',
  'Deram certo',
  'Cópias e tratamentos',
  'Cópias',
  'Tratamentos',
  'Hoje',
]
const COLUMNS = ['Estado', 'O quê', 'Início', 'Duração']
const FACTS = [
  'Estado',
  'Gatilho',
  'Duração',
  'Linhas escritas',
  'Memória no pico',
  'CPU no pico',
  'Registro',
]

function capture(
  name: string,
  state: string,
  page: {
    panel?: readonly string[]
    sheet: readonly string[]
    waiting?: Capture['waiting']
    accepted?: Capture['accepted']
  },
): Capture {
  return desktop(`r3-execucoes-${name}-claro-1366x900`, state, 'r3-narrow', {
    panel: page.panel ?? PLACES,
    regions: {
      title: title(332, 81, 93, 15),
      ...(name === 'vazio'
        ? {}
        : {
            // The detail runs to the sheet's bottom, and the prototype's strip shortens it by 48px.
            filters: inSheet('role=button[name=/^Todas/]', box(332, 212, 87, 32)),
            detail: {
              ...inSheet('role=complementary[name="Detalhe da execução"]', box(911, 257, 447, 683)),
              docked: true as const,
            },
          }),
    },
    sheet: page.sheet,
    accepted: page.accepted ?? [],
    waiting: {
      // The status filter is the app's segmented control, where the prototype draws loose chips.
      ...(name === 'vazio' ? {} : { filters: '#2183' as const }),
      ...page.waiting,
    },
  })
}

export const RUNS_CAPTURES: readonly Capture[] = [
  capture('falha', 'Dados, as execuções com uma que caiu', {
    // The two places that say what fell; Fontes' count comes with its screen.
    panel: PLACES.flatMap((place) => {
      if (place === 'Fontes') return [place, '1 caiu']
      return place === 'Execuções' ? [place, '1 falhou'] : [place]
    }),
    sheet: [...FILTERS, 'Precisa de você', 'O resto de hoje', ...COLUMNS, 'Religar', ...FACTS],
    accepted: [COPY_AGAIN],
  }),
  capture('normal', 'Dados, as execuções que deram certo', {
    // A treatment's facts are the card's criterion 19 (Dado lido, Tempo no motor), not a machine.
    waiting: { 'sheet:Memória no pico': '#2183', 'sheet:CPU no pico': '#2183' },
    sheet: [...FILTERS, ...COLUMNS, 'Abrir o tratamento', ...FACTS],
  }),
  capture('vazio', 'Dados, nenhuma execução hoje', {
    sheet: ['Execuções', 'Nada rodou ainda', 'Ir para Integrações'],
  }),
]
