import type { CompanyId, ProjectId } from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { SectionTitle } from '../../../components/list.tsx'
import { dayOf } from '../../../platform/dates.ts'
import { projectQuery } from '../api/queries.ts'
import { DeleteProjectDialog } from './delete-project-dialog.tsx'

/**
 * The Sobre of a Projeto: its date and address, and for those the Hub lets delete it, its deletion.
 * The name is at the head of the sidebar, so it is not repeated here.
 */
export function About({ companyId, projectId }: { companyId: CompanyId; projectId: ProjectId }) {
  const { t } = useTranslation('projects')
  const { project } = useSuspenseQuery(projectQuery(companyId, projectId)).data
  return (
    <div className="flex flex-col gap-xl">
      <SectionTitle>{t('about.title')}</SectionTitle>
      <p className="text-label text-text-2">
        {t('createdOn', { createdAt: dayOf(project.createdAt) })}
      </p>
      {project.address !== null && (
        <p className="text-label text-text-2">
          {t('appAddressPrefix')}
          <span className="font-mono text-fact">{project.address}</span>
        </p>
      )}
      {project.mayDelete ? (
        <div>
          <DeleteProjectDialog companyId={companyId} project={project} />
        </div>
      ) : (
        <p className="text-label text-text-2">{t('project.cantDelete')}</p>
      )}
    </div>
  )
}
