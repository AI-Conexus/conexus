import type { CompanyId, ModelAccount, Owner, ProviderId } from '@conexus/contracts'
import { orderModelAccounts } from '@conexus/contracts'
import { useState } from 'react'
import { RefusalRow } from '../../../components/changed-notice.tsx'
import { FieldError } from '../../../components/ui/field.tsx'
import { TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { shownOnScreen, useEdit } from '../../../platform/use-edit.ts'
import type { Kept } from '../../../platform/use-kept.ts'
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
  /** The queue, with the accounts that left it since the screen showed them. */
  accounts: readonly Kept<ModelAccount>[]
  people: readonly Person[]
  powers: Powers
  canOrder: boolean
  onRemoved: () => void
}

/** The provider, how many accounts its queue has, what a move said and a refusal of the order. */
function QueueHeader(props: {
  count: number
  providerName: string
  said: string
  refusal: string | undefined
}) {
  const phone = useIsMobile()
  return (
    <TableRow hidden={props.count === 0} className="bg-surface-3 hover:bg-surface-3">
      <TableCell
        colSpan={phone ? 3 : 4}
        className="whitespace-normal px-sm py-sm text-label text-text-2"
      >
        <h3 className="inline font-medium text-text">{props.providerName}</h3>
        {i18n.t('model-accounts:queue.summary', { count: props.count })}
        <p role="status" className="sr-only">
          {props.said}
        </p>
        <FieldError>{props.refusal}</FieldError>
      </TableCell>
    </TableRow>
  )
}

/** The queue's order as the person changes it, one place at a time, and the row last pressed. */
function useQueueOrder(props: Props, accounts: readonly ModelAccount[]) {
  const edit = useEdit(
    orderModelAccounts,
    sendOrder,
    { params: { companyId: props.companyId, owner: props.owner, provider: props.provider } },
    { ids: accounts.map((one) => one.id) },
  )
  const feedback = useMoveFeedback(accounts, props.providerName, edit.write.isPending)
  const [pressedAt, setPressedAt] = useState(0)

  function move(index: number, direction: Move) {
    const ids = accounts.map((one) => one.id)
    const other = direction === 'up' ? index - 1 : index + 1
    const [id, neighbour] = [ids[index], ids[other]]
    if (id === undefined || neighbour === undefined) return
    ids[index] = neighbour
    ids[other] = id
    feedback.expect(id, direction)
    setPressedAt(index)
    void edit.pick('ids', ids).then(
      (saved) => saved || feedback.forget(),
      (error: unknown) => {
        feedback.forget()
        shownOnScreen(error)
      },
    )
  }

  return { edit, feedback, pressedAt, move }
}

/**
 * One provider's queue of one owner, in the order the Hub holds. "Subir" and "Descer" send every id
 * of the queue in its new order, over the order on screen. A queue that changed meanwhile is read
 * again and said under the row that was pressed, and the arrows wait for "Ver como está agora".
 */
export function Queue(props: Props) {
  const { providerName } = props
  const accounts = props.accounts.flatMap((one) => (one.gone ? [] : [one.item]))
  const phone = useIsMobile()
  const { edit, feedback, pressedAt, move } = useQueueOrder(props, accounts)
  const held = edit.write.isPending || edit.changed
  const refusal = edit.changed && (
    <RefusalRow
      key="refusal"
      error={edit.write.error}
      onSee={edit.reopen}
      columns={phone ? 3 : 4}
    />
  )
  const ordering = props.canOrder && accounts.length > 1
  return (
    <TableBody ref={feedback.box}>
      <QueueHeader
        count={accounts.length}
        providerName={providerName}
        said={feedback.said}
        refusal={edit.write.isError && !edit.changed ? refusalText(edit.write.error) : undefined}
      />
      {/* With no account left to stand under, the refusal stands alone. */}
      {accounts.length === 0 && refusal}
      {/* One list, the refusal under the pressed place: its own key keeps it when rows reorder. */}
      {props.accounts.flatMap(({ item: account, gone }) => {
        const index = accounts.indexOf(account)
        return [
          <AccountRow
            key={account.id}
            gone={gone}
            companyId={props.companyId}
            account={account}
            place={index + 1}
            providerName={providerName}
            people={props.people}
            powers={props.powers}
            move={
              ordering && !gone
                ? {
                    up: index > 0,
                    down: index < accounts.length - 1,
                    busy: held,
                    onMove: (direction) => move(index, direction),
                  }
                : undefined
            }
            onRemoved={props.onRemoved}
          />,
          !gone && index === Math.min(pressedAt, accounts.length - 1) && refusal,
        ]
      })}
    </TableBody>
  )
}
