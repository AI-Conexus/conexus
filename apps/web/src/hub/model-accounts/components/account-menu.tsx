import type { CompanyId, ModelAccount } from '@conexus/contracts'
import { EllipsisIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/button.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu.tsx'
import type { Move } from '../hooks/use-move-feedback.ts'
import type { Person } from '../utils/accounts.ts'
import { AssignAccount, RemoveAccount } from './account-dialogs.tsx'

/** What a row may do: the Hub's `mayManage` for the company's accounts, always for the person's own. */
export type Powers = {
  /** Renames, pauses and removes. */
  act: boolean
  /** Gives the account to people; the company's accounts only. */
  assign: boolean
}

export type Movement = { up: boolean; down: boolean; busy: boolean; onMove: (move: Move) => void }

/**
 * "Mais ações" of an account: rename, pause or resume, give to people and remove, in one menu
 * instead of a row of equal buttons. Remove sits last, apart, in danger text (design V55). The
 * dialogs open from their items, controlled by the menu (Base UI, "Open a dialog"). The pause is
 * the row's, so its refusal stays under the row when the menu closes.
 */
export function AccountMenu(props: {
  companyId: CompanyId
  account: ModelAccount
  /** The account left: no trigger, only a dialog the person is filling. */
  gone: boolean
  providerName: string
  people: readonly Person[]
  powers: Powers
  /** On a phone the order moves into the menu. */
  move: Movement | undefined
  pause: { busy: boolean; onPause: () => void }
  onRename: () => void
  onRemoved: () => void
}) {
  const { t } = useTranslation('model-accounts')
  const { companyId, account, powers, move, pause } = props
  const [dialog, setDialog] = useState<'assign' | 'remove' | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const removed = useRef(false)
  /** The "…" gets focus back, unless the removal took its row and the page took the focus. */
  function finalFocus() {
    return removed.current ? false : trigger.current
  }
  if (!powers.act && !powers.assign && !move) return null
  return (
    <>
      {!props.gone && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                ref={trigger}
                variant="ghost"
                size="icon-sm"
                aria-label={t('menu.more', { label: account.label })}
              />
            }
          >
            <EllipsisIcon aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {move?.up && (
              <DropdownMenuItem disabled={move.busy} onClick={() => move.onMove('up')}>
                {t('menu.up')}
              </DropdownMenuItem>
            )}
            {move?.down && (
              <DropdownMenuItem disabled={move.busy} onClick={() => move.onMove('down')}>
                {t('menu.down')}
              </DropdownMenuItem>
            )}
            {powers.act && (
              <DropdownMenuItem onClick={props.onRename}>{t('menu.rename')}</DropdownMenuItem>
            )}
            {powers.act && account.state !== 'refused' && (
              <DropdownMenuItem disabled={pause.busy} onClick={pause.onPause}>
                {account.state === 'ready' ? t('menu.pause') : t('menu.resume')}
              </DropdownMenuItem>
            )}
            {powers.assign && (
              <DropdownMenuItem onClick={() => setDialog('assign')}>
                {t('menu.assign')}
              </DropdownMenuItem>
            )}
            {powers.act && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-danger-text" onClick={() => setDialog('remove')}>
                  {t('menu.remove')}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {powers.assign && (
        <AssignAccount
          companyId={companyId}
          account={account}
          gone={props.gone}
          people={props.people}
          finalFocus={finalFocus}
          open={dialog === 'assign'}
          onOpenChange={(open) => setDialog(open ? 'assign' : null)}
        />
      )}
      {powers.act && (
        <RemoveAccount
          companyId={companyId}
          account={account}
          providerName={props.providerName}
          finalFocus={finalFocus}
          onRemoved={() => {
            removed.current = true
            props.onRemoved()
          }}
          open={dialog === 'remove'}
          onOpenChange={(open) => setDialog(open ? 'remove' : null)}
        />
      )}
    </>
  )
}
