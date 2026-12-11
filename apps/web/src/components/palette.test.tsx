import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DatabaseIcon, HouseIcon, UsersIcon } from 'lucide-react'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import type { PaletteGroup } from './palette.tsx'
import { Palette } from './palette.tsx'

// The palette as a piece (criterion 16): groups given as props, opened by a button of the test.

function groups(followed: (id: string) => void): PaletteGroup[] {
  // What a route's `Link` does when followed, recorded.
  function link(id: string) {
    return <button type="button" onClick={() => followed(id)} />
  }
  return [
    {
      id: 'places',
      heading: 'Ir para',
      entries: [
        { id: 'home', label: 'Início', icon: HouseIcon, link: link('home') },
        { id: 'data', label: 'Dados', icon: DatabaseIcon, link: link('data') },
      ],
    },
    {
      id: 'settings',
      heading: 'Configurações',
      entries: [
        {
          id: 'people',
          label: 'Pessoas',
          icon: UsersIcon,
          link: link('people'),
          keywords: ['convites'],
        },
      ],
    },
    { id: 'projects', heading: 'Projetos', entries: [] },
  ]
}

function Opener(props: { followed: (id: string) => void; changed: (open: boolean) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir a busca
      </button>
      <Palette
        open={open}
        onOpenChange={(next) => {
          props.changed(next)
          setOpen(next)
        }}
        groups={groups(props.followed)}
      />
    </>
  )
}

async function opened() {
  const followed = vi.fn()
  const changed = vi.fn()
  render(<Opener followed={followed} changed={changed} />)
  const opener = screen.getByRole('button', { name: 'Abrir a busca' })
  opener.focus()
  fireEvent.click(opener)
  const field = await screen.findByPlaceholderText('Buscar ou ir para…')
  return { opener, field, followed, changed }
}

function type(field: HTMLElement, words: string) {
  fireEvent.change(field, { target: { value: words } })
}

test('aberta, o campo tem o foco e os grupos com entradas aparecem, com os nomes (critério 16)', async () => {
  const { field } = await opened()
  await waitFor(() => expect(document.activeElement).toBe(field))
  expect(screen.getByRole('dialog', { name: 'Buscar' })).toBeTruthy()
  expect(screen.getByText('Ir para')).toBeTruthy()
  expect(screen.getByText('Configurações')).toBeTruthy()
  expect(screen.queryByText('Projetos')).toBeNull()
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
    'Início',
    'Dados',
    'Pessoas',
  ])
})

test('"pessoas" deixa Pessoas em primeiro, e Enter segue o link dela e fecha a busca (critério 16)', async () => {
  const { field, followed, changed } = await opened()
  type(field, 'pessoas')
  await waitFor(() =>
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Pessoas']),
  )
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(followed).toHaveBeenCalledWith('people')
  expect(changed).toHaveBeenLastCalledWith(false)
})

test('num grupo com outras entradas, só as que a busca acha ficam (critério 16)', async () => {
  const { field } = await opened()
  type(field, 'dados')
  await waitFor(() =>
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Dados']),
  )
})

test('a busca ignora acentos e caixa: "INICIO" acha Início (critério 16)', async () => {
  const { field } = await opened()
  type(field, 'INICIO')
  await waitFor(() =>
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Início']),
  )
})

test('as setas descem e Enter segue a entrada destacada; uma palavra-chave também acha (critério 16)', async () => {
  const { field, followed } = await opened()
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(followed).toHaveBeenCalledWith('data')
  cleanup()
  const second = await opened()
  type(second.field, 'convite')
  await waitFor(() =>
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Pessoas']),
  )
})

test('o ponteiro que passa por uma entrada e sai da lista deixa o destaque nela, e Enter a segue (critério 16)', async () => {
  const { field, followed } = await opened()
  const data = screen.getByRole('option', { name: 'Dados' })
  fireEvent.mouseMove(data)
  await waitFor(() => expect(data.hasAttribute('data-highlighted')).toBe(true))
  fireEvent.pointerLeave(data, { pointerType: 'mouse' })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(followed).toHaveBeenCalledWith('data')
})

test('Esc fecha a busca e devolve o foco a quem a abriu (critério 16)', async () => {
  const { field, opener, changed } = await opened()
  await waitFor(() => expect(document.activeElement).toBe(field))
  fireEvent.keyDown(field, { key: 'Escape' })
  expect(changed).toHaveBeenLastCalledWith(false)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(opener))
})

test('"zzz" diz "Nada encontrado." e não lista nada (critério 16)', async () => {
  const { field } = await opened()
  type(field, 'zzz')
  expect(await screen.findByText('Nada encontrado.')).toBeTruthy()
  expect(screen.queryAllByRole('option')).toEqual([])
})
