import { fireEvent, screen } from '@testing-library/react'
import type { hubServer } from '../../platform/test-hub.tsx'
import type { Answers, View } from './test-hub.tsx'
import { connectionsHub, mount, sourceOf, viewOf } from './test-hub.tsx'
import { connectionOf } from './utils/test-fixtures.ts'

export const MATRIZ = connectionOf({ name: 'Matriz', state: 'ACTIVE' })

/** The Sankhya connection's page on a Hub that holds `fields`, with the tab "Tabelas" open. */
export async function openTables(
  server: ReturnType<typeof hubServer>,
  fields: Partial<View> = {},
  answers: Answers = {},
  words = { tab: /^Tabelas/, section: 'Tabelas no lake' },
) {
  const view = viewOf({ connections: [MATRIZ], ...fields })
  const hub = connectionsHub(view, answers)
  server.use(...hub.handlers)
  mount(sourceOf(MATRIZ))
  fireEvent.click(await screen.findByRole('tab', { name: words.tab }))
  return {
    view,
    sent: hub.sent,
    section: await screen.findByRole('region', { name: words.section }),
  }
}
