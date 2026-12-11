import type { ReactNode } from 'react'
import { ConexusWordmark } from '../../brand/mark.tsx'

/**
 * The layout of the pages without a sidebar (sign-in, set password, invitation, no company): the
 * centred column under the arriving wordmark (Bulletproof React's `auth-layout`).
 */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-lg pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="flex w-full max-w-column flex-col items-center gap-xl">
        <ConexusWordmark arrive />
        {children}
      </div>
    </main>
  )
}
