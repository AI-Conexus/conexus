import { listNetworkDomains, readOpenAllNetwork } from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { ANA, COMPANY } from '../../../platform/fixtures.ts'
import { companyRead, hubServer, sessionRead } from '../../../platform/test-hub.tsx'

// The add-domain form: what each field says about itself, read by a screen reader.
const server = hubServer()

async function openForm() {
  server.use(
    sessionRead(() => ANA),
    ...companyRead({ role: 'admin' }),
    http.get(`*/api/companies/${COMPANY.id}/network/domains`, () =>
      HttpResponse.json(listNetworkDomains.success.body.parse({ domains: [] })),
    ),
    http.get(`*/api/companies/${COMPANY.id}/network/open-all`, () =>
      HttpResponse.json(readOpenAllNetwork.success.body.parse({ open: null })),
    ),
  )
  render(
    <Conexus
      conexus={createConexus(
        createMemoryHistory({ initialEntries: [`/companies/${COMPANY.id}/settings/network`] }),
      )}
    />,
  )
  const list = within(await screen.findByRole('region', { name: 'Lista da empresa' }))
  fireEvent.click(await list.findByRole('button', { name: 'Adicionar' }))
  return within(await screen.findByRole('dialog', { name: 'Adicionar domínio' }))
}

function describedBy(field: HTMLElement): (string | null | undefined)[] {
  return (field.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
}

test('o campo Domínio traz a ajuda como descrição acessível', async () => {
  const form = await openForm()
  expect(describedBy(form.getByRole('textbox', { name: 'Domínio' }))).toEqual([
    'Só o nome, como loja.exemplo.com.br, ou *.cdn.exemplo.com para tudo que termina assim.',
  ])
})

test('o campo Motivo traz a ajuda, e o erro entra depois dela na mesma descrição', async () => {
  const form = await openForm()
  expect(describedBy(form.getByRole('textbox', { name: 'Motivo' }))).toEqual([
    expect.stringMatching(/^Fica na lista, para quem ler depois\. Até \d+ caracteres\.$/),
  ])
  fireEvent.click(form.getByRole('button', { name: 'Adicionar' }))
  expect(await form.findByText('Escreva o motivo.')).toBeTruthy()
  const after = describedBy(form.getByRole('textbox', { name: 'Motivo' }))
  expect(after).toHaveLength(2)
  expect(after[1]).toBe('Escreva o motivo.')
})
