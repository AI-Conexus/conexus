import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { lakeTable, openData } from '../test-hub.tsx'

// The Visão geral of who reads no treatment: the Hub refuses them the treated list, so their Prata
// and Ouro hold nothing they read (the card's matrix, "Sem permissão").
const server = hubServer()
const HOME = `/${COMPANY.nickname}/data`

async function page() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

/** A card's count line, whose number the Visão geral writes large. */
function countLine(text: string) {
  return (_: string, element: Element | null) =>
    element?.tagName === 'P' && element.textContent === text
}

test('sem tabela do papel o membro lê a frase do papel, não a de ligar um sistema', async () => {
  openData(server, { tables: [] }, HOME, 'member')
  const main = await page()
  expect(await main.findByText(/Seu papel ainda não lê nenhuma tabela/)).toBeTruthy()
  expect(main.queryByText('Nenhum sistema ligado ainda')).toBeNull()
  expect(main.queryByRole('link', { name: /sistemas? ·/ })).toBeNull()
})

test('quem não lê tabelas vê a frase de hoje e nenhum cartão com contagem', async () => {
  openData(server, { tables: [] }, HOME, 'member')
  const main = await page()
  expect(
    await main.findByText(
      'Seu papel ainda não lê nenhuma tabela. Peça a quem administra a empresa.',
    ),
  ).toBeTruthy()
  expect(main.queryByRole('heading', { name: 'Bronze' })).toBeNull()
  expect(main.queryByText(/\d+ tabelas?/)).toBeNull()
})

test('o membro que lê uma cópia vê a Prata e o Ouro sem tabela, não uma falha', async () => {
  openData(server, { tables: [lakeTable()] }, HOME, 'member')
  const main = await page()
  const silver = within(await main.findByRole('link', { name: /^Prata\b/ }))
  expect(silver.getByText(countLine('0 tabelas'))).toBeTruthy()
  expect(main.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
})
