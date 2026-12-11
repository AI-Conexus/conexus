import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { Pager } from '../../../components/pager.tsx'
import { Notice } from '../../../components/ui/notice.tsx'
import { projectsQuery } from '../api/queries.ts'
import { PROJECTS_SENTENCE } from '../utils/project-state.ts'
import { NewProjectDialog } from './new-project-dialog.tsx'
import { ProjectCards } from './project-cards.tsx'

const route = getRouteApi('/_app/companies/$companyId/projects/')

/**
 * "Todos os projetos": the company's Projects, 50 a page, the page in the address (web W18), with
 * "Novo projeto" at the top, for who builds (`createProject`'s admission; step 24.3.3, U3; part 2
 * of access): an owner and an administrator list every Projeto, a developer the ones they are in.
 */
export function Projects() {
  const { t } = useTranslation('projects')
  const { companyId } = route.useParams()
  const { page, notice: arrived } = route.useSearch()
  const navigate = route.useNavigate()
  // The notice is for this visit: it leaves the address, so a reload or a copied link does not repeat it.
  const [notice] = useState(arrived)
  useEffect(() => {
    if (arrived) void navigate({ search: { page }, replace: true })
  }, [arrived, navigate, page])
  const { next } = useSuspenseQuery(projectsQuery(companyId, page)).data
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      <PageHeader
        title={t('allProjects')}
        description={<p className="text-text-2">{PROJECTS_SENTENCE}</p>}
        actions={<NewProjectDialog companyId={companyId} labelled />}
      />
      {notice && <Notice>{t('deleted')}</Notice>}
      <ProjectCards companyId={companyId} page={page} />
      <Pager next={next} param="page" page={page} list={t('title')} />
    </div>
  )
}
