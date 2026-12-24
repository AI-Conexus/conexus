import { CompanyId, ConnectionId, setLakeCopy } from '@conexus/hub-api'
import { hubMutation } from './hub.ts'

// Never called: `tsc` fails if an edit can be sent with a body no `useEdit` made (card #2350).
export function unmarked(): void {
  const params = { companyId: CompanyId.parse(''), connectionId: ConnectionId.parse('') }
  // @ts-expect-error: the body of an edit carries the mark of what a person changed.
  void hubMutation(setLakeCopy).mutationFn({ params, body: { from: {}, set: {} } })
}
