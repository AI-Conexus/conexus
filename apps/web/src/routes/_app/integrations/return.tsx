import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { SignInReturn } from '../../../features/connectors/components/sign-in-return.tsx'
import { i18n } from '../../../platform/i18n.ts'

// What the provider appends to the redirect address; anything else in it is ignored, and the page
// takes all of it out of the address before it calls the Hub.
const Search = z.object({
  code: z.string().optional().catch(undefined),
  state: z.string().optional().catch(undefined),
  error: z.string().optional().catch(undefined),
  error_description: z.string().optional().catch(undefined),
})

export const Route = createFileRoute('/_app/integrations/return')({
  staticData: { place: i18n.t('common:nav.sources') },
  validateSearch: Search,
  component: SignInReturn,
})
