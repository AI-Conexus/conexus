import type { Row } from './copy-tables-fiscal.ts'
import { FULL, window } from './copy-tables-fiscal.ts'

/** The accounting tables (P5's window of `REFERENCIA`). */
export const ACCOUNTING_TABLES: readonly Row[] = [
  {
    name: 'lancamentos_contabeis',
    label: { 'pt-BR': 'Lançamentos contábeis', en: 'Accounting entries' },
    description: {
      'pt-BR': 'Cada lançamento contábil, pelo mês contábil (REFERENCIA) em que entrou.',
      en: 'Each accounting entry, by the accounting month (REFERENCIA) it was posted in.',
    },
    group: 'contabil',
    table: 'TCBLAN',
    key: ['CODEMP', 'REFERENCIA', 'NUMLOTE', 'NUMLANC', 'TIPLANC', 'SEQUENCIA'],
    mode: window('REFERENCIA', 3),
  },
  {
    name: 'saldos_contabeis',
    label: { 'pt-BR': 'Saldos contábeis', en: 'Accounting balances' },
    description: {
      'pt-BR': 'O saldo de cada conta contábil por centro de resultado, projeto e mês contábil.',
      en: 'The balance of each ledger account by profit center, project and accounting month.',
    },
    group: 'contabil',
    table: 'TCBSAL',
    key: ['CODEMP', 'CODCTACTB', 'CODCENCUS', 'CODPROJ', 'REFERENCIA'],
    mode: FULL,
  },
  {
    name: 'saldos_contabeis_empresa',
    label: { 'pt-BR': 'Saldos contábeis por empresa', en: 'Accounting balances by company' },
    description: {
      'pt-BR':
        'O saldo de cada conta contábil por empresa de destino, centro de resultado, projeto e mês contábil.',
      en: 'The balance of each ledger account by destination company, profit center, project and accounting month.',
    },
    group: 'contabil',
    table: 'TCBSALEMP',
    key: ['CODEMP', 'CODCTACTB', 'CODCENCUS', 'CODPROJ', 'REFERENCIA', 'CODEMPDEST'],
    mode: FULL,
  },
  {
    name: 'contabilizacao',
    label: { 'pt-BR': 'Integração contábil', en: 'Accounting integration' },
    description: {
      'pt-BR': 'De que nota ou título veio cada lançamento contábil.',
      en: 'Which invoice or bill each accounting entry came from.',
    },
    group: 'contabil',
    table: 'TCBINT',
    key: [
      'CODEMP',
      'REFERENCIA',
      'NUMLOTE',
      'NUMLANC',
      'TIPLANC',
      'SEQUENCIA',
      'ORIGEM',
      'NUNICO',
      'SEQNOTA',
    ],
    mode: FULL,
  },
  {
    name: 'plano_contas',
    label: { 'pt-BR': 'Plano de contas', en: 'Chart of accounts' },
    description: {
      'pt-BR': 'As contas contábeis e a hierarquia delas.',
      en: 'The ledger accounts and their hierarchy.',
    },
    group: 'contabil',
    table: 'TCBPLA',
    key: ['CODCTACTB'],
    mode: FULL,
  },
]
