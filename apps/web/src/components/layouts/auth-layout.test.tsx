import { getInvitation } from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../main.tsx'
import { hubServer, refusal, sessionRead } from '../../platform/test-hub.tsx'

const server = hubServer()
const ID = 'i'.repeat(32)

function open(path: string) {
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [path] }))} />)
}

// There is no video card here, so the ready picture stands in: its name says which state it shows.
function picture() {
  return document.querySelector('[data-slot=entry-art] img')?.getAttribute('src')
}

test('sem placa de vídeo o convite vencido mostra a imagem pronta apagada', async () => {
  server.use(
    sessionRead(() => undefined),
    http.get(`*/api/invitations/${ID}`, () =>
      HttpResponse.json(
        getInvitation.success.body.parse({ invitation: { kind: 'CLOSED', state: 'EXPIRED' } }),
      ),
    ),
  )
  open(`/invitations/${ID}`)
  expect(await screen.findByRole('heading', { name: 'Este convite venceu.' })).toBeTruthy()
  await waitFor(() => expect(picture()).toContain('c-fim'))
})

test('um endereço de convite errado mostra a marca uma vez, num main só', async () => {
  server.use(
    sessionRead(() => undefined),
    http.get(`*/api/invitations/${ID}`, () => refusal('NOT_FOUND')),
  )
  open(`/invitations/${ID}`)
  expect(
    await screen.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
  ).toBeTruthy()
  expect(screen.getAllByRole('img', { name: 'Conexus' })).toHaveLength(1)
  expect(screen.getAllByRole('main')).toHaveLength(1)
})
