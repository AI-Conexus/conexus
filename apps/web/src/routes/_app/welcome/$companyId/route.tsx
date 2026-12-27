import { createFileRoute, Outlet, useMatches } from '@tanstack/react-router'
import { WelcomeLayout } from '../../../../components/layouts/welcome-layout.tsx'
import { SignOutButton } from '../../../../features/identity/components/sign-out-button.tsx'
import {
  companyIdParams,
  enterWelcome,
  rememberCompany,
} from '../../../../features/identity/utils/enter-company.ts'

// Step 3 goes back to step 2; step 2 has no way back, as step 1 does not open again.
const BACK = '/welcome/$companyId/model-account'

/**
 * The steps' frame around a step that opened, with the step and title from its route (web W33). A
 * step still loading, failed or not found stands alone, as anywhere outside a frame (web W17).
 */
function Steps() {
  const params = Route.useParams()
  const step = useMatches({
    select: (matches) => {
      const leaf = matches.at(-1)
      return leaf?.status === 'success' ? leaf.staticData : undefined
    },
  })
  if (step?.step === undefined || step.place === undefined) return <Outlet />
  const back = step.step === 3 ? BACK : undefined
  return (
    <WelcomeLayout
      step={step.step}
      title={step.place}
      back={back && { to: back, params }}
      exit={<SignOutButton />}
    >
      <Outlet />
    </WelcomeLayout>
  )
}

// The owner's first entry, outside the company's frame: anyone else goes to Início.
export const Route = createFileRoute('/_app/welcome/$companyId')({
  params: companyIdParams,
  onEnter: ({ context, params }) => rememberCompany({ personId: context.person.id, ...params }),
  onStay: ({ context, params }) => rememberCompany({ personId: context.person.id, ...params }),
  // Inline, so the router types `matches`; the guard returns nothing for the context to carry.
  beforeLoad: async ({ context, params, matches }) => {
    const atStepOne = matches.some((match) => match.routeId === '/_app/welcome/$companyId/company')
    await enterWelcome({ context, companyId: params.companyId, atStepOne })
  },
  component: Steps,
})
