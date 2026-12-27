import type { TreatTest } from '@conexus/contracts'
import type { z } from 'zod'

/** The tests a version of Venda runs, with the longest words a test can show. */
export const TESTS = [
  { id: 'teste_1', level: 'BLOCK', kind: 'ACCEPTED_VALUES', column: 'tipmov', values: ['V', 'P'] },
  {
    id: 'teste_2',
    level: 'BLOCK',
    kind: 'MATCH',
    measure: { kind: 'SUM', column: 'vlrnota' },
    control: 'select sum(vlrnota)\nfrom bronze.sankhya__notas',
  },
  {
    id: 'teste_3',
    level: 'WARN',
    kind: 'RELATIONSHIP',
    column: 'codparc',
    to: { layer: 'silver', table: 'sankhya__notas', column: 'codparc' },
  },
] satisfies z.input<typeof TreatTest>[]

export const MOLD_TESTS = [
  {
    origin: 'MOLD',
    test: { id: 'chave_nao_vazia_nunota', level: 'BLOCK', kind: 'NOT_NULL', column: 'nunota' },
    last: { id: 'chave_nao_vazia_nunota', outcome: 'PASS' },
  },
  {
    origin: 'MOLD',
    test: { id: 'chave_unica', level: 'BLOCK', kind: 'UNIQUE', columns: ['nunota'] },
    last: { id: 'chave_unica', outcome: 'PASS' },
  },
] as const
