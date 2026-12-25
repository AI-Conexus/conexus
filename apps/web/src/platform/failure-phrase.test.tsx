import { expect, test } from 'vitest'
import { HubFailure, sentenceOfCode, supportLineOf } from './hub.ts'
import { i18n } from './i18n.ts'

test('NOT_IN_ROLE: sem ponto dobrado quando o nome termina em ponto, e a ação manda tirar a ferramenta', () => {
  const sentence = sentenceOfCode('NOT_IN_ROLE', undefined, 'Títulos a receber da empresa 1.')
  expect(sentence).toBe(
    'Seu papel não pode usar a ferramenta Títulos a receber da empresa 1. Peça a quem tem esse acesso para publicar, ou tire a ferramenta.',
  )
})

test('a frase de um código segue o idioma, com o nome de quem o servidor disse ou o do catálogo', async () => {
  expect(sentenceOfCode('RUN_BUSY', 'Ana')).toBe(
    'O Conexus está mudando este app para Ana. Tente de novo quando ele terminar.',
  )
  expect(sentenceOfCode('RUN_BUSY')).toBe(
    'O Conexus está mudando este app para outra pessoa. Tente de novo quando ele terminar.',
  )
  expect(sentenceOfCode('NOT_FOUND')).toBe(
    'Não encontramos o que você procurou. Confira o endereço.',
  )

  await i18n.changeLanguage('en')

  expect(sentenceOfCode('RUN_BUSY', 'Ana')).toBe(
    'Conexus is changing this app for Ana. Try again when it finishes.',
  )
  expect(sentenceOfCode('RUN_BUSY')).toBe(
    'Conexus is changing this app for someone else. Try again when it finishes.',
  )
  expect(sentenceOfCode('NOT_FOUND')).toBe(
    "We didn't find what you were looking for. Check the address.",
  )
})

test('a falha que traz código para o suporte mostra a linha; a que não traz, nada', () => {
  const supportCode = '4bf92f3577b34da6a3ce929d0e0e4736'

  expect(supportLineOf(new HubFailure('DATABASE_UNAVAILABLE', { supportCode }))).toBe(
    `Código para o suporte: ${supportCode}`,
  )
  expect(supportLineOf(new HubFailure('NOT_FOUND'))).toBeUndefined()
})
