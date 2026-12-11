import { createFileRoute } from '@tanstack/react-router'
import { Building2Icon } from 'lucide-react'
import { CompanyGeneral } from '../../../../../hub/identity/components/company-general.tsx'
import { i18n } from '../../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/general')({
  staticData: {
    section: {
      group: 'company',
      label: i18n.t('identity:general.title'),
      icon: Building2Icon,
      summary: i18n.t('identity:general.text'),
      order: 10,
      keywords: ['nome', 'apelido', i18n.t('identity:general.keywordAddress')],
    },
  },
  component: CompanyGeneral,
})
