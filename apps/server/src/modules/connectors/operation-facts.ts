import type { Connector } from '@conexus/connectors'
import { connectorOf, portugueseOf } from '@conexus/connectors'
import { operationsOf } from './catalog-subjects.ts'

/** Every operation the kit gives a connector: the read door's and the reads (`operationsOf`) and the writes. */
function kitOperationsOf(connector: Connector) {
  return [...operationsOf(connector), ...(connector.writes ?? [])]
}

/** The fields of a write that only whoever configures the tool fixes (decision 0062); none for a read or an unknown operation. */
export function fixedFieldsOf(connector: string, operation: string): readonly string[] {
  const write = connectorOf(connector)?.writes?.find((each) => each.id === operation)
  return write?.fixed ?? []
}

/** What a person reads for a connector's operation, the read door's and the writes included; the id when the kit has none. */
export function operationLabel(connector: string, operation: string): string {
  const kit = connectorOf(connector)
  const found =
    kit === undefined ? undefined : kitOperationsOf(kit).find((each) => each.id === operation)
  return found === undefined ? operation : portugueseOf(found.label)
}
