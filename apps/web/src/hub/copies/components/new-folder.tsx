import type { CompanyId, LakeFolder, LakeLayer } from '@conexus/contracts'
import { LAKE_FOLDER_MAX } from '@conexus/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { FolderPlusIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useId, useRef, useState } from 'react'
import { useWatch } from 'react-hook-form'
import { Trans, useTranslation } from 'react-i18next'
import { z } from 'zod'
import { FolderPicker, folderChoices } from '../../../components/folder-picker.tsx'
import {
  Form,
  FormAlert,
  SubmitButton,
  setWriteError,
  TextField,
  useSchemaForm,
} from '../../../components/form.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Dialog, DialogBody, DialogContent, DialogFooter } from '../../../components/ui/dialog.tsx'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '../../../components/ui/sidebar.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { HubFailure, sentenceOf, sentenceOfCode, unconfirmedText } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { isOneLevel, nameIn, sqlNameOf } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { lakeFoldersQuery, sendLakeFolder } from '../api/lake-queries.ts'
import { useMay } from '../utils/member.ts'

/** The folder's own name, one level; the Hub judges the whole path, and says why one is no folder. */
const Named = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: () => i18n.t('copies:newFolder.nameRequired') })
    .refine(isOneLevel, { error: () => i18n.t('copies:newFolder.oneLevel') }),
})

const ON_THE_NAME = {
  LAKE_FOLDER_NAME_INVALID: 'name',
  LAKE_FOLDER_TOO_DEEP: 'name',
  LAKE_FOLDER_NAME_TAKEN: 'name',
} as const

type Props = {
  companyId: CompanyId
  layer: Exclude<LakeLayer, 'bronze'>
  inside: LakeFolder | null
}

function NewFolderForm(props: Props & { onDone: () => void }) {
  const { companyId, layer } = props
  const { t } = useTranslation(['copies', 'treatment'])
  const folders = useQuery(lakeFoldersQuery(companyId, layer))
  const send = useMutation(sendLakeFolder)
  const form = useSchemaForm(Named, { name: '' })
  const typed = useWatch({ control: form.control, name: 'name' }).trim()
  const [inside, setInside] = useState(props.inside)
  const choices = folderChoices(layerName(layer), folders.data ?? []).map((choice) =>
    choice.depth === 2 ? { ...choice, refusal: t('newFolder.secondLevel') } : choice,
  )
  // A name refused on the screen or by the Hub is no table's name: the line keeps the placeholder.
  const refused = !isOneLevel(typed) || form.formState.errors.name !== undefined
  const shown = typed === '' || refused ? t('newFolder.placeholderName') : typed
  const prefix = nameIn(inside, shown)

  async function create({ name }: z.infer<typeof Named>) {
    const path = nameIn(inside, name)
    // Past the request's cap the Hub refuses to read it at all: the field says the Hub's rule instead.
    if (path.length > LAKE_FOLDER_MAX) {
      form.setError('name', { type: 'server', message: sentenceOfCode('LAKE_FOLDER_NAME_INVALID') })
      return
    }
    try {
      await send.mutateAsync({ params: { companyId, layer }, body: { path } })
      props.onDone()
    } catch (error) {
      // An answer that did not settle may have made the folder: the list says whether it is there.
      const unsettled = error instanceof HubFailure && error.outcomeUnknown
      const made = unsettled && (await folders.refetch()).data?.some((one) => one.path === path)
      if (made) return props.onDone()
      const unconfirmed = unconfirmedText(
        t('newFolder.unconfirmedWhat'),
        t('newFolder.unconfirmedNext'),
      )
      setWriteError(form, error, unconfirmed, ON_THE_NAME)
    }
  }

  return (
    <Form form={form} onSubmit={create} fill>
      <DialogBody>
        <div className="flex flex-col gap-lg">
          <TextField name="name" label={t('newFolder.name')} type="text" autoComplete="off" />
          {folders.data !== undefined ? (
            <FolderPicker
              label={t('newFolder.inside')}
              choices={choices}
              value={inside}
              onValueChange={(folder) => {
                setInside(folder)
                form.clearErrors()
              }}
            />
          ) : folders.isError ? (
            <ReadFailure text={sentenceOf(folders.error)} onRetry={() => void folders.refetch()} />
          ) : (
            <Skeleton className="h-24 w-full" />
          )}
          <p className="text-text-2">
            <Trans
              t={t}
              i18nKey="newFolder.effect"
              values={{ name: sqlNameOf(layer, nameIn(prefix, '…')) }}
              components={{ fact: <code className="wrap-anywhere font-mono text-fact" /> }}
            />
          </p>
        </div>
      </DialogBody>
      <DialogFooter>
        <FormAlert />
        <div className="flex justify-end gap-md">
          <Button onClick={props.onDone}>{t('treatment:cancel')}</Button>
          <SubmitButton
            idle={t('newFolder.create')}
            pending={t('newFolder.creating')}
            disabled={folders.data === undefined}
          />
        </div>
      </DialogFooter>
    </Form>
  )
}

/** The tree's foot line: off, it says who may create a folder. */
function FootLine(props: { allowed: boolean; onOpen: () => void }) {
  const { t } = useTranslation('copies')
  const why = useId()
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          // A line of the tree (design V58).
          className="h-row-dense"
          disabled={!props.allowed}
          aria-describedby={props.allowed ? undefined : why}
          onClick={props.onOpen}
        >
          <FolderPlusIcon aria-hidden="true" />
          <span>{t('newFolder.button')}</span>
        </SidebarMenuButton>
        {!props.allowed && (
          <p id={why} className="px-sm text-fact text-text-2">
            {t('newFolder.whoMay')}
          </p>
        )}
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

/**
 * "Nova pasta" and its dialog; `inside` is the folder chosen first (null: the layer's top). Off for
 * who does not manage the data's access. `line` draws it as the tree's foot line instead of a button.
 */
export function NewFolder(props: Props & { line?: boolean }): ReactNode {
  const { t } = useTranslation('copies')
  const may = useMay()
  const [open, setOpen] = useState(false)
  const popup = useRef<HTMLDivElement>(null)
  return (
    <>
      {props.line === true ? (
        <FootLine allowed={may.manageDataGrants} onOpen={() => setOpen(true)} />
      ) : (
        <Button disabled={!may.manageDataGrants} onClick={() => setOpen(true)}>
          {t('newFolder.button')}
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          ref={popup}
          size="fields"
          title={t('newFolder.button')}
          // A finger gets no keyboard over the dialog it just opened; a keyboard starts typing the name.
          initialFocus={(openedBy) =>
            openedBy === 'touch'
              ? popup.current
              : popup.current?.querySelector<HTMLElement>('input')
          }
          description={t('newFolder.lead', { layer: layerName(props.layer) })}
        >
          <NewFolderForm {...props} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  )
}
