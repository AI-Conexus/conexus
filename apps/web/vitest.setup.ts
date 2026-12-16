import { cleanup, configure } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import { i18n } from './src/platform/i18n.ts'

// The shared self-hosted runners contend for CPU, past the 1 s default wait; testTimeout still catches a hang.
configure({ asyncUtilTimeout: 5000 })

afterEach(cleanup)

// jsdom says it reads en-US; a test reads the screens in Portuguese unless it asks for English.
await i18n.changeLanguage('pt-BR')
beforeEach(async () => {
  await i18n.changeLanguage('pt-BR')
})

// jsdom has no matchMedia; the frame reads it for the phone's drawer, and a test screen is wide.
globalThis.matchMedia ??= (query: string) =>
  Object.assign(new EventTarget(), {
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
  })

// jsdom lays nothing out and has no ResizeObserver, which the Projeto's divider needs to mount; the
// widths are proved in the real browser (layout.test.ts).
class NoLayoutObserver {
  observe = () => undefined
  unobserve = () => undefined
  disconnect = () => undefined
}
globalThis.ResizeObserver ??= NoLayoutObserver

// jsdom has no scrollIntoView, which the router calls to bring the address's hash into view; the
// real browser scrolls.
Element.prototype.scrollIntoView ??= () => undefined
