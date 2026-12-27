import { getProject } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../lib/fixtures.ts'
import { hubServer, PEDIDOS, PEDIDOS_ADDRESS, projectsRead } from '../../../lib/test-hub.tsx'
import { versionsRead, versionView } from '../../../lib/test-hub-versions.tsx'
import { Conexus, createConexus } from '../../../main.tsx'

const server = hubServer()

test('o Projeto de um app cujo publicador saiu abre sem alerta', async () => {
  const view = { projects: [PEDIDOS], databaseReady: true, mayDelete: true }
  // As a Hub of the image before answers it while one rolls out: the screen reads neither field.
  const before = {
    project: {
      ...PEDIDOS,
      ...{ mayDelete: true, mayPublish: true, mayReassign: true, unanswered: true },
      ...{ addressName: 'pedidos', address: PEDIDOS_ADDRESS, previewAddress: null },
      ...{ appVersion: 3, publishedVersion: 3 },
    },
  }
  expect(getProject.success.body.safeParse(before).success).toBe(true)
  server.use(...projectsRead(view), versionsRead({ versions: [versionView(3)] }))
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/projects/${PEDIDOS.id}`, () =>
      HttpResponse.json(before),
    ),
  )
  render(
    <Conexus
      conexus={createConexus(
        createMemoryHistory({
          initialEntries: [`/${COMPANY.nickname}/projects/${PEDIDOS.addressName}`],
        }),
      )}
    />,
  )
  expect(await screen.findByRole('link', { name: 'Abrir app' })).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})
