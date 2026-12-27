import { TEXT_LANGUAGES } from '@conexus/contracts'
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

// One sentence per format: the name the library keeps in lower case once made two of them one.
for (const [format, key, masculine, feminine] of [
  ['o', 'connectors:pick.reading', 'o que o Sankhya', 'o que a Agenda Google'],
  ['oStart', 'connectors:refusal.unreachable', 'O Sankhya não', 'A Agenda Google não'],
  ['de', 'connectors:linkPage.title', 'Acesso do Sankhya', 'Acesso da Agenda Google'],
  ['em', 'connectors:signIn.cancelled', 'Conexus no Sankhya', 'Conexus na Agenda Google'],
  ['emStart', 'connectors:totals.same', 'No Sankhya', 'Na Agenda Google'],
  ['a', 'connectors:signIn.window', 'vai ao Sankhya', 'vai à Agenda Google'],
  ['por', 'connectors:refusal.keysBy', 'recusadas pelo Sankhya', 'recusadas pela Agenda Google'],
  ['este', 'connectors:runNotServed', 'a este Sankhya', 'a esta Agenda Google'],
  ['neste', 'connectors:missingTable', 'neste Sankhya', 'nesta Agenda Google'],
] as const) {
  test(`o artigo do formato ${format} concorda com o nome da fonte`, async () => {
    const { i18n } = await openedBy(['pt-BR'])
    function said(name: string) {
      return i18n.t(key, { name, system: name })
    }
    expect(said('Sankhya')).toContain(masculine)
    expect(said('Agenda Google')).toContain(feminine)
  })
}

test('a confirmação do Projeto não volta a uma fonte feminina com pronome masculino', async () => {
  const { i18n } = await openedBy(['pt-BR'])
  const name = 'Agenda Google'
  expect(i18n.t('connectors:project.grantConfirm', { name: 'Sankhya' })).toContain(
    'faz nele depende',
  )
  expect(i18n.t('connectors:project.grantConfirm', { name })).toContain('faz nela depende')
  expect(i18n.t('connectors:project.revokeConfirm', { name })).toContain('dependia dela para')
})
