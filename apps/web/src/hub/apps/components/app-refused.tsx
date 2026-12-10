import { Link } from '@tanstack/react-router'
import { PageHeader } from '../../../components/page-header.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'

/**
 * What the Hub shows when it refuses a pass to an app: the same sentence for an app that does not
 * exist and one the person may not open (security S10), outside the Hub's frame.
 */
export function AppRefused() {
  return (
    <section className="flex w-full flex-col items-center gap-lg text-center">
      <PageHeader title="Este app não existe ou você não tem acesso a ele." />
      <Link to="/" className={buttonVariants()}>
        Ir para o Início
      </Link>
    </section>
  )
}
