import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { useEntryArt } from '../../../components/layouts/entry/entry-scene.ts'
import { PageHeader } from '../../../components/page-header.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'

/**
 * What the Hub shows when it refuses a pass to an app: the same sentence for an app that does not
 * exist and one the person may not open (security S10), outside the Hub's frame.
 */
export function AppRefused() {
  const { t } = useTranslation('apps')
  useEntryArt('support', 'off')
  return (
    <section className="flex w-full flex-col items-start gap-lg">
      <PageHeader title={t('refused.title')} />
      <Link to="/" className={buttonVariants()}>
        {t('refused.home')}
      </Link>
    </section>
  )
}
