import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import type { Page } from 'playwright-core'
import { atRest } from './at-rest.ts'
import { createHarness } from './layout-harness.ts'
import type { Capture } from './parity.ts'
import { differencesOf } from './parity.ts'
import { CAPTURES, PARITY_STATES } from './parity-captures.ts'
import { STATES } from './sweep-states.ts'

// One case per approved capture of card #2265 (criteria 1 and 2): the page in the harness state with
// the capture's shape of data, measured element by element against the PNG. The elements that
// differ must be exactly those still waiting for their unit or card: a new one is a regression, and
// one that started to match without its unit taking it off `waiting` is a stale promise.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

async function differences(capture: Capture, change?: (page: Page) => Promise<void>) {
  const state = [...STATES, ...PARITY_STATES].find((one) => one.name === capture.state)
  if (state === undefined) throw new Error(`${capture.name}: no state "${capture.state}"`)
  const page = await harness.open(state.path, {
    viewport: capture.viewport,
    replies: state.replies,
    userAgent: state.userAgent,
  })
  await state.settle(page)
  await atRest(page)
  try {
    await change?.(page)
    return { page, found: await differencesOf(page, capture) }
  } catch (error) {
    await page.close()
    throw error
  }
}

describe('igual ao protótipo', { concurrency: 2 }, () => {
  for (const capture of CAPTURES) {
    test(`${capture.name}: só difere o que espera a sua unidade`, async () => {
      const { page, found } = await differences(capture)
      assert.deepEqual(found, Object.keys(capture.waiting).toSorted())
      await page.close()
    })
  }
})

const FIRST = CAPTURES[0]

test('uma diferença aceita sem palavras faz o caso falhar', async () => {
  assert.ok(FIRST, 'no capture')
  const unworded: Capture = {
    ...FIRST,
    accepted: [
      ...FIRST.accepted,
      { what: 'algo', words: ' ', link: 'https://example.test', keys: [] },
    ],
  }
  await assert.rejects(differences(unworded), /has no founder's words/)
})

test('toda diferença aceita tem as palavras do fundador e o link delas', () => {
  for (const capture of CAPTURES) {
    for (const row of capture.accepted) {
      assert.notEqual(row.words.trim(), '', `${capture.name}: "${row.what}"`)
      assert.match(row.link, /^https:\/\/github\.com\/AI-Conexus\/conexus\/issues\/\d+/)
    }
  }
})

function named(name: string): Capture {
  const found = CAPTURES.find((capture) => capture.name === name)
  if (found === undefined) throw new Error(`no capture "${name}"`)
  return found
}

// The test of the test (card #2265, criterion 1): the regressions the sheet must turn red, made on
// the page itself, one by one, and the stale excuse it must refuse.
describe('o teste acusa o que muda na tela', () => {
  test('um lugar a mais no painel', async () => {
    const { page, found } = await differences(named('r3-visao-a-normal-claro-1366x900'), (page) =>
      page.evaluate(() => {
        const item = document.querySelector('[data-sidebar=sidebar] [data-planned]')?.closest('li')
        const copy = item?.cloneNode(true)
        if (!(copy instanceof HTMLElement) || !item?.parentElement)
          throw new Error('no planned place')
        for (const node of copy.querySelectorAll('span')) node.textContent = 'Lugar novo'
        item.parentElement.append(copy)
      }),
    )
    assert.ok(found.includes('panel:+Lugar novo'), found.join(', '))
    await page.close()
  })

  test('um lugar repetido no painel, com um nome que a lista já tem', async () => {
    const { page, found } = await differences(named('r3-visao-a-normal-claro-1366x900'), (page) =>
      page.evaluate(() => {
        const item = document.querySelector('[data-sidebar=sidebar] [data-planned]')?.closest('li')
        const copy = item?.cloneNode(true)
        if (!(copy instanceof HTMLElement) || !item?.parentElement)
          throw new Error('no planned place')
        for (const node of copy.querySelectorAll('span')) node.textContent = 'Linhagem'
        item.parentElement.append(copy)
      }),
    )
    assert.ok(found.includes('panel:+Linhagem'), found.join(', '))
    await page.close()
  })

  test('o cabeçalho do painel deslocado', async () => {
    const { page, found } = await differences(named('r3-visao-a-normal-claro-1366x900'), (page) =>
      page.evaluate(() => {
        const head = document.querySelector(
          '[data-sidebar=sidebar] [data-slot=panel-search]',
        )?.parentElement
        if (!(head instanceof HTMLElement)) throw new Error('no head')
        head.style.paddingTop = '24px'
      }),
    )
    assert.ok(found.includes('newChat'), found.join(', '))
    assert.ok(found.includes('panelSearch'), found.join(', '))
    await page.close()
  })

  test('a folha deslocada', async () => {
    for (const name of [
      'r3-catalogo-hoje-normal-claro-1366x900',
      'r3-pasta-falha-claro-1366x900',
    ]) {
      const { page, found } = await differences(named(name), (page) =>
        page.evaluate(() => {
          const sheet = document.querySelector<HTMLElement>('[data-slot=sidebar-inset]')
          if (sheet === null) throw new Error('no sheet')
          sheet.style.marginLeft = '24px'
          sheet.style.marginTop = '24px'
        }),
      )
      assert.ok(found.includes('sheet'), `${name}: ${found.join(', ')}`)
      await page.close()
    }
  })

  test('um elemento a mais no cabeçalho do painel', async () => {
    const { page, found } = await differences(
      named('r3-catalogo-hoje-normal-claro-1366x900'),
      (page) =>
        page.evaluate(() => {
          const head = document.querySelector(
            '[data-sidebar=sidebar] [data-slot=input-group]',
          )?.parentElement
          if (!head) throw new Error('no head')
          const extra = document.createElement('p')
          extra.textContent = 'Aviso novo'
          head.prepend(extra)
        }),
    )
    assert.ok(found.includes('panel:+Aviso novo'), found.join(', '))
    await page.close()
  })

  test('uma exceção que não exclui nada faz o caso falhar', async () => {
    const stale: Capture = {
      ...named('r3-catalogo-hoje-normal-claro-1366x900'),
      accepted: [
        { what: 'a margem', words: 'palavra', link: 'https://example.test', keys: ['sheet'] },
      ],
    }
    await assert.rejects(differences(stale), /excuses "sheet", which does not differ/)
  })
})
