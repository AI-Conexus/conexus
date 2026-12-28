import type { RecordedRefusal } from '@conexus/connector-sdk'
import { sites } from './operations/sites.ts'
import { recording } from './recordings.ts'

function refused(name: Parameters<typeof recording>[0], kind: RecordedRefusal['kind']) {
  const { status, body } = recording(name)
  return { operation: sites.id, status, body, kind }
}

export const refusals: readonly RecordedRefusal[] = [
  refused('recusa-chave-errada', 'TOKEN_EXPIRED'),
  refused('recusa-site', 'REFUSED'),
  refused('recusa-cota', 'BUSY'),
  refused('recusa-api-desligada', 'UNREADABLE'),
]
