import type { RecordedRefusal } from '@conexus/connector-sdk'
import { pessoas } from './operations/cadastros.ts'
import type { Case } from './recordings.ts'
import { recording } from './recordings.ts'

function refused(name: Case, { id: operation }: typeof pessoas, kind: RecordedRefusal['kind']) {
  const { status, body } = recording(name)
  return { operation, status, body, kind }
}

export const refusals = [
  refused('recusa-chave-errada', pessoas, 'TOKEN_EXPIRED'),
  refused('recusa-limite', pessoas, 'BUSY'),
]
