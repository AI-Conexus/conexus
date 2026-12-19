import type { RecordedRefusal } from '@conexus/connector-sdk'
import { mensagens } from './operations/mensagens.ts'
import { recording } from './recordings.ts'

function refused(name: Parameters<typeof recording>[0], kind: RecordedRefusal['kind']) {
  const { status, body } = recording(name)
  return { operation: mensagens.id, status, body, kind }
}

export const refusals = [
  refused('recusa-chave-errada', 'TOKEN_EXPIRED'),
  // A login without the mail box ticked.
  refused('recusa-sem-ler', 'AUTH_REFUSED'),
  // Google's rate refusal is a 403 with `rateLimitExceeded`; its body names no time to wait.
  refused('recusa-cota', 'BUSY'),
]
