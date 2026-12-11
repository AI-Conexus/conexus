import type { CompanyId, LakeFolder, LakeLayer } from '@conexus/hub-api'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { FormEvent, ReactNode } from 'react'
import { useId, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { FolderPicker, folderChoices } from '../../../components/folder-picker.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Dialog, DialogBody, DialogContent, DialogFooter } from '../../../components/ui/dialog.tsx'
import { Field, FieldError, FieldLabel } from '../../../components/ui/field.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { HubFailure, unconfirmedText, writeFailureText } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { lakeFoldersQuery, sendLakeFolder } from '../api/lake-queries.ts'

type Props = {
  companyId: CompanyId
  layer: Exclude<LakeLayer, 'bronze'>
  inside: LakeFolder | null
}

function unsettled(error: unknown): boolean {
  return error instanceof HubFailure && error.outcomeUnknown
}

function refusalOf(error: unknown): string {
  return writeFailureText(
    error,
    unconfirmedText(
      i18n.t('copies:newFolder.unconfirmedWhat'),
      i18n.t('copies:newFolder.unconfirmedNext'),
    ),
  )
}

function NewFolderForm(props: Props & { onDone: () => void }) {
  const { companyId, layer } = props
  const { t } = useTranslation('copies')
  const id = useId()
  const folders = useQuery(lakeFoldersQuery(companyId, layer))
  const send = useMutation(sendLakeFolder)
  const [name, setName] = useState('')
  const [inside, setInside] = useState(props.inside)
  const [refusal, setRefusal] = useState<string | null>(null)
  const typed = name.trim()
  const choices = folderChoices(layerName(layer), folders.data ?? []).map((choice) =>
    choice.depth === 2 ? { ...choice, refusal: t('newFolder.secondLevel') } : choice,
  )
  const prefix = [inside, typed || t('newFolder.placeholderName')].filter(Boolean).join('__')

  async function create(event: FormEvent) {
    event.preventDefault()
    if (send.isPending) return
    if (typed === '') return setRefusal(t('newFolder.nameRequired'))
    setRefusal(null)
    const path = inside === null ? typed : `${inside}__${typed}`
    try {
      await send.mutateAsync({ params: { companyId, layer }, body: { path } })
      props.onDone()
    } catch (error) {
      // An answer that did not settle may have made the folder: the list says whether it is there.
      const made = unsettled(error) && (await folders.refetch()).data?.some((f) => f.path === path)
      if (made) return props.onDone()
      setRefusal(refusalOf(error))
    }
  }

  return (
    <form noValidate onSubmit={create} className="flex min-h-0 flex-1 flex-col gap-md">
      <DialogBody>
        <div className="flex flex-col gap-lg">
          <Field>
            <FieldLabel htmlFor={id}>{t('newFolder.name')}</FieldLabel>
            <Input
              id={id}
              value={name}
              autoComplete="off"
              aria-invalid={refusal !== null}
              aria-describedby={refusal === null ? undefined : `${id}-refusal`}
              onChange={(event) => {
                setName(event.target.value)
                setRefusal(null)
              }}
            />
            <FieldError id={`${id}-refusal`}>{refusal}</FieldError>
          </Field>
          <FolderPicker
            label={t('newFolder.inside')}
            choices={choices}
            value={inside}
            onValueChange={setInside}
          />
          <p className="text-text-2">
            <Trans
              t={t}
              i18nKey="newFolder.effect"
              values={{ name: `${layer}.${prefix}__…` }}
              components={{ fact: <code className="wrap-anywhere font-mono text-fact" /> }}
            />
          </p>
        </div>
      </DialogBody>
      <DialogFooter className="flex-row justify-end">
        <Button onClick={props.onDone}>{i18n.t('treatment:cancel')}</Button>
        <Button type="submit" variant="primary" disabled={send.isPending}>
          {t('newFolder.create')}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** "Nova pasta" and its dialog; `inside` is the folder chosen first (null: the layer's top). */
export function NewFolder(props: Props): ReactNode {
  const { t } = useTranslation('copies')
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>{t('newFolder.button')}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          size="fields"
          title={t('newFolder.button')}
          description={t('newFolder.lead', { layer: layerName(props.layer) })}
        >
          <NewFolderForm {...props} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  )
}
