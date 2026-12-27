import type { CompanyId } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { PlusIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/button.tsx'
import { Dialog, DialogContent, DialogTrigger } from '../../../components/ui/dialog.tsx'
import { companyQuery } from '../../identity/api/queries.ts'
import { projectsQuery } from '../api/queries.ts'
import { NameStep } from './name-step.tsx'

/**
 * "Novo projeto" in the header of Início's Projetos block (its words always shown with
 * `labelled`): a dialog asking what a Projeto needs, its name for now, which creates it and opens
 * its page. Who builds may create (`createProject`'s admission, part 2 of access); a refusal
 * shows on the name field.
 */
export function NewProjectDialog(props: { companyId: CompanyId; labelled?: boolean }) {
  const { t } = useTranslation('projects')
  const { companyId } = props
  const [open, setOpen] = useState(false)
  const created = useRef(false)
  const navigate = useNavigate()
  const company = useQuery(companyQuery(companyId)).data?.company
  const databaseReady = useQuery(projectsQuery(companyId, undefined)).data?.databaseReady === true
  /** The button gets focus back on Cancelar or Esc; after creating, the new Projeto's page owns it. */
  function finalFocus() {
    return !created.current
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) created.current = false
        setOpen(next)
      }}
    >
      <DialogTrigger render={<Button variant="ghost" size="sm" />}>
        <PlusIcon aria-hidden="true" />
        <span className={props.labelled ? undefined : 'max-[400px]:sr-only'}>{t('new.title')}</span>
      </DialogTrigger>
      <DialogContent title={t('new.title')} description={t('new.text')} finalFocus={finalFocus}>
        {company && (
          <NameStep
            company={company}
            databaseReady={databaseReady}
            locked={null}
            idle={t('new.create')}
            back={t('cancel')}
            onCreated={async (project) => {
              created.current = true
              await navigate({
                from: '/$company',
                to: '/$company/projects/$project',
                params: { project: project.addressName ?? project.id },
              })
              setOpen(false)
            }}
            onBack={() => setOpen(false)}
            onOpenProject={() => setOpen(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
