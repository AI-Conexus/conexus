// A table's read as a copy sends it, against the source's defaults: one it does not send may leave
// rows out of the lake.
import { isDeepStrictEqual } from 'node:util'
import type { Connector, ProviderRequest } from '@conexus/connector-sdk'
import { z } from 'zod'
import type { Facts } from './facts.ts'
import { routeOf } from './facts.ts'
import type { Finding, Said } from './finding.ts'
import { at, red, unchecked } from './finding.ts'
import type { Known, Sent } from './parameters.ts'
import { parametersOf, same, sentBy } from './parameters.ts'
import type { Kit, Read } from './requests.ts'
import { pagingSent, tableRequest } from './requests.ts'

type Table = NonNullable<Connector['tables']>['declared'][number]

type Sending = { table: Table; request: ProviderRequest; parameters: Known[]; carried: Sent[] }

function hiddenDefaults(
  { table, request, parameters, carried }: Sending,
  facts: Facts,
): Said[] {
  const sent = sentBy(request)
  return parameters
    .filter((known) => known.default !== undefined && !(known.markedByTool && known.pages))
    .filter((known) => ![...sent, ...carried].some((one) => same(known, one)))
    .map(({ name, default: value }) => {
      const found = facts.answers.find((one) => one.table === table.name && one.parameter === name)
      // An answer holds for the default it was given for: a new one is a new question.
      return found && isDeepStrictEqual(found.default, value)
        ? { level: 'ANSWERED', what: `"${name}": ${found.answer}, ${found.why}` }
        : {
            level: 'ASK',
            what: `"${name}" is not sent and the source defaults it to ${JSON.stringify(value)}`,
          }
    })
}

type Checking = { connector: Connector; facts: Facts; kit: Kit }

async function compared(
  { table, operation }: { table: Table; operation: Read },
  { connector, facts, kit }: Checking,
): Promise<Said[]> {
  const request = await tableRequest(kit, connector, table)
  const found = routeOf(facts, request)
  if ('said' in found) return [unchecked(`its request is not compared: ${found.said.what}`)]
  const parameters = parametersOf(facts.routes[found.route] ?? [])
  const carried = pagingSent(kit, operation)
  return hiddenDefaults({ table, request, parameters, carried }, facts)
}

async function checkTable(table: Table, checking: Checking): Promise<Said[]> {
  const { source } = table
  if (source.kind !== 'OPERATION') return [unchecked('read by the query door, no facts')]
  const operation = checking.connector.operations.find(({ id }) => id === source.operation)
  if (operation === undefined) return [unchecked(`no read ${source.operation}`)]
  try {
    return await compared({ table, operation }, checking)
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return [
      error instanceof z.ZodError
        ? red(`the read refuses the table's input: ${z.prettifyError(error)}`)
        : red(`cannot build its request: ${error.message}`),
    ]
  }
}

export async function checkTables(
  connector: Connector,
  facts: Facts,
  kit: Kit,
): Promise<Finding[]> {
  const checking = { connector, facts, kit }
  const found = await Promise.all(
    (connector.tables?.declared ?? []).map(async (table) =>
      at(`table ${table.name}`, await checkTable(table, checking)),
    ),
  )
  const probes = connector.tables?.served
    ? at('tables', [unchecked('the reads that tell whether a source is served are not compared')])
    : []
  return [...found.flat(), ...probes]
}
