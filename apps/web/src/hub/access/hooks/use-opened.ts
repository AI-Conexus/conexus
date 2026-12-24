import { useState } from 'react'
import { HubFailure } from '../../../platform/hub.ts'

/** Whether the Hub refused the write because what it was made from changed (code C38). */
export function isChanged(error: unknown): boolean {
  return error instanceof HubFailure && error.code === 'WRITE_STALE'
}

/**
 * What a form was opened on: what the Hub lists, held while a write is out or was refused for a
 * change, so what the person chose stays until they ask for the current state.
 */
export function useOpened<T>(
  listed: T,
  write: { isPending: boolean; error: unknown; reset: () => void },
): { opened: T; see: () => void } {
  const [opened, setOpened] = useState(listed)
  const held = write.isPending || isChanged(write.error)
  if (!held && JSON.stringify(opened) !== JSON.stringify(listed)) setOpened(listed)
  function see() {
    setOpened(listed)
    write.reset()
  }
  return { opened, see }
}
