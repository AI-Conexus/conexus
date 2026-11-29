import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../../main.tsx'
import { COMPANY } from '../../../../platform/fixtures.ts'
import { hubServer, PEDIDOS, projectsRead } from '../../../../platform/test-hub.tsx'

const server = hubServer()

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
  await router.navigate({ to: '/companies/$companyId/projects', params: { companyId: COMPANY.id } })
  await router.navigate({
    to: '/companies/$companyId/projects/$projectId/about',
    params: { companyId: COMPANY.id, projectId: PEDIDOS.id },
  })

  expect(
    await screen.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
  ).toBeTruthy()
})
