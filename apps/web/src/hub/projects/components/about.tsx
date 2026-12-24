import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { OwnMargin } from '../../../components/layouts/hub-layout.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs.tsx'
import { Versions } from '../../apps/components/versions.tsx'
import { projectQuery } from '../api/queries.ts'
import { AboutPart } from '../utils/search.ts'
import { About } from './project.tsx'

const route = getRouteApi('/_app/$company/projects/$project_/about')

/**
 * The Sobre of a Projeto, a page of its own with its parts as tabs: Sobre and Versões, and
 * Publicação when it comes (web W31). Who is in the Projeto reads the Versões, and who may
 * publish publishes one (step 17, E1; part 2 of access). The part lives in the address.
 */
export function AboutPage() {
  const { t } = useTranslation('projects')
  const { companyId, projectId } = route.useRouteContext()
  const { part = AboutPart.enum.about } = route.useSearch()
  const navigate = useNavigate()
  const { project } = useSuspenseQuery(projectQuery(companyId, projectId)).data
  return (
    <OwnMargin>
      <div className="min-h-0 flex-1 overflow-y-auto p-xl">
        <Tabs
          value={part}
          onValueChange={(next) => {
            const chosen = AboutPart.safeParse(next)
            if (chosen.success) void navigate({ to: '.', search: { part: chosen.data } })
          }}
          className="mx-auto w-full max-w-page"
        >
          <TabsList aria-label={t('about.parts')}>
            <TabsTrigger value={AboutPart.enum.about}>{t('about.title')}</TabsTrigger>
            <TabsTrigger value={AboutPart.enum.versions}>{t('about.versions')}</TabsTrigger>
          </TabsList>
          <TabsContent value={AboutPart.enum.about}>
            <About companyId={companyId} projectId={projectId} />
          </TabsContent>
          <TabsContent value={AboutPart.enum.versions}>
            <Versions companyId={companyId} projectId={projectId} project={project} />
          </TabsContent>
        </Tabs>
      </div>
    </OwnMargin>
  )
}
