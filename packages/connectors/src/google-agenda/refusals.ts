import type { RecordedRefusal } from '@conexus/connector-sdk'
import { eventos } from './operations/eventos.ts'
import { recording } from './recordings.ts'

function refused(name: Parameters<typeof recording>[0], kind: RecordedRefusal['kind']) {
  const { status, body } = recording(name)
  return { operation: eventos.id, status, body, kind }
}

export const refusals = [
  refused('recusa-chave-errada', 'TOKEN_EXPIRED'),
  // A login without the calendar box ticked.
  refused('recusa-sem-escopo', 'AUTH_REFUSED'),
]
