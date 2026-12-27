import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import type { PersonId } from '@conexus/contracts'
import { ConversationId, OperationId, Role } from '@conexus/contracts'
import type { Principal } from '../../modules/access/index.ts'
import { TurnKey } from '../../modules/connectors/index.ts'
import { writing } from '../../modules/connectors/test-write.ts'
import { personOf } from '../../platform/identity/index.ts'
import type { TurnBinding } from './public.ts'

export const EMPRESAS = OperationId.parse('empresas')

/** Ana, owner, in the write world's Projeto with the Sankhya double: the contract bound to a turn of a conversation, or to none. */
export async function turnWorld(t: TestContext) {
  const on = await writing(t)
  const thread = ConversationId.parse(randomUUID())
  const scope: Principal = on.scopeOf(on.ana.id)
  function bindingOf(personId: PersonId, role: string): TurnBinding {
    return { turn: TurnKey.parse(randomUUID()), speaker: personOf(personId, Role.parse(role)) }
  }
  const anaTurn = bindingOf(scope.personId, 'owner')
  function bound(turn: TurnBinding | undefined, principal = scope) {
    return on.hub.data(principal, { thread, ...(turn === undefined ? {} : { turn }) })
  }
  return { ...on, thread, scope, anaTurn, bindingOf, bound }
}
