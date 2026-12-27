import type { CompanyId } from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import type { SectionMeta, SettingsSection } from '../../../components/layouts/settings-index.tsx'
import { companyQuery } from '../api/queries.ts'

const SETTINGS = '/_app/$company/settings'

/**
 * Configurações' sections for this person: each child route of Settings with `staticData.section`,
 * kept when the Hub says the person may (its `needs`), in its group's order (web W32, W34). A new
 * section is one more route file.
 */
export function useSettingsSections(companyId: CompanyId): readonly SettingsSection[] {
  const { may, company } = useSuspenseQuery(companyQuery(companyId)).data
  const { routesById } = useRouter()
  return Object.values(routesById)
    .flatMap((route) => {
      const section = route.options.staticData?.section
      return route.parentRoute?.id === SETTINGS && section ? [{ route, section }] : []
    })
    .filter(({ section }) => {
      const needs: SectionMeta['needs'] = section.needs
      return needs === undefined || may[needs]
    })
    .sort((a, b) => a.section.order - b.section.order)
    .map(({ route, section }) => ({
      to: route.fullPath,
      params: { company: company.nickname },
      ...section,
    }))
}
