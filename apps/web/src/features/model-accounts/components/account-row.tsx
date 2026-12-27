import type { CompanyId, ModelAccount } from '@conexus/contracts'
import { changeModelAccount } from '@conexus/contracts'
import { ArrowDownIcon, ArrowUpIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RefusalRow } from '../../../components/changed-notice.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { FieldError } from '../../../components/ui/field.tsx'
import { TableCell, TableRow } from '../../../components/ui/table.tsx'
import { shownOnScreen, useEdit } from '../../../platform/use-edit.ts'
import { useIsMobile } from '../../../platform/use-mobile.ts'
import { sendChange } from '../api/queries.ts'
import type { Person } from '../utils/accounts.ts'
import {
  audienceText,
  originText,
  placeText,
  refusalText,
  stateText,
  stateTone,
} from '../utils/accounts.ts'
import type { Movement, Powers } from './account-menu.tsx'
import { AccountMenu } from './account-menu.tsx'
import { RenameForm } from './rename-form.tsx'

/** The arrows stand at both ends, the one that cannot move disabled, so the pair never shifts. */
function MoveButtons({ account, move }: { account: ModelAccount; move: Movement }) {
  const { t } = useTranslation('model-accounts')
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        data-move={`${account.id}:up`}
        aria-label={t('row.up', { label: account.label })}
        disabled={move.busy || !move.up}
        onClick={() => move.onMove('up')}
      >
        <ArrowUpIcon aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        data-move={`${account.id}:down`}
        aria-label={t('row.down', { label: account.label })}
        disabled={move.busy || !move.down}
        onClick={() => move.onMove('down')}
      >
        <ArrowDownIcon aria-hidden="true" />
      </Button>
    </>
  )
}

/** The name with how it was linked and for whom; on a phone, the state under it. */
function AccountName(props: { account: ModelAccount; people: readonly Person[]; phone: boolean }) {
  const { account } = props
  const reserved = account.owner === 'company' && account.assignees.length > 0
  return (
    <span className="flex flex-wrap items-baseline gap-x-sm gap-y-xs">
      <span className="wrap-anywhere font-medium">{account.label}</span>
      <span className="wrap-anywhere font-mono text-fact text-text-2">
        {originText(account)}
        {reserved && ` · ${audienceText(account, props.people)}`}
      </span>
      {props.phone && (
        <span className="basis-full">
          <Badge tone={stateTone(account)}>{stateText(account)}</Badge>
        </span>
      )}
    </span>
  )
}

type Props = {
  companyId: CompanyId
  account: ModelAccount
  /** It left the queue after the screen showed it: only what the person holds on it stays. */
  gone: boolean
  /** Where it stands in its provider's queue, from 1. */
  place: number
  providerName: string
  people: readonly Person[]
  powers: Powers
  /** Where the account can move in its queue; absent when the person cannot order it. */
  move: Movement | undefined
  onRemoved: () => void
}

/**
 * An account of a queue as a table row: its place, its name with how it was linked, its state in
 * words and, if reserved, for whom, then the order and the menu with the rest. A refused account is
 * linked again, not resumed (design V29, V30, V35). The pause is sent from here, so a refusal is
 * said under the row whatever the menu does.
 */
export function AccountRow(props: Props) {
  const { account, move } = props
  const [renaming, setRenaming] = useState(false)
  const phone = useIsMobile()
  const actions = useRef<HTMLTableCellElement>(null)
  const pause = useEdit(
    changeModelAccount,
    sendChange,
    { params: { companyId: props.companyId, accountId: account.id } },
    { label: account.label, state: account.state },
  )
  const failed = pause.write.isError && !pause.changed ? refusalText(pause.write.error) : undefined

  function closeRename() {
    setRenaming(false)
    if (props.gone) props.onRemoved()
    else actions.current?.querySelector<HTMLElement>('button[aria-haspopup]')?.focus()
  }

  return (
    <>
      {/* Hidden once gone, not unmounted: the menu holds the dialog a person is filling. */}
      <TableRow hidden={props.gone}>
        <TableCell className="w-10 px-sm font-mono text-fact text-text-2">
          {!props.gone && placeText(props.place)}
        </TableCell>
        <TableCell className="whitespace-normal px-sm">
          {!props.gone && <AccountName account={account} people={props.people} phone={phone} />}
        </TableCell>
        {!phone && (
          <TableCell className="px-sm">
            {!props.gone && <Badge tone={stateTone(account)}>{stateText(account)}</Badge>}
          </TableCell>
        )}
        <TableCell ref={actions} className="w-px px-sm text-right">
          <span className="flex items-center justify-end">
            {move && !phone && <MoveButtons account={account} move={move} />}
            <AccountMenu
              gone={props.gone}
              companyId={props.companyId}
              account={account}
              providerName={props.providerName}
              people={props.people}
              powers={props.powers}
              move={phone ? move : undefined}
              pause={{
                busy: pause.write.isPending,
                onPause: () =>
                  void pause
                    .pick('state', account.state === 'ready' ? 'paused' : 'ready')
                    .catch(shownOnScreen),
              }}
              onRename={() => setRenaming(true)}
              onRemoved={props.onRemoved}
            />
          </span>
        </TableCell>
      </TableRow>
      {(renaming || failed) && (
        <TableRow className="has-[>td:empty]:hidden">
          <TableCell colSpan={phone ? 3 : 4} className="whitespace-normal px-sm py-sm">
            {renaming && (
              <RenameForm
                companyId={props.companyId}
                account={account}
                gone={props.gone}
                onClose={closeRename}
              />
            )}
            <FieldError>{failed}</FieldError>
          </TableCell>
        </TableRow>
      )}
      {pause.changed && (
        <RefusalRow error={pause.write.error} onSee={pause.reopen} columns={phone ? 3 : 4} />
      )}
    </>
  )
}
