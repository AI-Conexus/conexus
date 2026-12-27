import type { CompanyId, ModelAccount, Owner, Provider, SignInKind } from '@conexus/contracts'
import { PlusIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/button.tsx'
import { Notice } from '../../../components/ui/notice.tsx'
import { Sheet, SheetContent, SheetTrigger } from '../../../components/ui/sheet.tsx'
import { originText, stateText } from '../utils/accounts.ts'
import { KeyForm } from './key-form.tsx'
import { SignInForm } from './sign-in-form.tsx'

type Way = 'key' | 'sign-in'

function Panel(props: {
  companyId: CompanyId
  owner: Owner
  providers: readonly Provider[]
  kinds: readonly SignInKind[]
  waiting: boolean
  onWaiting: (waiting: boolean) => void
  onLinked: (account: ModelAccount) => void
  onClose: () => void
}) {
  const { t } = useTranslation('model-accounts')
  const [way, setWay] = useState<Way>('key')
  const { waiting } = props
  return (
    <div className="flex w-full flex-col gap-lg">
      {props.kinds.length > 0 && (
        <div className="flex flex-wrap gap-md">
          <Button aria-pressed={way === 'key'} disabled={waiting} onClick={() => setWay('key')}>
            {t('kind.apiKey')}
          </Button>
          <Button
            aria-pressed={way === 'sign-in'}
            disabled={waiting}
            onClick={() => setWay('sign-in')}
          >
            {t('link.subscription')}
          </Button>
        </div>
      )}
      {way === 'key' ? (
        <KeyForm
          companyId={props.companyId}
          owner={props.owner}
          providers={props.providers}
          onLinked={props.onLinked}
        />
      ) : (
        <SignInForm
          companyId={props.companyId}
          owner={props.owner}
          kinds={props.kinds}
          onLinked={props.onLinked}
          onPolling={props.onWaiting}
        />
      )}
      <div>
        <Button disabled={waiting} onClick={props.onClose}>
          {t('cancel')}
        </Button>
      </div>
    </div>
  )
}

/**
 * The "Ligar conta" button and the side sheet it opens, for an API key or, where the Conexus opened
 * the kind, a subscription. The sheet returns focus to the button; a linked account is said in
 * words: on the page beside the button where no table lists the account (`saysLinked`), and
 * for a screen reader only where one does. The button is black where the queue is empty, and outlined once it holds accounts.
 */
export function LinkAccount(props: {
  companyId: CompanyId
  owner: Owner
  hasAccounts?: boolean
  /** Say the linked account in words: where no table lists it. */
  saysLinked?: boolean
  providers: readonly Provider[]
  kinds: readonly SignInKind[]
}) {
  const { t } = useTranslation('model-accounts')
  const { hasAccounts, saysLinked, ...panel } = props
  const [open, setOpen] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [linked, setLinked] = useState<ModelAccount | undefined>(undefined)

  const said = linked ? `${linked.label} · ${originText(linked)} · ${stateText(linked)}` : ''
  return (
    <div className="flex flex-col items-start gap-sm">
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next && waiting) return
          if (next) setLinked(undefined)
          setOpen(next)
        }}
      >
        <SheetTrigger render={<Button variant={hasAccounts ? 'default' : 'primary'} />}>
          <PlusIcon aria-hidden="true" />
          {t('linkAccount')}
        </SheetTrigger>
        <SheetContent
          side="right"
          title={t('linkAccount')}
          closeLabel={t('close')}
          closeDisabled={waiting}
        >
          <Panel
            {...panel}
            waiting={waiting}
            onWaiting={setWaiting}
            onLinked={(account) => {
              setLinked(account)
              setOpen(false)
            }}
            onClose={() => setOpen(false)}
          />
        </SheetContent>
      </Sheet>
      {saysLinked && linked && <Notice>{said}</Notice>}
      {!saysLinked && (
        <p role="status" className="sr-only">
          {said}
        </p>
      )}
    </div>
  )
}
