import { fireEvent, screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { connection, LIST, openData } from '../test-hub.tsx'
import { CATALOG } from '../test-sources.ts'

// The tree of Dados in the frame's list (Requisito 1).
const server = hubServer()

async function tree() {
  return within(await screen.findByRole('navigation', { name: 'Dados' }))
}

test('a árvore: no lugar Dados ela está na lista da barra', async () => {
  openData(server, {}, LIST)
  const nav = await tree()
  expect(nav.getByRole('link', { name: 'Ouro' })).toBeTruthy()
})

test('a árvore: fora de Dados, ela não aparece', async () => {
  openData(server, {}, `/companies/${COMPANY.id}`)
  expect(await screen.findByRole('link', { name: 'Início' })).toBeTruthy()
  expect(screen.queryByRole('navigation', { name: 'Dados' })).toBeNull()
})

test('a árvore: o membro em Dados vê Bronze sem tabela do papel e não vê Apps', async () => {
  openData(server, {}, `${LIST}?layer=apps`, 'member')
  const nav = await tree()
  expect(await nav.findByRole('link', { name: 'Ouro' })).toBeTruthy()
  expect(nav.getByRole('link', { name: 'Prata' })).toBeTruthy()
  expect(nav.getByRole('link', { name: 'Bronze 0' })).toBeTruthy()
  expect(await nav.findByText('Seu papel ainda não lê nenhuma tabela.')).toBeTruthy()
  expect(nav.queryByRole('link', { name: 'Apps' })).toBeNull()
})

test('a árvore: Bronze 0, Prata, Ouro, Apps, e nenhuma tabela nem sistema aberto', async () => {
  openData(server, { connections: [connection()] }, LIST)
  const nav = await tree()
  expect(await nav.findByRole('link', { name: 'Ouro' })).toBeTruthy()
  expect(nav.getByRole('link', { name: 'Prata' })).toBeTruthy()
  expect(nav.getByRole('link', { name: 'Bronze 0' })).toBeTruthy()
  expect(nav.getByRole('link', { name: 'Apps' })).toBeTruthy()
  expect(
    await nav.findByText('Nenhuma tabela copiada. Escolha o que copiar na página da ligação.'),
  ).toBeTruthy()
  expect(nav.queryByRole('button', { name: /^Sankhya/ })).toBeNull()
})

async function currentGroups(path: string) {
  openData(server, {}, path)
  const nav = await tree()
  async function current(name: string) {
    return (await nav.findByRole('link', { name })).getAttribute('aria-current')
  }
  return [
    await current('Bronze 0'),
    await current('Prata'),
    await current('Ouro'),
    await current('Apps'),
  ]
}

test('a árvore: Bronze é o lugar atual na camada copiada e só nela', async () => {
  expect(await currentGroups(LIST)).toEqual(['page', null, null, null])
})

test('a árvore: Prata é o lugar atual em ?layer=treated', async () => {
  expect(await currentGroups(`${LIST}?layer=treated`)).toEqual([null, 'page', null, null])
})

test('a árvore: Ouro é o lugar atual em ?layer=business', async () => {
  expect(await currentGroups(`${LIST}?layer=business`)).toEqual([null, null, 'page', null])
})

test('a árvore: Apps é o lugar atual em ?layer=apps', async () => {
  expect(await currentGroups(`${LIST}?layer=apps`)).toEqual([null, null, null, 'page'])
})

test('a árvore: carregando, três esqueletos', async () => {
  let arrive: () => void = () => undefined
  const held = new Promise<void>((resolve) => {
    arrive = resolve
  })
  openData(server, {}, LIST)
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/connections`, async () => {
      await held
      return HttpResponse.json({ connectors: CATALOG, connections: [], mayManage: true })
    }),
  )
  const nav = await tree()
  const status = nav.getByRole('status')
  expect(status.textContent).toBe('Carregando')
  expect(document.querySelectorAll('nav [data-slot="skeleton"]')).toHaveLength(3)
  arrive()
  expect(await nav.findByText('Nenhum sistema ligado ainda')).toBeTruthy()
})

test('a árvore: a falha das conexões e Tentar de novo', async () => {
  let fail = true
  openData(server, { answer: () => (fail ? refusal('DATABASE_UNAVAILABLE') : undefined) }, LIST)
  const nav = await tree()
  const alert = await nav.findByRole('alert')
  expect(alert.textContent).toBe(
    'Não deu para ler o catálogo agora. Nada foi apagado. Tente de novo em instantes.',
  )
  fail = false
  fireEvent.click(nav.getByRole('button', { name: 'Tentar de novo' }))
  expect(
    await nav.findByText('Nenhuma tabela copiada. Escolha o que copiar na página da ligação.'),
  ).toBeTruthy()
})

test('a árvore: sem sistema, Bronze 0 e a frase', async () => {
  openData(server, { connections: [] }, LIST)
  const nav = await tree()
  expect(await nav.findByRole('link', { name: 'Bronze 0' })).toBeTruthy()
  expect(await nav.findByText('Nenhum sistema ligado ainda')).toBeTruthy()
})
