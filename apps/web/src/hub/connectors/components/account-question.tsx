import type { CompanyId, ConnectionId } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Notice } from '../../../components/ui/notice.tsx'
import { RadioGroup, RadioGroupItem } from '../../../components/ui/radio-group.tsx'
import { cn } from '../../../platform/cn.ts'
import { lakeTablesQuery } from '../api/lake-queries.ts'

type Of = Readonly<{ companyId: CompanyId; connectionId: ConnectionId; className?: string }>

function Warning({ className }: { className?: string | undefined }) {
  const { t } = useTranslation('connectors')
  return (
    <div className={cn('max-w-message', className)}>
      <Notice>{t('reconnect.otherAccount')}</Notice>
    </div>
  )
}

/** Said before a person connects again, when the connection has a copy: what another account does to it. */
export function OtherAccount({ companyId, connectionId, className }: Of) {
  const lake = useQuery(lakeTablesQuery(companyId, connectionId))
  const copied = lake.data?.tables.some((table) => table.copy.kind !== 'UNMARKED') === true
  return copied ? <Warning className={className} /> : null
}

export type SameAccount = 'yes' | 'no' | ''

function Choice({ value, label }: { value: SameAccount; label: string }) {
  const id = useId()
  return (
    <div className="flex min-h-row items-center gap-sm pointer-coarse:min-h-11">
      <RadioGroupItem id={id} value={value} aria-labelledby={`${id}-name`} />
      <label id={`${id}-name`} htmlFor={id}>
        {label}
      </label>
    </div>
  )
}

/**
 * Asked only when the Hub answers that it cannot tell the new key's account from the copied one:
 * two answers, none chosen. Another account shows what that does before the person confirms.
 */
export function AccountQuestion(props: {
  value: SameAccount
  onValueChange: (value: SameAccount) => void
}) {
  const { t } = useTranslation('connectors')
  const id = useId()
  return (
    <div className="mt-lg flex max-w-message flex-col gap-sm">
      <p role="alert">{t('reconnect.unknownAccount')}</p>
      <span id={id} className="font-medium">
        {t('reconnect.sameAccount')}
      </span>
      <RadioGroup
        aria-labelledby={id}
        value={props.value}
        onValueChange={(value) => props.onValueChange(value === 'yes' ? 'yes' : 'no')}
      >
        <Choice value="yes" label={t('reconnect.sameAccountYes')} />
        <Choice value="no" label={t('reconnect.sameAccountNo')} />
      </RadioGroup>
      {props.value === 'no' && <Warning />}
    </div>
  )
}
