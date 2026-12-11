// The database under the double: what each statement of `copy-engine.ts` answers on it (#1945).
import { z } from 'zod'
import { envelope, json } from './fake-data.ts'

const Engine = z.enum(['ORACLE', 'ORACLE_11G', 'SQL_SERVER'])
type Engine = z.infer<typeof Engine>

export type EngineSwitches = {
  /** The database under this Sankhya, which decides what each engine probe answers. */
  engine: Engine
  /** The version rows an Oracle one answers, in place of its engine's own. */
  oracleVersions: readonly string[] | null
  /** What `@@VERSION` answers on a SQL Server one, in place of its own. */
  sqlServerVersion: string | null
  /** The next queries are refused with status "0", this many times; each is counted down. */
  refusedReads: number
}

export const ORACLE_19: Readonly<EngineSwitches> = {
  engine: 'ORACLE',
  oracleVersions: null,
  sqlServerVersion: null,
  refusedReads: 0,
}

// Invented, not recorded: we reach no Sankhya on SQL Server or Oracle 11g (testing T29).
const ORACLE_VERSIONS = { ORACLE: '19.0.0.0.0', ORACLE_11G: '11.2.0.4.0' } as const
const SQL_SERVER_VERSION = 'Microsoft SQL Server 2019 (invented by the double)'
const ENGINE_REFUSAL = 'Consulta que este banco não roda (invented by the double)'

/** The statements that ask which database this is; undefined for any other, null when this database refuses it. */
function probed(sql: string, { engine, oracleVersions, sqlServerVersion }: EngineSwitches) {
  if (/ FROM DUAL OFFSET 0 ROWS FETCH NEXT 1 ROWS ONLY$/.test(sql))
    return engine === 'ORACLE' ? { name: 'N', values: [1] } : null
  if (sql === 'SELECT @@VERSION AS V')
    return engine === 'SQL_SERVER'
      ? { name: 'V', values: [sqlServerVersion ?? SQL_SERVER_VERSION] }
      : null
  if (/ FROM PRODUCT_COMPONENT_VERSION$/.test(sql))
    return engine === 'SQL_SERVER'
      ? null
      : { name: 'V', values: oracleVersions ?? [ORACLE_VERSIONS[engine]] }
  return undefined
}

const Query = z.object({ sql: z.string() })

/** What the database answers by itself, a counted refusal or an engine probe; null for any other statement, which the double's tables run. */
export function databaseAnswer(
  service: string,
  requestBody: unknown,
  switches: EngineSwitches,
  refusal: () => Response,
): Response | null {
  if (switches.refusedReads > 0) {
    switches.refusedReads -= 1
    return refusal()
  }
  const answered = probed(Query.parse(requestBody).sql, switches)
  if (answered === undefined) return null
  if (answered === null) return envelope(service, '0', undefined, ENGINE_REFUSAL)
  return envelope(service, '1', {
    fieldsMetadata: [{ name: answered.name }],
    rows: answered.values.map((value) => [value]),
    burstLimit: false,
  })
}

const Database = z.object({ banco: Engine, recusas: z.int().min(0).default(0) })

/** The database changed under the connection, and how many of the next queries it refuses. */
export async function databaseRoute(request: Request, switches: EngineSwitches): Promise<Response> {
  const { banco, recusas } = Database.parse(await request.json())
  switches.engine = banco
  switches.refusedReads = recusas
  return json({ banco, recusas })
}
