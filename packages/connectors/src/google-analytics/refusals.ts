import type { RecordedRefusal } from '@conexus/connector-sdk'
import { propriedades } from './operations/propriedades.ts'
import { recording } from './recordings.ts'

function refused(name: Parameters<typeof recording>[0], kind: RecordedRefusal['kind']) {
  const { status, body } = recording(name)
  return { operation: propriedades.id, status, body, kind }
}

export const refusals: readonly RecordedRefusal[] = [
  refused('recusa-chave-errada', 'TOKEN_EXPIRED'),
  refused('recusa-propriedade', 'REFUSED'),
  refused('recusa-cota', 'BUSY'),
  refused('recusa-api-desligada', 'UNREADABLE'),
]
