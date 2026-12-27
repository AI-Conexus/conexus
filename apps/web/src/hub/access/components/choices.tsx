import type { CompanyId, ConnectionAccess, OperationId } from '@conexus/contracts'
import { setConnectionAccess } from '@conexus/contracts'
import type { TFunction } from 'i18next'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SeenNotice } from '../../../components/changed-notice.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { useNotice } from '../../../components/ui/notice.tsx'
import { ChoiceSelect } from '../../../components/ui/select.tsx'
import { Separator } from '../../../components/ui/separator.tsx'
import { shownOnScreen, useEdit } from '../../../platform/use-edit.ts'
import { sendConnectionAccess } from '../api/queries.ts'
import type { System, Target } from '../hooks/use-access-data.ts'
import { LeftDraft } from './left-draft.tsx'

function connectionChoices(t: TFunction<'access'>) {
  return [
    { value: 'NONE', label: t('level.none') },
    { value: 'READ', label: t('level.read') },
    { value: 'WRITE', label: t('level.write') },
    { value: 'TOOLS', label: t('level.tools') },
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

type SystemChoiceProps = Readonly<{
  companyId: CompanyId
  target: Target
  system: System
  start: ConnectionAccess
  /** `false` once the target or the system left: the choice is gone from the page. */
  there: boolean
}>

/** One system for one target: the choice is sent as one change from what was shown. */
export function SystemChoice(props: SystemChoiceProps) {
  const { t } = useTranslation('access')
  const notice = useNotice()
  const { companyId, target, system } = props
  const edit = useEdit(
    setConnectionAccess,
    sendConnectionAccess,
    { params: { companyId }, body: { to: target.to, connectionId: system.id } },
    { access: props.start },
    props.there,
  )
  const { access } = edit.value
  const { kind } = access
  // The tools the person had ticked when they chose another level, to tick them again if they return.
  const [untickedTools, setUntickedTools] = useState<readonly OperationId[]>([])
  const chosen = access.kind === 'TOOLS' ? access.operations : untickedTools
  const kit = new Set(system.subjects.flatMap((subject) => subject.tools.map((tool) => tool.id)))
  const gone = chosen.filter((operation) => !kit.has(operation))

  function chooseTools(operations: OperationId[]) {
    edit.set('access', { kind: 'TOOLS', operations })
  }

  function chooseKind(next: ConnectionAccess['kind']) {
    if (access.kind === 'TOOLS') setUntickedTools(access.operations)
    if (next === 'TOOLS') chooseTools([...chosen])
    else edit.set('access', { kind: next })
  }

  async function save() {
    if (await edit.save()) notice({ title: t('saved') })
  }

  if (!props.there) return <LeftDraft name={system.name} edit={edit} />

  return (
    <div>
      <section aria-label={system.name} className="flex flex-col gap-sm py-md">
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <span className="wrap-anywhere">{system.name}</span>
          <ChoiceSelect
            label={t('accessTo', { name: system.name })}
            value={kind}
            items={connectionChoices(t)}
            onValueChange={(value) => chooseKind(connectionKindOf(value))}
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
                    onChange={(on) => chooseTools(toggled(chosen, tool.id, on))}
                  />
                ))}
              </fieldset>
            ))}
            {gone.map((operation) => (
              <div key={operation} className="flex flex-wrap items-center gap-sm">
                <span className="text-text-2">{t('toolGone')}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('removeTool', { operation })}
                  onClick={() => chooseTools(toggled(chosen, operation, false))}
                >
                  {t('remove')}
                </Button>
              </div>
            ))}
          </div>
        )}
        <Button
          size="sm"
          className="self-start"
          aria-label={t('saveAccessTo', { name: system.name })}
          disabled={
            !edit.dirty || (kind === 'TOOLS' && chosen.length === 0) || edit.write.isPending
          }
          onClick={() => void save().catch(shownOnScreen)}
        >
          {edit.write.isPending ? t('saving') : t('save')}
        </Button>
        {edit.write.isError && <SeenNotice error={edit.write.error} onSee={edit.reopen} />}
      </section>
      <Separator />
    </div>
  )
}
