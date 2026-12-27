import type { Accepted } from './parity.ts'

// The differences from the approved captures the founder accepted, each with his words and their link.

const WORDS = {
  study: 'https://github.com/AI-Conexus/conexus/issues/2182#issuecomment-7783659632',
  approval: 'https://github.com/AI-Conexus/conexus/issues/2265#issuecomment-7785377432',
  shell: 'https://github.com/AI-Conexus/conexus/issues/2045',
  collapse: 'https://github.com/AI-Conexus/conexus/issues/2045#issuecomment-7619020801',
  layers: 'https://github.com/AI-Conexus/conexus/issues/2182',
  consultas: 'https://github.com/AI-Conexus/conexus/issues/2260#issuecomment-7817473890',
  frame: 'https://github.com/AI-Conexus/conexus/issues/2265',
  finishing: 'https://github.com/AI-Conexus/conexus/issues/2313#issuecomment-8039461712',
  newVisual: 'https://github.com/AI-Conexus/conexus/issues/2444#issuecomment-8077719532',
  runs: 'https://github.com/AI-Conexus/conexus/issues/2183#issuecomment-8045673299',
  peaks: 'https://github.com/AI-Conexus/conexus/issues/2183',
  today: 'https://github.com/AI-Conexus/conexus/issues/2195#issuecomment-8045673855',
  folder: 'https://github.com/AI-Conexus/conexus/issues/2210#issuecomment-8045674317',
  connectors: 'https://github.com/AI-Conexus/conexus/issues/2445#issuecomment-8092498043',
} as const

const LIGHT: Accepted = {
  what: 'Moldura clara, e não grafite (r3)',
  words: '1: B. Clara, como na rodada de 10/12',
  link: WORDS.study,
  keys: [],
}
const MARK: Accepted = {
  what: 'A marca do Conexus no alto do trilho, e não a empresa (r3)',
  words: 'removeu a logo de COnexus da shell e não deve',
  link: WORDS.shell,
  keys: [],
}
const COLLAPSE: Accepted = {
  what: 'Recolher escondido até a pessoa chegar perto, e não sempre à vista (r3 no título, p1 no trilho)',
  words: '1 b',
  link: WORDS.collapse,
  keys: [],
}
const LAYER_NAMES: Accepted = {
  what: 'Bronze, Prata, Ouro, e não Bruto, Tratado, Negócio (r3)',
  words: 'O nome das camadas é Bronze, Prata, Ouro e "lake"',
  link: WORDS.layers,
  keys: [],
  shows: ['Bronze', 'Prata', 'Ouro'],
}
const NO_PINNED: Accepted = {
  what: 'Sem Fixadas na árvore (r3)',
  words: '6. A',
  link: WORDS.study,
  keys: [],
}
const P1_TREE: Accepted = {
  what: 'A árvore é a da p1 ("Buscar nos dados", "Nova pasta" no pé), e não a da r3',
  words: '1: A. Aprovo',
  link: WORDS.approval,
  keys: [],
  shows: ['Buscar nos dados', 'Nova pasta'],
}
/** The head's boxes are measured; only the fill of "Nova conversa" is left to this line, which no box can see. */
export const PLANNED_LOOK: Accepted = {
  what: '"Nova conversa" apagada, sem o botão cheio e elevado da r3',
  words: '2: A. No lugar, apagado e sem clique',
  link: WORDS.study,
  keys: [],
}
export const WIDE_PANEL: Accepted = {
  what: 'O painel tem 280 px, e não os 240 da Visão geral e de Tratamentos na r3',
  words: '3: A. 280 px sempre',
  link: WORDS.study,
  keys: ['panel', 'sheet'],
}
export const CLOSE_LINE: Accepted = {
  what: 'A gaveta tem a linha "Fechar navegação"',
  words: '3: A. Fica, como diferença aceita',
  link: WORDS.approval,
  keys: [],
}
export const NO_WEEK: Accepted = {
  what: 'Sem "Lida <n> vezes nesta semana" nem "Nesta semana"',
  words: '6: A. Fora por agora, como diferença aceita',
  link: WORDS.approval,
  keys: [],
}

const P1_WORDS = '"Vale a rodada de 10/12 para esses três itens (Dados, Acessos e 33 px)?" - "Sim"'
export const P1_ROOT: Accepted = {
  what: 'O caminho começa em "Dados", e não em "Catálogo" (r3)',
  words: P1_WORDS,
  link: WORDS.frame,
  keys: ['sheet:Catálogo'],
}
export const P1_ACCESS: Accepted = {
  what: 'O botão diz "Acessos", e não "Permissões" (r3)',
  words: P1_WORDS,
  link: WORDS.frame,
  keys: ['sheet:Permissões'],
}
export const P1_TITLE_INSET: Accepted = {
  what: 'O título da tabela entra 33px, e não 20 (r3)',
  words: P1_WORDS,
  link: WORDS.frame,
  keys: ['title'],
}

const TABLE_LABEL: Accepted = {
  what: 'A lista de tabelas mostra o rótulo com o nome SQL embaixo, e não só o nome SQL (#2046, E6 A)',
  words: 'certo é 4. oKAY 5a 6a',
  link: WORDS.finishing,
  keys: [],
}

export const R3 = [MARK, COLLAPSE, LAYER_NAMES, NO_PINNED, P1_TREE, LIGHT]
export const P1 = [COLLAPSE, TABLE_LABEL]

/** The error's marked line and its "Trocar por from" are left for their own card. */
export const NO_ERROR_MARK: Accepted = {
  what: 'Sem a linha marcada no SQL e sem "Trocar por from" na recusa: a caixa é mais baixa',
  words: '6. A',
  link: WORDS.study,
  keys: ['alert'],
}

/** The founder's answers of 2026-12-17 on Consultas (#2194): "As Consultas ficam com F A, G A, H A, I B e o caminho A?" - "Sim". */
export const FOOT_NO_TABLE: Accepted = {
  what: 'O pé da grade não diz de que tabela vêm as linhas',
  words:
    'F — Nome da tabela no rodapé: A. Evitar atribuir uma única tabela a uma consulta SQL que pode utilizar múltiplas tabelas.',
  link: WORDS.consultas,
  keys: ['foot'],
}
export const RUN_200: Accepted = {
  what: 'O botão diz "Rodar", e não "Rodar · 100 linhas": o limite é de 200 linhas',
  words: 'G — Limite de linhas: A. Manter 200 linhas, coerente com o contrato do backend.',
  link: WORDS.consultas,
  keys: ['sheet:Rodar · 100 linhas'],
}
export const PANEL_TABS: Accepted = {
  what: 'As abas do painel seguem o padrão visual do Hub, e não as da captura',
  words: 'H — Abas: A. Preservar o padrão visual já estabelecido no Hub.',
  link: WORDS.consultas,
  keys: ['tabs'],
}

/** The founder's answers of 2026-12-23 on the table pages of card #2265: "1. a 2 A". */
export const TABLE_TABS_STAY: Accepted = {
  what: 'A página da tabela fica com as seis abas, sem os cartões de números nem "Quem lê" da captura',
  words: '1. a 2 A',
  link: WORDS.frame,
  keys: [
    'sheet:Frescor',
    'sheet:Vem de',
    'sheet:Quem usa',
    'sheet:Quem lê',
    'sheet:Quem',
    'sheet:Lê?',
    'sheet:De onde vem',
  ],
}
/** The captures' red warning, that the next run will fail, and "Mover mesmo assim" do not apply. */
export const MOVE_REWRITES: Accepted = {
  what: 'O Hub troca o nome no SQL dos tratamentos: sem "vai falhar até alguém corrigir o SQL" e sem "Mover mesmo assim", o botão é "Mover"',
  words: '1. a 2 A',
  link: WORDS.frame,
  keys: ['dialog'],
}

/** For the same reason the Hub refuses only SQL it cannot rewrite, and names that one treatment. */
export const MOVE_REFUSES_LESS: Accepted = {
  what: 'O Hub troca o nome no SQL dos tratamentos: a recusa é só do SQL que ele não reescreve e nomeia esse um, sem "ativo · quem"',
  words: '1. a 2 A',
  link: WORDS.frame,
  keys: ['dialog'],
}

export const MOVE_STAYS: Accepted = {
  what: 'O diálogo de mover fica como o do Hub, com o botão "Mover", e não o da captura "Reescreve"',
  words: '1. a 2 A',
  link: WORDS.frame,
  keys: ['dialog'],
}

/** The founder's "5. A" of 2026-12-24 on the three differences left when Dados closed. */
export const SEGMENTED_FILTER: Accepted = {
  what: 'O filtro de Execuções é um controle segmentado, e não chips soltos',
  words: '5. A',
  link: WORDS.runs,
  keys: ['filters'],
}
export const TODAY_AS_BUILT: Accepted = {
  what: '"O que mudou hoje" fica como está: a captura marca só a lista, mais abaixo',
  words: '5. A',
  link: WORDS.today,
  keys: ['changes'],
}
export const FOLDER_WITHOUT_CREATED: Accepted = {
  what: 'A lista da pasta não tem a coluna "Criada"',
  words: '5. A',
  link: WORDS.folder,
  keys: ['sheet:Criada'],
}
/** A treatment's facts are what it read and its time in the engine; the machine's peaks are a copy's. */
export const TREATMENT_WITHOUT_PEAKS: Accepted = {
  what: 'O detalhe de um tratamento não tem memória nem CPU no pico',
  words: 'D2.2: C',
  link: WORDS.peaks,
  keys: ['sheet:Memória no pico', 'sheet:CPU no pico'],
}

/**
 * The shared pieces of card #2444 are drawn by its study's prototype, which these older captures are
 * not: its new pictures come with the card's screens, and until then each capture names what moved.
 */
export function oneScale(keys: readonly string[]): Accepted {
  return {
    what: 'A escala única: linha de tabela de 40 px e linha de grade de 28, e não as alturas da captura (#2444)',
    words: 'A. Sim, uma escala só no Hub.',
    link: WORDS.newVisual,
    keys,
  }
}

export function noUnderline(keys: readonly string[]): Accepted {
  return {
    what: 'O link solto virou botão discreto, sem sublinhado, e não o link da captura (#2444)',
    words: 'A. Sim, com o mesmo teste e fotos novas.',
    link: WORDS.newVisual,
    keys,
  }
}

/** The founder's answer of 2026-12-25 to question 4 of the study of the connection's state. */
export const COPY_AGAIN: Accepted = {
  what: 'O botão da queda é "Copiar de novo", e não "Religar": "Conectar de novo" fica só para login recusado',
  words:
    'Sobre decisões pode seguir as recomendações seguindo /pstack:poteto-mode seus principios implementar corretamente de acordo com simplicidade, arquitetura, padrões da engenharia de software sempre buscando stack, bibliotecas e frameroks e analisando código de repositóios referencia para i9dentifcicar como atuaram sob o mesmo problema, lendo documentação e implementando como um todo e não especifico',
  link: 'https://github.com/AI-Conexus/conexus/issues/2425#issuecomment-8074593424',
  keys: ['sheet:Religar'],
}

/** Card #2445: the captures of Fontes and of a source are the new screens, with made-up data. */
export const CONNECTOR_SCREENS: Accepted = {
  what: 'Fontes em cartões e a página da fonte com as quatro abas, no lugar do protótipo do #2183',
  words: '6.okay',
  link: WORDS.connectors,
  keys: [],
}
