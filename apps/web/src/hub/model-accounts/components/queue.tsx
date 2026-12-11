import type { CompanyId, ModelAccount, Owner, ProviderId } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { FieldError } from '../../../components/ui/field.tsx'
import { TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { useIsMobile } from '../../../platform/use-mobile.ts'
import { sendOrder } from '../api/queries.ts'
import type { Move } from '../hooks/use-move-feedback.ts'
import { useMoveFeedback } from '../hooks/use-move-feedback.ts'
import type { Person } from '../utils/accounts.ts'
import { refusalText } from '../utils/accounts.ts'
import type { Powers } from './account-menu.tsx'
import { AccountRow } from './account-row.tsx'

type Props = {
  companyId: CompanyId
  owner: Owner
  provider: ProviderId
  providerName: string
  accounts: readonly ModelAccount[]
  people: readonly Person[]
  powers: Powers
  canOrder: boolean
  onRemoved: () => void
}

/**
 * One provider's queue of one owner, in the order the Hub holds. "Subir" and "Descer" send every id
 * of the queue in its new order; a queue that changed meanwhile answers 409 and the page reads again.
 */
export function Queue(props: Props) {
  const { accounts, providerName } = props
  const send = useMutation(sendOrder)
  const phone = useIsMobile()
  const feedback = useMoveFeedback(accounts, providerName, send.isPending)

  function move(index: number, direction: Move) {
    const ids = accounts.map((one) => one.id)
    const other = direction === 'up' ? index - 1 : index + 1
    const [id, neighbour] = [ids[index], ids[other]]
    if (id === undefined || neighbour === undefined) return
    ids[index] = neighbour
    ids[other] = id
    feedback.expect(id, direction)
    send.mutate(
      {
        params: { companyId: props.companyId, owner: props.owner, provider: props.provider },
        body: { ids },
      },
      { onError: feedback.forget },
    )
  }

  const ordering = props.canOrder && accounts.length > 1
  return (
    <TableBody ref={feedback.box}>
      <TableRow className="bg-surface-3 hover:bg-surface-3">
        <TableCell
          colSpan={phone ? 3 : 4}
          className="whitespace-normal px-sm py-sm text-label text-text-2"
        >
          <h3 className="inline font-medium text-text">{providerName}</h3>
          {i18n.t('model-accounts:queue.summary', { count: accounts.length })}
          <p role="status" className="sr-only">
            {feedback.said}
          </p>
          <FieldError>{send.isError ? refusalText(send.error) : undefined}</FieldError>
        </TableCell>
      </TableRow>
      {accounts.map((account, index) => (
        <AccountRow
          key={account.id}
          companyId={props.companyId}
          account={account}
          place={index + 1}
          providerName={providerName}
          people={props.people}
          powers={props.powers}
          move={
            ordering
              ? {
                  up: index > 0,
                  down: index < accounts.length - 1,
                  busy: send.isPending,
                  onMove: (direction) => move(index, direction),
                }
              : undefined
          }
          onRemoved={props.onRemoved}
        />
      ))}
    </TableBody>
  )
}
