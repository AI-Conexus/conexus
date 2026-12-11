import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../../main.tsx'
import { COMPANY } from '../../../../platform/fixtures.ts'
import { hubServer, PEDIDOS, projectsRead } from '../../../../platform/test-hub.tsx'

const server = hubServer()

/** Pedidos' page opened from the Projects' list, with every read of the Projeto counted. */
async function projectsList() {
  const view = { projects: [PEDIDOS], databaseReady: true, mayDelete: true }
  server.use(...projectsRead(view))
  const reads = { count: 0 }
  server.events.on('request:start', ({ request }) => {
    if (new URL(request.url).pathname === `/api/companies/${COMPANY.id}/projects/${PEDIDOS.id}`) {
      reads.count += 1
    }
  })
  const { router, queryClient } = createConexus(
    createMemoryHistory({ initialEntries: [`/companies/${COMPANY.id}/projects`] }),
  )
  render(<Conexus conexus={{ router, queryClient }} />)
  // The Apps panel's Recentes may list Pedidos too; the link is the list's, in the page.
  const link = await within(await screen.findByRole('main')).findByRole('link', { name: /Pedidos/ })
  return { view, reads, router, queryClient, link }
}

/** The pointer over a link preloads its page; resolves once the preload's read has been answered. */
async function hover(page: Awaited<ReturnType<typeof projectsList>>) {
  fireEvent.mouseEnter(page.link)
  await waitFor(() => expect(page.reads.count).toBe(1))
  await waitFor(() => expect(page.queryClient.isFetching()).toBe(0))
}

afterEach(() => server.events.removeAllListeners())

test('o clique depois do mouse sobre o link lê o Hub de novo: uma leitura no mouse, outra no clique (web W12)', async () => {
  const page = await projectsList()
  await hover(page)

  fireEvent.click(page.link)

  await waitFor(() =>
    expect(page.router.state.location.pathname).toBe(
      `/companies/${COMPANY.id}/projects/${PEDIDOS.id}`,
    ),
  )
  await waitFor(() => expect(page.router.state.status).toBe('idle'))
  expect(page.reads.count).toBe(2)
})

test('o Projeto apagado depois do mouse sobre o link é "não encontrado" no clique, não a página pré-carregada (web W12)', async () => {
  const page = await projectsList()
  await hover(page)
  const href = page.link.getAttribute('href') ?? ''

  page.view.projects = []
  await page.queryClient.invalidateQueries({ refetchType: 'none' })
  await page.router.navigate({ href })

  expect(
    await screen.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
  ).toBeTruthy()
})

test('depois de uma gravação, o endereço de um Projeto apagado é "não encontrado", não a página com o dado velho (web W12)', async () => {
  const view = { projects: [PEDIDOS], databaseReady: true, mayDelete: true }
  server.use(...projectsRead(view))
  const { router, queryClient } = createConexus(
    createMemoryHistory({
      initialEntries: [`/companies/${COMPANY.id}/projects/${PEDIDOS.id}/about`],
    }),
  )
  render(<Conexus conexus={{ router, queryClient }} />)
  expect((await screen.findAllByText(PEDIDOS.name)).length).toBeGreaterThan(0)

  view.projects = []
  await queryClient.invalidateQueries({ refetchType: 'none' })
  await router.navigate({ href: `/companies/${COMPANY.id}/projects` })
  await router.navigate({ href: `/companies/${COMPANY.id}/projects/${PEDIDOS.id}/about` })

  expect(
    await screen.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
  ).toBeTruthy()
})
