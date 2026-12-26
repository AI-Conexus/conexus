import { TEXT_LANGUAGES } from '@conexus/hub-api'
import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => vi.restoreAllMocks())

/** A page opened by a browser that asks for `languages`. */
async function openedBy(languages: string[]) {
  vi.resetModules()
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages)
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(languages[0] ?? '')
  return await import('./i18n.ts')
}

for (const [asked, shown, retry] of [
  ['en-US', 'en', 'Try again'],
  ['pt-PT', 'pt-BR', 'Tentar de novo'],
  ['fr-FR', 'pt-BR', 'Tentar de novo'],
] as const) {
  test(`o navegador em ${asked} vê a página em ${shown}, e nada fica guardado`, async () => {
    const { i18n, textOf } = await openedBy([asked])
    expect(i18n.language).toBe(shown)
    expect(i18n.t('actions.retry')).toBe(retry)
    expect(textOf({ en: 'Listings', 'pt-BR': 'Anúncios' })).toBe(
      shown === 'en' ? 'Listings' : 'Anúncios',
    )
    expect(document.documentElement.lang).toBe(shown)
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(document.cookie).toBe('')
  })
}

test('os idiomas da tela são os que os conectores declaram', async () => {
  const { LANGUAGES } = await openedBy(['pt-BR'])
  expect(LANGUAGES).toEqual(TEXT_LANGUAGES)
})

test('zero se conta no plural em português e em inglês, e um no singular', async () => {
  const { i18n } = await openedBy(['pt-BR'])
  // The two sentences the closing card names (#2358, B1), and one that had a key of its own for zero.
  function counted(count: number) {
    return [
      i18n.t('runs:strip.label', { count, failures: '' }),
      i18n.t('copies:sources.rows', { count, rows: String(count) }),
      i18n.t('copies:sources.tables', { count }),
    ]
  }
  expect(counted(0)).toEqual([expect.stringMatching(/^0 execuções hoje/), '0 linhas', '0 tabelas'])
  expect(counted(1)).toEqual([expect.stringMatching(/^1 execução hoje/), '1 linha', '1 tabela'])
  await i18n.changeLanguage('en')
  expect(counted(0).slice(1)).toEqual(['0 rows', '0 tables'])
})

test('o nome de uma fonte leva o artigo que concorda com ele', async () => {
  const { i18n } = await openedBy(['pt-BR'])
  function arrived(system: string) {
    return i18n.t('copies:sources.day.arrived', { count: 12, rows: '12', system })
  }
  expect(arrived('Agenda Google')).toBe('Chegaram 12 linhas da Agenda Google')
  expect(arrived('Sankhya')).toBe('Chegaram 12 linhas do Sankhya')
  expect(i18n.t('connectors:signIn.window', { name: 'Agenda Google' })).toContain(
    'Você vai à Agenda Google',
  )
})
