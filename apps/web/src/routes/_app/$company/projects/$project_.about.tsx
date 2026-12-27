import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { projectQuery } from '../../../../features/projects/api/queries.ts'
import { AboutPage } from '../../../../features/projects/components/about.tsx'
import { projectEntry } from '../../../../features/projects/utils/params.ts'
import { AboutPart } from '../../../../features/projects/utils/search.ts'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

// Outside the Construir's workbench (a route that is not nested), Sobre has the whole page; the
// part is in the address (web W18).
export const Route = createFileRoute('/_app/$company/projects/$project_/about')({
  staticData: { place: i18n.t('projects:about.title'), sheet: 'fill' },
  ...projectEntry,
  validateSearch: z.object({ part: AboutPart.optional().catch(undefined) }),
  loader: ({ context }) =>
    readOrNotFound(context.queryClient.query(projectQuery(context.companyId, context.projectId))),
  component: AboutPage,
})
