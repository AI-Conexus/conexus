import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'
import { PhoneTopContent } from '../../../../../components/layouts/hub-layout.tsx'
import { PageHeader } from '../../../../../components/page-header.tsx'
import { Preview } from '../../../../../hub/apps/components/preview/preview.tsx'
import { projectQuery } from '../../../../../hub/projects/api/queries.ts'
import { ProjectArea } from '../../../../../hub/projects/components/area.tsx'
import { projectParams } from '../../../../../hub/projects/utils/params.ts'
import { View } from '../../../../../hub/projects/utils/search.ts'
import { readOrNotFound } from '../../../../../platform/hub.ts'

// The Prévia's view is in the address (web W18); a value that is not one of ours is the default.
// The address before step 20 kept Sobre, Versões and Quem usa o app under `?lens=project`
// and `?section=`: this schema still reads them, only for `beforeLoad` to take that address to the
// page that has them now.
const Search = z.object({
  lens: z.literal('project').optional().catch(undefined),
  section: z.enum(['about', 'versions', 'access']).optional().catch(undefined),
  view: View.optional().catch(undefined),
})

export const Route = createFileRoute('/_app/companies/$companyId/projects/$projectId')({
  params: projectParams,
  validateSearch: Search,
  beforeLoad: ({ params, search }) => {
    if (search.lens !== 'project') return
    if (search.section === 'access') {
      throw redirect({
        to: '/companies/$companyId/projects/$projectId/access',
        params,
        replace: true,
      })
    }
    throw redirect({
      to: '/companies/$companyId/projects/$projectId/about',
      params,
      search: search.section === 'versions' ? { part: 'versions' } : {},
      replace: true,
    })
  },
  loader: ({ context, params }) =>
    readOrNotFound(context.queryClient.query(projectQuery(params.companyId, params.projectId))),
  component: ProjectPage,
})

function ProjectPage() {
  const { companyId, projectId } = Route.useParams()
  const { project } = useSuspenseQuery(projectQuery(companyId, projectId)).data
  return (
    <div className="h-full min-h-0">
      <PhoneTopContent>
        <PageHeader className="flex-1 md:hidden" title={project.name} fullTitle={project.name} />
      </PhoneTopContent>
      <ProjectArea
        preview={(project, reloads, reload) => (
          <Preview project={project} reloads={reloads} onReload={reload} />
        )}
      />
    </div>
  )
}
