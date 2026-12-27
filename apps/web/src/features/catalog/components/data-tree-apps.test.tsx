import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { LIST, openData } from '../test-hub.tsx'

// The Apps line of the tree of Dados: what it counts and what it opens.
const server = hubServer()

async function tree() {
  return within(await screen.findByRole('navigation', { name: 'Dados' }))
}

test('a árvore: sem app nenhum, Apps diz 0 apagado, sem seta nem linha vazia', async () => {
  openData(server, { appTables: () => ({ apps: [] }) }, `${LIST}/catalog`)
  const nav = await tree()
  const apps = await nav.findByRole('link', { name: 'Apps 0' })
  expect(apps.getAttribute('aria-disabled')).toBe('true')
  expect(apps.getAttribute('href')).toBeNull()
  expect(nav.queryByRole('button', { name: 'Abrir ou fechar Apps' })).toBeNull()
})

test('a árvore: com apps, Apps conta as tabelas e a seta abre os apps, como uma camada', async () => {
  openData(
    server,
    {
      appTables: () => ({
        apps: [
          {
            project: { id: 'a'.repeat(32), name: 'Arquivo' },
            tables: { kind: 'COUNTED', count: 3 },
          },
        ],
      }),
    },
    `${LIST}/catalog`,
  )
  const nav = await tree()
  const apps = await nav.findByRole('link', { name: 'Apps 3' })
  expect(apps.getAttribute('href')).toBe(`${LIST}/catalog?layer=apps`)
  const arrow = nav.getByRole('button', { name: 'Abrir ou fechar Apps' })
  expect(arrow.getAttribute('aria-expanded')).toBe('false')
  expect(nav.queryByRole('link', { name: /Arquivo/ })).toBeNull()
  fireEvent.click(arrow)
  const app = await nav.findByRole('link', { name: /Arquivo/ })
  expect(app.getAttribute('href')).toContain(`/projects/${'a'.repeat(32)}/data`)
})

test('a árvore: com um app que não respondeu, Apps não diz contagem nenhuma', async () => {
  openData(
    server,
    {
      appTables: () => ({
        apps: [
          { project: { id: 'a'.repeat(32), name: 'Arquivo' }, tables: { kind: 'UNAVAILABLE' } },
        ],
      }),
    },
    `${LIST}/catalog`,
  )
  const nav = await tree()
  await nav.findByRole('button', { name: 'Abrir ou fechar Apps' })
  expect(nav.getByRole('link', { name: /^Apps/ }).textContent).toBe('Apps ')
})
