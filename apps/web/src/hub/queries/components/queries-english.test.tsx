import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { i18n } from '../../../platform/i18n.ts'

// A route names its place when its module loads, so the language is English before the app is
// imported.
await i18n.changeLanguage('en')
const { hubServer } = await import('../../../platform/test-hub.tsx')
const { openQueries } = await import('../test-hub.tsx')

const server = hubServer()

beforeEach(async () => {
  await i18n.changeLanguage('en')
})
afterEach(() => {
  vi.restoreAllMocks()
})

test("in English on a phone the page's top bar names the place", async () => {
  vi.spyOn(globalThis, 'matchMedia').mockImplementation((media: string) =>
    Object.assign(new EventTarget(), {
      matches: 390 <= Number(/max-width: (\d+)px/.exec(media)?.[1] ?? Number.NEGATIVE_INFINITY),
      media,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    }),
  )
  openQueries(server)
  expect(await screen.findByRole('heading', { name: 'New query', level: 1 })).toBeTruthy()
  expect(within(screen.getByRole('banner')).getByText('Queries', { exact: true })).toBeTruthy()
})

test('in English the page runs with its own words', async () => {
  openQueries(server)
  fireEvent.change(await screen.findByRole('textbox', { name: 'Query' }), {
    target: { value: 'select 1' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Run · 200 rows' }))
  expect(await screen.findByRole('grid', { name: 'Result' })).toBeTruthy()
  expect(screen.getByText(/^Data from .+ ago/)).toBeTruthy()
})
