import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { i18n } from '../../../platform/i18n.ts'
import { nativeText } from '../utils/connection-sentences.ts'
import { connectionOf, REFUSAL } from '../utils/test-fixtures.ts'
import { Refused } from './said.tsx'

test('um teste recusado por chaves é um alerta só, com a frase das chaves e a resposta do sistema', () => {
  const answer = {
    result: 'AUTH_REFUSED',
    native: REFUSAL,
    connection: connectionOf({ state: 'NEEDS_REAUTH' }),
  } as const
  render(<Refused answer={answer} name="Sankhya" />)
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByRole('alert').textContent).toContain(
    'Sankhya respondeu 403, código SEM_ACESSO',
  )
  expect(screen.getByRole('button', { name: 'Ver a resposta inteira' })).toBeTruthy()
})

test('a frase do que o sistema respondeu aceita status nulo, sem inventar número', () => {
  expect(nativeText({ status: 403, code: 'ACESSO', message: 'Sem acesso' }, 'Sankhya')).toBe(
    'Sankhya respondeu 403, código ACESSO: Sem acesso',
  )
  expect(nativeText({ status: null, code: 'X', message: null }, 'Sankhya')).toBe(
    'Sankhya respondeu código X',
  )
  expect(nativeText({ status: null, code: null, message: 'Parou' }, 'Sankhya')).toBe(
    'Sankhya respondeu: Parou',
  )
})

for (const [language, sentence] of [
  ['en', 'did not allow reading Companies.'],
  ['pt-BR', 'não deixou ler Empresas.'],
] as const) {
  test(`a leitura recusada é nomeada na língua da tela: ${language}`, async () => {
    await i18n.changeLanguage(language)
    const answer = {
      result: 'READ_REFUSED',
      read: { 'pt-BR': 'Empresas', en: 'Companies' },
      native: REFUSAL,
      connection: connectionOf(),
    } as const
    render(<Refused answer={answer} name="Sankhya" />)
    expect(screen.getByRole('alert').textContent).toContain(sentence)
    await i18n.changeLanguage('pt-BR')
  })
}
