import type { CompanyId, Defaults, Provider } from '@conexus/hub-api'
import { getRouteApi, Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { SettingsSection } from '../../../components/settings-section.tsx'
import { useAccountsView } from '../api/queries.ts'
import { choiceText, modelProviderName, START_SOURCE_TEXT } from '../utils/accounts.ts'
import { DefaultChoice } from './default-choice.tsx'

const route = getRouteApi('/_app/companies/$companyId_/settings/defaults')

type Line = {
  companyId: CompanyId
  start: Defaults['companyStart']
  defaults: Defaults
  providers: readonly Provider[]
}

/** Where the company's conversations begin, and why when the company's default is not it. */
function StartLine({ companyId, start, defaults, providers }: Line) {
  const { t } = useTranslation('model-accounts')
  if (start === null) {
    return (
      <p>
        {t('company.noStart')}
        <Link
          to="/companies/$companyId/settings/model-accounts"
          params={{ companyId }}
          className="underline"
        >
          {t('modelAccounts')}
        </Link>
      </p>
    )
  }
  const skipped = defaults.company !== null && start.from !== 'company'
  return (
    <>
      {defaults.company === null && <p>{t('company.noDefault')}</p>}
      <p>
        {t('company.startsAt', { start: choiceText(start), value: START_SOURCE_TEXT[start.from] })}
      </p>
      {skipped && defaults.company !== null && (
        <p className="text-text-2">
          {t('company.skipped', {
            providers: modelProviderName(providers, defaults.company.model),
            value: START_SOURCE_TEXT[start.from],
          })}
        </p>
      )}
    </>
  )
}

/**
 * "Padrões da empresa": the model and reasoning that begin the new conversations of whoever chose
 * none. An owner or an administrator changes them, from the models of the providers the company
 * has an account for; a member reads them and who can change them (design V29).
 */
export function CompanyDefaults() {
  const { t } = useTranslation('model-accounts')
  const { companyId } = route.useParams()
  const { defaults, choices, mayManage, providers } = useAccountsView(companyId)
  return (
    <div className="flex flex-col gap-2xl">
      <SettingsSection
        id="start"
        title={t('newConversation')}
        description={t('company.newConversationText')}
      >
        <StartLine
          companyId={companyId}
          start={defaults.companyStart}
          defaults={defaults}
          providers={providers}
        />
      </SettingsSection>
      <SettingsSection
        id="default"
        title={t('company.default')}
        description={t('company.defaultText')}
      >
        <DefaultChoice
          companyId={companyId}
          scope="company"
          defaults={defaults}
          providers={choices.company}
          mayChange={mayManage}
        />
      </SettingsSection>
    </div>
  )
}
