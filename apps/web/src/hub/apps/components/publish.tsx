import type { CompanyId, Project, ProjectId } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { UploadIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../../components/ui/alert.tsx'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTrigger,
} from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { HubFailure, sentenceOf } from '../../../platform/hub.ts'
import { publishVersion } from '../api/queries.ts'

type PublishProps = {
  companyId: CompanyId
  projectId: ProjectId
  number: number
  /** `area` is the Projeto's bar, `row` a version of the list. */
  place: 'area' | 'row'
  onChanged: (message?: string) => void
}

/**
 * Publicar: after a confirmation, who opens the app sees this version; the Prévia stays. A refusal
 * the list explains closes the dialog and reads the Projeto again; it leaves through `onChanged`,
 * because the row may be gone when the list is read again. Who does not publish (`mayPublish`) is
 * offered nothing.
 */
export function Publish({
  project,
  ...rest
}: PublishProps & { project: Pick<Project, 'mayPublish'> }) {
  return project.mayPublish ? <PublishNow {...rest} /> : null
}

function PublishNow(props: PublishProps) {
  const { t } = useTranslation('apps')
  const { companyId, projectId, number, place } = props
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const publish = useMutation(publishVersion)

  async function confirm() {
    try {
      await publish.mutateAsync({ params: { companyId, projectId }, body: { number } })
      setOpen(false)
    } catch (error) {
      if (!(error instanceof HubFailure)) return
      if (error.code === 'NOT_FOUND') await router.invalidate()
      else if (error.code === 'APP_VERSION_NOT_FOUND') {
        setOpen(false)
        props.onChanged(sentenceOf(error))
      }
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          publish.reset()
          props.onChanged()
        }
        setOpen(next)
      }}
    >
      <AlertDialogTrigger
        render={
          place === 'area' ? (
            <Button variant="primary" phoneIcon aria-label={t('publish.action')} />
          ) : (
            <Button />
          )
        }
      >
        {place === 'area' ? (
          <>
            <UploadIcon className="md:hidden" aria-hidden="true" />
            <span className="max-md:hidden">{t('publish.action')}</span>
          </>
        ) : (
          t('versions.publishThis')
        )}
      </AlertDialogTrigger>
      <AlertDialogContent
        title={t('publish.confirmTitle', { number })}
        description={t('publish.confirmText')}
      >
        {publish.error !== null && <Alert tone="danger">{sentenceOf(publish.error)}</Alert>}
        <div className="flex flex-wrap gap-md">
          <Button variant="primary" disabled={publish.isPending} onClick={() => void confirm()}>
            {publish.isPending ? t('publish.publishing') : t('publish.version', { number })}
          </Button>
          <Button disabled={publish.isPending} onClick={() => setOpen(false)}>
            {t('publish.cancel')}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
