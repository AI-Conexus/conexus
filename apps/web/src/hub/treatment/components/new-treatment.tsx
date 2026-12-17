import type { CompanyId, LakeTableName, TreatmentModelId, TreatTest } from '@conexus/hub-api'
import {
  LAKE_TABLE_NAME_MAX,
  ProposeTreatment,
  ProposeTreatmentVersion,
  TREATMENT_DESCRIPTION_MAX,
  TREATMENT_SQL_MAX,
} from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { PlusIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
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
import { sendProposal, sendVersion } from '../api/queries.ts'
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

function ChangeForm(props: {
  companyId: CompanyId
  modelId: TreatmentModelId
  sql: string
  description: string
  tests: readonly TreatTest[]
  onSaved: () => void
}) {
  const { t } = useTranslation('treatment')
  const send = useMutation(sendVersion)
  const form = useSchemaForm(Change, {
    sql: props.sql,
    description: props.description,
    tests: props.tests.map(draftOf),
  })
  return (
    <Form
      form={form}
      onSubmit={async (values) => {
        try {
          await send.mutateAsync({
            params: { companyId: props.companyId, modelId: props.modelId },
            body: values,
          })
          props.onSaved()
        } catch (error) {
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
      <SubmitButton idle={t('save')} pending={t('saving')} />
    </Form>
  )
}

function Opened(props: {
  label: string
  icon?: ReactNode
  children: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const popup = useRef<HTMLDivElement>(null)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        {props.icon}
        {props.label}
      </DialogTrigger>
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
        {props.children(() => setOpen(false))}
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
  return (
    <Opened label={label} icon={<PlusIcon aria-hidden="true" />}>
      {() => (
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
      )}
    </Opened>
  )
}

/** Propor mudança: the form with the bound version's SQL, tests and the description, saved as a new proposal that leaves the bound version in place. */
export function ProposeChange(props: {
  companyId: CompanyId
  modelId: TreatmentModelId
  sql: string
  description: string
  tests: readonly TreatTest[]
}) {
  const { t } = useTranslation('treatment')
  return (
    <Opened label={t('proposeChange')}>
      {(close) => <ChangeForm {...props} onSaved={close} />}
    </Opened>
  )
}
