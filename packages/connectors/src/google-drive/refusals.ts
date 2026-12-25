import type { RecordedRefusal } from '@conexus/connector-sdk'
import { planilhas } from './operations/planilhas.ts'
import { recording } from './recordings.ts'

function refused(name: Parameters<typeof recording>[0], kind: RecordedRefusal['kind']) {
  const { status, body } = recording(name)
  return { operation: planilhas.id, status, body, kind }
}

export const refusals = [
  refused('recusa-chave-errada', 'TOKEN_EXPIRED'),
  // A login without the Drive box ticked.
  refused('recusa-sem-escopo', 'AUTH_REFUSED'),
  refused('recusa-sem-escopo-sheets', 'AUTH_REFUSED'),
  // The Drive API off in the installation's project: no file is gone.
  refused('recusa-api-desligada', 'UNREADABLE'),
]
