import type { CompanyId } from '@conexus/hub-api'
import { NewSavedQuery, SAVED_QUERY_NAME_MAX } from '@conexus/hub-api'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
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
import { Dialog, DialogContent, DialogTrigger } from '../../../components/ui/dialog.tsx'
import { savedQueriesQuery, saveQueryMutation } from '../api/queries.ts'

const Named = NewSavedQuery.pick({ name: true })

function NameForm(props: { companyId: CompanyId; sql: string; onSaved: () => void }) {
  const { companyId, sql } = props
  const { t } = useTranslation('explorer')
  const client = useQueryClient()
  const save = useMutation(saveQueryMutation(companyId))
  const form = useSchemaForm(Named, { name: '' })
  return (
    <Form
      form={form}
      onSubmit={async ({ name }) => {
        try {
          await save.mutateAsync({ params: { companyId }, body: { name, sql, shared: false } })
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
      <FormAlert />
      <SubmitButton idle={t('saved.submit')} pending={t('saved.submitting')} />
    </Form>
  )
}

/** Salvar consulta: asks a name for the query on screen and keeps it in the person's own list. */
export function SaveQuery({ companyId, sql }: { companyId: CompanyId; sql: string }) {
  const { t } = useTranslation('explorer')
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>{t('saved.save')}</DialogTrigger>
      <DialogContent title={t('saved.save')} size="ask">
        <NameForm companyId={companyId} sql={sql} onSaved={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}
