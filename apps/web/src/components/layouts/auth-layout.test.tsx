import { getInvitation } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test, vi } from 'vitest'
import { Conexus, createConexus } from '../../main.tsx'
import { hubServer, refusal, sessionRead } from '../../platform/test-hub.tsx'

// A card that draws and then cannot keep up. jsdom has none, so only the test below turns it on.
vi.mock('./entry/entry-controller.ts', () => ({
  async createEntryController(
    _canvas: unknown,
    _stage: unknown,
    host: { onPicture: () => void; onGiveUp: () => void },
  ) {
    return {
      show() {
        host.onPicture()
        host.onGiveUp()
      },
      redraw: () => undefined,
      destroy: () => undefined,
    }
  },
}))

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

test('com a placa que não dá conta, a imagem pronta passa a mostrar o estado', async () => {
  vi.stubGlobal('WebGL2RenderingContext', class {})
  server.use(sessionRead(() => undefined))
  open('/login')
  await waitFor(() => expect(picture()).toContain('/e-'))
  // The canvas that drew is still under the picture.
  expect(document.querySelector('[data-slot=entry-art] canvas[data-lit]')).toBeTruthy()
  vi.unstubAllGlobals()
})

test('a imagem que não carrega não derruba a tela ao seguir para outra', async () => {
  server.use(sessionRead(() => undefined))
  open('/login')
  await waitFor(() => expect(picture()).toContain('/e-'))
  const image = document.querySelector('[data-slot=entry-art] img')
  if (!image) throw new Error('the ready picture is not there')
  fireEvent.error(image)
  fireEvent.click(screen.getByRole('link', { name: 'Esqueci minha senha' }))
  expect(await screen.findByRole('heading', { name: 'Esqueci minha senha' })).toBeTruthy()
  await waitFor(() => expect(picture()).toContain('/a-'))
})
