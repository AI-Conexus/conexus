import type { RecordedRefusal } from '@conexus/connector-sdk'
import { canais } from './operations/canais.ts'
import { recording } from './recordings.ts'

function refused(name: Parameters<typeof recording>[0], kind: RecordedRefusal['kind']) {
  const { status, body } = recording(name)
  return { operation: canais.id, status, body, kind }
}

export const refusals: readonly RecordedRefusal[] = [
  refused('recusa-chave-errada', 'TOKEN_EXPIRED'),
  refused('recusa-canal', 'REFUSED'),
  refused('recusa-cota', 'BUSY'),
  refused('recusa-api-desligada', 'UNREADABLE'),
]
