import type { PublishRequest } from '@conexus/hub-api'
import { FAILURES } from '@conexus/hub-api'
import { unconfirmedText } from '../../platform/hub.ts'

export const OPENS_TITLE = 'Quem passa a ler pelo app, se você publicar'
export const SOMEONE = 'Uma pessoa de fora da empresa'

/** A group's line in the list of who passes to read: its name and how many of it. */
export function teamOpensText(team: { name: string; count: number }): string {
  return `Grupo ${team.name}: ${team.count} ${team.count === 1 ? 'pessoa' : 'pessoas'}`
}

export const ONLY_DECIDERS = 'Só o dono e os administradores decidem pedidos.'
export const ALREADY_DECIDED = FAILURES.PUBLISH_REQUEST_CLOSED.phrase
export const UNCONFIRMED_ASK = unconfirmedText('o pedido', 'Tente de novo.')

/** Who asked, from the reader's side: "Você pediu" to the one who can withdraw it. */
export function askedText(request: PublishRequest): string {
  return request.mayCancel
    ? `Você pediu para publicar a versão ${request.number}.`
    : `${request.requestedBy.name} pede para publicar a versão ${request.number}.`
}
