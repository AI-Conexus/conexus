import { failureOfProblem } from '@conexus/client'
import { expect, test } from 'vitest'
import { sentenceOfCode, supportLineOf } from './hub.ts'
import { i18n } from './i18n.ts'

const PROBLEM = {
  type: 'urn:conexus:problem:support',
  title: 'x',
  traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
}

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

test('uma falha nossa traz o código para o suporte; uma recusa, não', () => {
  const ours = failureOfProblem({ ...PROBLEM, status: 503, code: 'DATABASE_UNAVAILABLE' })
  const refusal = failureOfProblem({ ...PROBLEM, status: 404, code: 'NOT_FOUND' })

  expect(supportLineOf(ours)).toBe('Código para o suporte: 4bf92f3577b34da6a3ce929d0e0e4736')
  expect(supportLineOf(refusal)).toBeUndefined()
})
