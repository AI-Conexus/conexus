import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { openData } from '../test-hub.tsx'

const server = hubServer()
const HOME = `/${COMPANY.nickname}/data`

/** The panel's lines in document order: each group's title and each place, planned ones included. */
function linesOf(panel: HTMLElement) {
  return [
    ...panel.querySelectorAll<HTMLElement>(
      '[data-slot=sidebar-group-label], [data-slot=sidebar-menu-item], [data-slot=panel-search]',
    ),
  ].map((line) => line.textContent?.trim())
}

async function panel(role: string, path = HOME) {
  const history = openData(server, {}, path, role)
  const navigation = await screen.findByRole('navigation', { name: 'Dados' })
  await within(navigation).findByRole('link', { name: 'Visão geral' })
  return { navigation, history }
}

test('o painel de Dados: a cabeça, Visão geral e os quatro blocos na ordem do protótipo (critério 3)', async () => {
  const { navigation } = await panel('owner')
  expect(linesOf(navigation)).toEqual([
    'Nova conversa',
    'Buscar ou ir para…Ctrl K',
    'Visão geral',
    'Trazer',
    'Fontes',
    'Execuções',
    'Explorar',
    'Catálogo',
    'Consultas',
    'Conhecimento',
    'Transformar',
    'Tratamentos',
    'Linhagem',
    'Governar',
    'Registro de leituras',
    'Permissões',
  ])
})

test('um lugar planejado fica no seu lugar, apagado e inerte: sem endereço, fora do Tab, sem "em breve" (critério 4)', async () => {
  const { navigation, history } = await panel('owner')
  const before = history.location.href
  for (const name of ['Nova conversa', 'Fontes', 'Execuções', 'Conhecimento', 'Linhagem']) {
    const line = within(navigation).getByRole('link', { name })
    expect(line.getAttribute('aria-disabled'), name).toBe('true')
    expect(line.hasAttribute('href'), name).toBe(false)
    expect(line.tabIndex, name).toBe(-1)
    fireEvent.click(line)
  }
  await waitFor(() => expect(history.location.href).toBe(before))
  expect(navigation.textContent).not.toMatch(/em breve/i)
})

test('o campo do painel abre a mesma busca de Ctrl K (critério 5)', async () => {
  const { navigation } = await panel('owner')
  fireEvent.click(within(navigation).getByRole('button', { name: /Buscar ou ir para…/ }))
  const field = await screen.findByPlaceholderText('Buscar ou ir para…')
  await waitFor(() => expect(document.activeElement).toBe(field))
})

test('Governar leva ao Registro de leituras e às Permissões de Configurações, e some para quem não pode (critério 6)', async () => {
  const { navigation } = await panel('owner')
  function place(name: string) {
    return within(navigation).getByRole('link', { name })
  }
  expect(place('Registro de leituras').getAttribute('href')).toBe(
    `/${COMPANY.nickname}/settings/data-reads`,
  )
  expect(place('Permissões').getAttribute('href')).toBe(`/${COMPANY.nickname}/settings/access`)
  cleanup()
  const member = await panel('developer')
  expect(within(member.navigation).queryByRole('group', { name: 'Governar' })).toBeNull()
  expect(linesOf(member.navigation)).not.toContain('Tratamentos')
})

test('o título do bloco aberto se acende, e só ele (critério 7)', async () => {
  const { navigation } = await panel('owner', `${HOME}/treatments`)
  const lit = [...navigation.querySelectorAll('[data-slot=sidebar-group-label][data-current]')]
  expect(lit.map((label) => label.textContent)).toEqual(['Transformar'])
  expect(
    within(navigation).getByRole('link', { name: 'Tratamentos' }).getAttribute('aria-current'),
  ).toBe('page')
})
