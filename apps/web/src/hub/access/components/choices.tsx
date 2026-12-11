import type { CompanyId, ConnectionAccess, OperationId } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { useNotice } from '../../../components/ui/notice.tsx'
import { ChoiceSelect } from '../../../components/ui/select.tsx'
import { Separator } from '../../../components/ui/separator.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { sendConnectionAccess } from '../api/queries.ts'
import type { System, Target } from '../hooks/use-access-data.ts'

function connectionChoices() {
  return [
    { value: 'NONE', label: i18n.t('access:level.none') },
    { value: 'READ', label: i18n.t('access:level.read') },
    { value: 'WRITE', label: i18n.t('access:level.write') },
    { value: 'TOOLS', label: i18n.t('access:level.tools') },
  ]
}

export function toggled<T>(list: readonly T[], item: T, on: boolean): T[] {
  return on ? [...list, item] : list.filter((each) => each !== item)
}

function connectionKindOf(value: string | null): ConnectionAccess['kind'] {
  return value === 'READ' || value === 'WRITE' || value === 'TOOLS' ? value : 'NONE'
}

export function Box(props: {
  label: string
  checked: boolean
  onChange: (on: boolean) => void
  partial?: boolean
  disabled?: boolean
  note?: string | undefined
  plate?: ReactNode
}) {
  return (
    <div className="flex min-h-row min-w-0 items-center gap-sm">
      <Checkbox
        aria-label={props.label}
        checked={props.checked}
        indeterminate={props.partial === true}
        disabled={props.disabled === true}
        onCheckedChange={props.onChange}
      />
      {props.plate}
      <span className={props.disabled === true ? 'wrap-anywhere text-text-2' : 'wrap-anywhere'}>
        {props.label}
      </span>
      {props.note !== undefined && (
        <span className="ml-auto shrink-0 text-eyebrow text-text-2">{props.note}</span>
      )}
    </div>
  )
}

/** One system for one target: what it sends replaces what stood, as one change. */
export function SystemChoice(props: {
  companyId: CompanyId
  target: Target
  system: System
  start: ConnectionAccess
}) {
  const { companyId, target, system, start } = props
  const [kind, setKind] = useState(start.kind)
  const [chosen, setChosen] = useState<readonly OperationId[]>(
    start.kind === 'TOOLS' ? start.operations : [],
  )
  const notice = useNotice()
  // On the write itself: the choice starts again once the Hub's list comes back.
  const send = useMutation({
    ...sendConnectionAccess,
    onSuccess: () => notice({ title: i18n.t('access:saved') }),
  })
  const kit = new Set(system.subjects.flatMap((subject) => subject.tools.map((tool) => tool.id)))
  const gone = chosen.filter((operation) => !kit.has(operation))
  const access: ConnectionAccess = kind === 'TOOLS' ? { kind, operations: [...chosen] } : { kind }
  const unchanged = JSON.stringify(access) === JSON.stringify(start)
  return (
    <div>
      <section aria-label={system.name} className="flex flex-col gap-sm py-md">
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <span className="wrap-anywhere">{system.name}</span>
          <ChoiceSelect
            label={i18n.t('access:accessTo', { name: system.name })}
            value={kind}
            items={connectionChoices()}
            onValueChange={(value) => setKind(connectionKindOf(value))}
            className="w-full md:w-64"
          />
        </div>
        {kind === 'TOOLS' && (
          <div className="flex flex-col gap-xs">
            {system.subjects.map((subject) => (
              <fieldset key={subject.id} className="flex flex-col gap-xs pt-sm">
                <legend className="text-eyebrow text-text-2">{subject.label}</legend>
                {subject.tools.map((tool) => (
                  <Box
                    key={tool.id}
                    label={tool.label}
                    checked={chosen.includes(tool.id)}
                    onChange={(on) => setChosen(toggled(chosen, tool.id, on))}
                  />
                ))}
              </fieldset>
            ))}
            {gone.map((operation) => (
              <div key={operation} className="flex flex-wrap items-center gap-sm">
                <span className="text-text-2">{i18n.t('access:toolGone')}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={i18n.t('access:removeTool', { operation })}
                  onClick={() => setChosen(toggled(chosen, operation, false))}
                >
                  {i18n.t('access:remove')}
                </Button>
              </div>
            ))}
          </div>
        )}
        <Button
          size="sm"
          className="self-start"
          aria-label={i18n.t('access:saveAccessTo', { name: system.name })}
          disabled={unchanged || (kind === 'TOOLS' && chosen.length === 0) || send.isPending}
          onClick={() =>
            send.mutate({
              params: { companyId },
              body: { to: target.to, connectionId: system.id, access },
            })
          }
        >
          {send.isPending ? i18n.t('access:saving') : i18n.t('access:save')}
        </Button>
        {send.isError && <Alert tone="danger">{sentenceOf(send.error)}</Alert>}
      </section>
      <Separator />
    </div>
  )
}
