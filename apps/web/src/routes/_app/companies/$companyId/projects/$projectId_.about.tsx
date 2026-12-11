import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { projectQuery } from '../../../../../hub/projects/api/queries.ts'
import { AboutPage } from '../../../../../hub/projects/components/about.tsx'
import { projectParams } from '../../../../../hub/projects/utils/params.ts'
import { AboutPart } from '../../../../../hub/projects/utils/search.ts'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

// Outside the Construir's workbench (a route that is not nested), Sobre has the whole page; the
// part is in the address (web W18).
export const Route = createFileRoute('/_app/companies/$companyId/projects/$projectId_/about')({
  staticData: { place: i18n.t('projects:about.title') },
  params: projectParams,
  validateSearch: z.object({ part: AboutPart.optional().catch(undefined) }),
  loader: ({ context, params }) =>
    readOrNotFound(context.queryClient.query(projectQuery(params.companyId, params.projectId))),
  component: AboutPage,
})
