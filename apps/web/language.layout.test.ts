import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Replies } from './layout-harness.ts'
import { createHarness, DESKTOP, sessionReply } from './layout-harness.ts'

// The built screens in a real browser, in the language the browser asks for.
const SIGNED_OUT: Replies = {
  'GET /api/auth/get-session': sessionReply(undefined),
}

const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

for (const { locale, lang, ended, missing, back } of [
  {
    locale: 'pt-BR',
    lang: 'pt-BR',
    ended: 'Sua sessão terminou. Entre de novo para continuar.',
    missing: 'Não encontramos o que você procurou.',
    back: 'Entrar',
  },
  {
    locale: 'en-US',
    lang: 'en',
    ended: 'Your session ended. Sign in again to continue.',
    missing: "We didn't find what you were looking for.",
    back: 'Sign in',
  },
]) {
  test(`com o navegador em ${locale}, a entrada e a página que não existe falam ${lang}`, async () => {
    const page = await harness.open('/login?reason=session-ended', {
      viewport: DESKTOP,
      replies: SIGNED_OUT,
      locale,
    })
    await page.getByText(ended).waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'), lang)
    await page.close()

    const lost = await harness.open('/nada-aqui', {
      viewport: DESKTOP,
      replies: SIGNED_OUT,
      locale,
    })
    await lost.getByRole('heading', { name: missing }).waitFor()
    await lost.getByRole('link', { name: back }).waitFor()
    await lost.close()
  })
}
