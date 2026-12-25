import type { ReactNode } from 'react'
import { useRef, useState } from 'react'
import { ConexusWordmark } from '../../brand/mark.tsx'
import { EntryArt } from './entry/entry-art.tsx'
import type { EntryArtShown } from './entry/entry-scene.ts'
import { EntryArtContext } from './entry/entry-scene.ts'
import { useTitleFocus } from './entry/use-title-focus.ts'
import './entry/entry.css'

/**
 * The layout of the entry screens, the pages without a sidebar (sign-in, password, invitation,
 * connection link, no company): the form, and behind it the one piece of art (DESIGN.md "Entry
 * screens"). It stays mounted across them, so one scene's art goes on from where it was.
 */
export function AuthLayout({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<EntryArtShown | null>(null)
  const stage = useRef<HTMLElement>(null)
  const column = useRef<HTMLDivElement>(null)
  useTitleFocus(column)
  return (
    <EntryArtContext value={setShown}>
      <main ref={stage} className="entry bg-canvas" data-entry="" data-scene={shown?.scene}>
        <EntryArt shown={shown} stage={stage} />
        <div ref={column} className="entry-column">
          <ConexusWordmark arrive />
          {children}
        </div>
      </main>
    </EntryArtContext>
  )
}
