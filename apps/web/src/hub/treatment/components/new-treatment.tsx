import type {
  CompanyId,
  LakeTableName,
  TreatmentModel,
  TreatmentModelId,
  VersionView,
} from '@conexus/contracts'
import {
  LAKE_TABLE_NAME_MAX,
  ProposeTreatment,
  ProposeTreatmentVersion,
  same,
  TREATMENT_DESCRIPTION_MAX,
  TREATMENT_SQL_MAX,
} from '@conexus/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { PlusIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SeenNotice } from '../../../components/changed-notice.tsx'
import {
  CodeField,
  Form,
  FormAlert,
  SubmitButton,
  TextField,
  useSchemaForm,
} from '../../../components/form.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Dialog, DialogContent, DialogTrigger } from '../../../components/ui/dialog.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { HubFailure } from '../../../platform/hub.ts'
import { GONE } from '../../../platform/use-edit.ts'
import { sendProposal, sendVersion, treatmentModelQuery } from '../api/queries.ts'
import { refusalOf } from '../utils/proposal-refusal.ts'
import { DraftTests, draftOf } from '../utils/tests-draft.ts'
import { TestFields } from './tests-fields.tsx'

const NewProposal = ProposeTreatment.extend({ tests: DraftTests })
const Change = ProposeTreatmentVersion.extend({ tests: DraftTests })

function Texts(props: { companyId: CompanyId; named: boolean }) {
  const { t } = useTranslation('treatment')
  return (
    <>
      {props.named && (
        <TextField
          name="name"
          type="text"
          autoComplete="off"
          label={t('form.name')}
          maxLength={LAKE_TABLE_NAME_MAX}
          invalid={t('form.nameInvalid')}
        />
      )}
      <TextField
        name="description"
        type="text"
        autoComplete="off"
        label={t('form.description')}
        maxLength={TREATMENT_DESCRIPTION_MAX}
      />
      <CodeField
        name="sql"
        label={t('form.sql')}
        invalid={t('form.sqlRequired')}
        maxLength={TREATMENT_SQL_MAX}
      />
      <TestFields companyId={props.companyId} />
    </>
  )
}

function NewForm(props: {
  companyId: CompanyId
  sql: string
  onSaved: (name: LakeTableName) => void
}) {
  const { t } = useTranslation('treatment')
  const send = useMutation(sendProposal)
  const form = useSchemaForm(NewProposal, {
    name: '',
    description: '',
    sql: props.sql,
    tests: [],
  })
  return (
    <Form
      form={form}
      onSubmit={async (values) => {
        try {
          const saved = await send.mutateAsync({
            params: { companyId: props.companyId },
            body: values,
          })
          props.onSaved(saved.name)
        } catch (error) {
          const { field, text } = refusalOf(error, form.getValues('tests'))
          form.setError(field ?? 'root.server', {
            type: 'server',
            message: text,
          })
        }
      }}
    >
      <Texts companyId={props.companyId} named />
      <FormAlert />
      <SubmitButton idle={t('save')} pending={t('saving')} />
    </Form>
  )
}

type ChangeOf = Readonly<{
  companyId: CompanyId
  model: TreatmentModel
  /** The newest version on screen: what a proposal is made over. */
  newest: VersionView
}>

/** What stands of a treatment: its newest version, with the description that came with it. */
function standingOf({ model, newest }: ChangeOf) {
  const { number: basedOn, sql, tests } = newest
  return { basedOn, sql, tests, description: model.description }
}

/** The SQL and tests the form is filled with: those in use, or those waiting when none is in use. */
function filledWith({ model, newest }: ChangeOf) {
  const { sql, tests } = model.active ?? newest
  return { sql, tests }
}

function ChangeForm(props: ChangeOf & { openedAs: LakeTableName; onClose: () => void }) {
  const { t } = useTranslation('treatment')
  const send = useMutation(sendVersion)
  const [seen, setSeen] = useState(() => standingOf(props))
  const [filled, setFilled] = useState(() => filledWith(props))
  const form = useSchemaForm(Change, {
    basedOn: seen.basedOn,
    description: seen.description,
    sql: filled.sql,
    tests: filled.tests.map(draftOf),
  })
  const [stale, setStale] = useState<HubFailure | null>(null)
  // Read on every render: react-hook-form tracks only what a render reads.
  const { isDirty } = form.formState
  // The table moved: with something typed that is a change of someone else; with nothing, the form
  // just follows, and what is typed after that is typed over the new name.
  const [seenName, setSeenName] = useState(props.openedAs)
  const moved = props.model.name !== seenName
  if (moved && !isDirty) setSeenName(props.model.name)
  const gone = moved && isDirty

  /** "Ver como está agora": takes what someone else changed and keeps the rest of what was typed. */
  function see() {
    const now = standingOf(props)
    const typed = form.getValues()
    // With a proposal waiting, the form's SQL and tests are not the newest version's: someone else
    // changed one only when what stands is neither the newest one seen nor what filled the form.
    const sqlChanged = !same(seen.sql, now.sql) && !same(filled.sql, now.sql)
    const testsChanged = !same(seen.tests, now.tests) && !same(filled.tests, now.tests)
    form.reset({
      basedOn: now.basedOn,
      sql: sqlChanged ? now.sql : typed.sql,
      description: same(seen.description, now.description) ? typed.description : now.description,
      tests: testsChanged ? now.tests.map(draftOf) : typed.tests,
    })
    setSeen(now)
    setFilled({
      sql: sqlChanged ? now.sql : filled.sql,
      tests: testsChanged ? now.tests : filled.tests,
    })
    setStale(null)
  }

  return (
    <Form
      form={form}
      onSubmit={async (values) => {
        setStale(null)
        try {
          await send.mutateAsync({
            params: { companyId: props.companyId, modelId: props.model.id },
            body: values,
          })
          props.onClose()
        } catch (error) {
          if (error instanceof HubFailure && error.code === 'WRITE_STALE') return setStale(error)
          const { field, text } = refusalOf(error, form.getValues('tests'))
          // A new version has no name to blame.
          form.setError(field === null || field === 'name' ? 'root.server' : field, {
            type: 'server',
            message: text,
          })
        }
      }}
    >
      <Texts companyId={props.companyId} named={false} />
      <FormAlert />
      {gone ? (
        <SeenNotice error={GONE} onSee={props.onClose} />
      ) : (
        <>
          {stale !== null && <SeenNotice error={stale} onSee={see} />}
          <SubmitButton idle={t('save')} pending={t('saving')} />
        </>
      )}
    </Form>
  )
}

/** A form in a dialog, opened on the person's ask; the field takes the focus, but not on touch. */
function Asked(props: {
  label: string
  open: boolean
  onOpenChange: (open: boolean) => void
  trigger?: ReactNode
  children: ReactNode
}) {
  const popup = useRef<HTMLDivElement>(null)
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.trigger}
      <DialogContent
        ref={popup}
        title={props.label}
        size="ask"
        initialFocus={(openedBy) =>
          openedBy === 'touch'
            ? popup.current
            : popup.current?.querySelector<HTMLElement>('input, textarea')
        }
      >
        {props.children}
      </DialogContent>
    </Dialog>
  )
}

/**
 * Novo tratamento: the form, empty or starting from `sql`, behind a button that says `label`; once
 * saved the person lands on the new treatment, which waits for the yes.
 */
export function NewTreatment(props: { companyId: CompanyId; sql?: string; label?: string }) {
  const { t } = useTranslation('treatment')
  const { companyId, sql = '', label = t('newTreatment') } = props
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  return (
    <Asked
      label={label}
      open={open}
      onOpenChange={setOpen}
      trigger={
        <DialogTrigger render={<Button />}>
          <PlusIcon aria-hidden="true" />
          {label}
        </DialogTrigger>
      }
    >
      <NewForm
        companyId={companyId}
        sql={sql}
        onSaved={(table) =>
          void navigate({
            from: '/$company',
            to: '/$company/data/treatments/$name',
            params: { name: table },
          })
        }
      />
    </Asked>
  )
}

/** The treatment a change is being proposed to, as the person saw it when they asked. */
export type Proposing = Readonly<{ id: TreatmentModelId; name: LakeTableName }>

function ChangeOfSeen(props: { companyId: CompanyId; seen: Proposing; onClose: () => void }) {
  const read = useQuery(treatmentModelQuery(props.companyId, props.seen.id))
  const [newest] = read.data?.versions ?? []
  if (read.data === undefined || newest === undefined) {
    return <Skeleton className="h-24 w-full" />
  }
  return (
    <ChangeForm
      companyId={props.companyId}
      model={read.data}
      newest={newest}
      openedAs={props.seen.name}
      onClose={props.onClose}
    />
  )
}

/**
 * Propor mudança: the form with the bound version's SQL, tests and the description, saved as a new
 * proposal that leaves the bound version in place. The page holds it above what it shows of the
 * treatment, so a table moved meanwhile takes nothing typed away (card #2426).
 */
export function ProposeChange(props: {
  companyId: CompanyId
  seen: Proposing | null
  onClose: () => void
}) {
  const { t } = useTranslation('treatment')
  return (
    <Asked
      label={t('proposeChange')}
      open={props.seen !== null}
      onOpenChange={(open) => !open && props.onClose()}
    >
      {props.seen !== null && (
        <ChangeOfSeen companyId={props.companyId} seen={props.seen} onClose={props.onClose} />
      )}
    </Asked>
  )
}
