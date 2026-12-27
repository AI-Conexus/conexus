import type { CompanyId } from '@conexus/contracts'
import { NewSavedQuery, SAVED_QUERY_NAME_MAX } from '@conexus/contracts'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { SaveIcon } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Form,
  FormAlert,
  SubmitButton,
  setServerError,
  TextField,
  useSchemaForm,
} from '../../../components/form.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { Dialog, DialogContent, DialogTrigger } from '../../../components/ui/dialog.tsx'
import { Label } from '../../../components/ui/label.tsx'
import { savedQueriesQuery, saveQueryMutation } from '../api/queries.ts'

const Named = NewSavedQuery.pick({ name: true })

/** "Da empresa" and, once it is marked, what it hands over (decision 1, D of card #2182). */
function Share(props: { shared: boolean; onChange: (shared: boolean) => void }) {
  const { t } = useTranslation('queries')
  const id = useId()
  return (
    <div className="flex flex-col gap-xs">
      <Label htmlFor={id}>
        <Checkbox id={id} checked={props.shared} onCheckedChange={props.onChange} />
        {t('saved.share')}
      </Label>
      {props.shared && <p className="text-label text-text-2">{t('saved.shareWarning')}</p>}
    </div>
  )
}

function NameForm(props: { companyId: CompanyId; sql: string; onSaved: () => void }) {
  const { companyId, sql } = props
  const { t } = useTranslation('queries')
  const client = useQueryClient()
  const save = useMutation(saveQueryMutation(companyId))
  const form = useSchemaForm(Named, { name: '' })
  const [shared, setShared] = useState(false)
  return (
    <Form
      form={form}
      onSubmit={async ({ name }) => {
        try {
          await save.mutateAsync({ params: { companyId }, body: { name, sql, shared } })
        } catch (error) {
          setServerError(form, error)
          return
        }
        await client.invalidateQueries({ queryKey: savedQueriesQuery(companyId).queryKey })
        props.onSaved()
      }}
    >
      <TextField
        name="name"
        label={t('saved.name')}
        type="text"
        autoComplete="off"
        maxLength={SAVED_QUERY_NAME_MAX}
        invalid={t('saved.nameless')}
      />
      <Share shared={shared} onChange={setShared} />
      <FormAlert />
      <SubmitButton idle={t('saved.submit')} pending={t('saved.submitting')} />
    </Form>
  )
}

/** Salvar: asks a name for the query on screen, and whether the company's lake readers see it too. */
export function SaveQuery({ companyId, sql }: { companyId: CompanyId; sql: string }) {
  const { t } = useTranslation('queries')
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button disabled={sql.trim() === ''} />}>
        <SaveIcon aria-hidden="true" />
        {t('saved.save')}
      </DialogTrigger>
      <DialogContent title={t('saved.dialog')} size="ask">
        <NameForm companyId={companyId} sql={sql} onSaved={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}
