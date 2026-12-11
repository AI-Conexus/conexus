import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../main.tsx'
import { COMPANY } from '../platform/fixtures.ts'
import { homeHub, hubServer, projectsRead } from '../platform/test-hub.tsx'

const server = hubServer()

test('um endereço que não é de ninguém mostra "Não encontramos o que você procurou."', async () => {
  server.use(...homeHub({ signedIn: true }))
  const conexus = createConexus(
    createMemoryHistory({ initialEntries: ['/endereco-que-nao-existe'] }),
  )
  render(<Conexus conexus={conexus} />)
  expect(
    await screen.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
  ).toBeTruthy()
  expect(screen.getByText('Confira o endereço.')).toBeTruthy()
  expect(screen.queryByText('Not Found')).toBeNull()
  const action = screen.getByRole('link', { name: 'Voltar ao início' })
  expect(action.getAttribute('href')).toBe('/')
  fireEvent.click(action)
  expect(await screen.findByText('Você ainda não está em nenhuma empresa.')).toBeTruthy()
})

test('sem sessão, um endereço que pode ser de uma empresa pede para entrar e volta a ele (#2136)', async () => {
  server.use(...homeHub({ signedIn: false }))
  const conexus = createConexus(createMemoryHistory({ initialEntries: ['/nada-aqui'] }))
  render(<Conexus conexus={conexus} />)
  expect(await screen.findByRole('heading', { name: 'Entrar no Conexus' })).toBeTruthy()
  expect(conexus.router.state.location.search).toMatchObject({ redirect: '/nada-aqui' })
})

test('dentro da moldura da empresa, um endereço que não existe mais fica no conteúdo, com "Voltar ao início"', async () => {
  server.use(
    ...projectsRead({ projects: [], databaseReady: true, mayDelete: false, role: 'member' }),
  )
  const conexus = createConexus(
    createMemoryHistory({ initialEntries: [`/${COMPANY.nickname}/people`] }),
  )
  render(<Conexus conexus={conexus} />)
  expect(
    await screen.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
  ).toBeTruthy()
  expect(screen.getByRole('navigation', { name: 'Navegação' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Voltar ao início' }).getAttribute('href')).toBe('/')
})
