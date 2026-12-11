// Which database is under this Sankhya: the copy reads only Oracle 12c or later (`copy-reads.ts`).
import type { ProbeVerdict, SourceProbe } from '@conexus/connector-sdk'
import { defineOperation } from '@conexus/connector-sdk'
import { z } from 'zod'
import { gatewayAnswer } from './answers.ts'
import { pageQueryRequest, QueriedCells } from './door.ts'

type Cells = z.infer<typeof QueriedCells>

const Output = z.object({ linhas: z.array(z.array(z.unknown())), completo: z.boolean() })

function probe(
  question: Readonly<{ id: string; sql: string; label: { 'pt-BR': string; en: string } }>,
  proves: (cells: Cells) => ProbeVerdict | null,
): SourceProbe<Cells> {
  return {
    operation: defineOperation({
      id: question.id,
      class: 'read' as const,
      subject: 'porta',
      idempotent: true,
      summary: {
        'pt-BR': 'Pergunta ao Sankhya em que banco ele roda, antes de a cópia ler.',
        en: 'Asks Sankhya which database it runs on, before the copy reads.',
      },
      label: question.label,
      input: z.object({}),
      output: Output,
      probe: () => ({}),
      request: () => pageQueryRequest(question.sql),
      answer: (answer) => gatewayAnswer(answer, QueriedCells),
    }),
    proves,
  }
}

/** The first Oracle with `OFFSET … FETCH`, which every page of the copy asks with. */
const FIRST_SERVED_ORACLE = 12

function isOlderOracle(version: unknown): boolean {
  const major = typeof version === 'string' ? /^(\d+)\./.exec(version)?.[1] : undefined
  return major !== undefined && Number(major) < FIRST_SERVED_ORACLE
}

/**
 * Asked in order. The first asks for what the copy needs, so a served Sankhya costs one call. The
 * others only name why one is not served, each from an answer that proves it: a refusal proves nothing.
 */
export const engineProbes: readonly SourceProbe<Cells>[] = [
  probe(
    {
      id: 'perguntarPaginacao',
      sql: 'SELECT 1 AS N FROM DUAL OFFSET 0 ROWS FETCH NEXT 1 ROWS ONLY',
      label: { 'pt-BR': 'Paginação do banco', en: 'Database paging' },
    },
    ({ linhas }) => (linhas.length === 1 ? { kind: 'SERVED' } : null),
  ),
  probe(
    {
      id: 'perguntarSqlServer',
      sql: 'SELECT @@VERSION AS V',
      label: { 'pt-BR': 'Versão do SQL Server', en: 'SQL Server version' },
    },
    ({ linhas }) => {
      const version = linhas[0]?.[0]
      return typeof version === 'string' && version.startsWith('Microsoft SQL Server')
        ? { kind: 'NOT_SERVED', reason: 'SQL_SERVER' }
        : null
    },
  ),
  // `V$INSTANCE` would need a grant the integration user may not have.
  probe(
    {
      id: 'perguntarVersaoOracle',
      sql: 'SELECT VERSION AS V FROM PRODUCT_COMPONENT_VERSION',
      label: { 'pt-BR': 'Versão do Oracle', en: 'Oracle version' },
    },
    ({ linhas }) =>
      linhas.length > 0 && linhas.every(([version]) => isOlderOracle(version))
        ? { kind: 'NOT_SERVED', reason: 'ORACLE_BEFORE_12C' }
        : null,
  ),
]
