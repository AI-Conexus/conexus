// Defect: an edit sends parts nobody touched, or forgets what its author saw, and so writes over
// another person's change (card #2350).
import { defineOperation, edit, setLakeCopy, setOf } from '@conexus/contracts'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, expectTypeOf, test, vi } from 'vitest'
import { z } from 'zod'
import type { EditVariables } from './hub.ts'
import { HubFailure, hubMutation } from './hub.ts'
import { useEdit } from './use-edit.ts'

// Shaped as an access write: who is written is named in the body, beside the parts.
const setAccess = defineOperation({
  id: 'setLakeAccess',
  summary: 'An edit with an address in its body.',
  method: 'PUT',
  path: '/api/companies/{companyId}/data-grants/lake',
  bodyLimit: 1024,
  ...edit(z.object({ level: z.string(), layers: setOf(z.string(), (layer) => layer) }), {
    params: z.object({ companyId: z.string() }),
    address: { to: z.string() },
  }),
  success: { status: 204 },
  failures: ['WRITE_STALE'],
})

type Now = { level: string; layers: string[] }
type Variables = EditVariables<typeof setAccess>

const place = { params: { companyId: 'c' }, body: { to: 'bia' } }
const opened: Now = { level: 'READ', layers: ['bronze', 'gold'] }

async function taken() {
  // The Hub took it.
}

function mount(write: (variables: Variables) => Promise<void> = taken) {
  const client = new QueryClient()
  const mutationFn = vi.fn(write)
  const options = { mutationKey: ['setLakeAccess'], mutationFn }
  const hook = renderHook((now: Now) => useEdit(setAccess, options, place, now), {
    initialProps: opened,
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })
  function bodies() {
    return mutationFn.mock.calls.map(([variables]) => variables.body)
  }
  function current() {
    return hook.result.current
  }
  return { ...hook, bodies, edit: current }
}

async function stale(): Promise<void> {
  throw new HubFailure('WRITE_STALE', { outcomeUnknown: false })
}

test('save manda só as partes tocadas, com o visto e o endereço; sem nada tocado não manda', async () => {
  const on = mount()
  expect(await act(() => on.edit().save())).toBe(false)
  act(() => on.edit().set('level', 'WRITE'))
  expect(on.edit().value).toEqual({ ...opened, level: 'WRITE' })
  expect(await act(() => on.edit().save())).toBe(true)
  expect(on.bodies()).toEqual([{ to: 'bia', from: { level: 'READ' }, set: { level: 'WRITE' } }])
  expect(on.edit().dirty).toBe(false)
})

test('voltar ao visto, ou trocar só a ordem de uma lista sem ordem, não é mudança', () => {
  const on = mount()
  act(() => on.edit().set('level', 'WRITE'))
  act(() => on.edit().set('level', 'READ'))
  act(() => on.edit().set('layers', ['gold', 'bronze']))
  expect(on.edit().dirty).toBe(false)
})

test('uma releitura não muda o visto nem apaga o escolhido', async () => {
  const on = mount()
  act(() => on.edit().set('level', 'WRITE'))
  on.rerender({ ...opened, level: 'NONE' })
  act(() => on.edit().set('level', 'ADMIN'))
  expect(on.edit().value.level).toBe('ADMIN')
  await act(() => on.edit().save())
  expect(on.bodies()[0]).toMatchObject({ from: { level: 'READ' }, set: { level: 'ADMIN' } })
})

test('recusada: o escolhido fica e `changed` liga; reopen descarta só o que outra pessoa mudou', async () => {
  const on = mount(stale)
  act(() => {
    on.edit().set('level', 'WRITE')
    on.edit().set('layers', ['silver'])
  })
  expect(await act(() => on.edit().save())).toBe(false)
  await waitFor(() => expect(on.edit().changed).toBe(true))
  expect(on.edit().value).toEqual({ level: 'WRITE', layers: ['silver'] })

  on.rerender({ ...opened, level: 'NONE' })
  act(() => on.edit().reopen())
  await waitFor(() => expect(on.edit().changed).toBe(false))
  expect(on.edit().value).toEqual({ level: 'NONE', layers: ['silver'] })
})

test('outra falha sobe para a tela', async () => {
  const on = mount(async () => {
    throw new HubFailure('INTERNAL_UNEXPECTED', {})
  })
  act(() => on.edit().set('level', 'WRITE'))
  await act(() => expect(on.edit().save()).rejects.toThrow())
  expect(on.edit().value.level).toBe('WRITE')
})

test('o que muda durante o envio fica, com o enviado como visto', async () => {
  const held = Promise.withResolvers<void>()
  const on = mount(() => held.promise)
  act(() => on.edit().set('level', 'WRITE'))
  let saving: Promise<boolean> = Promise.resolve(false)
  act(() => {
    saving = on.edit().save()
  })
  await waitFor(() => expect(on.bodies()).toHaveLength(1))
  act(() => on.edit().set('level', 'ADMIN'))
  await act(async () => {
    held.resolve()
    await saving
  })
  expect(on.edit().value.level).toBe('ADMIN')
  expect(on.edit().seen('level')).toBe('WRITE')
})

test('pick grava uma parte no clique; recusado, volta a mostrar o que vale', async () => {
  const on = mount(stale)
  act(() => on.edit().set('layers', ['silver']))
  expect(await act(() => on.edit().pick('level', 'WRITE'))).toBe(false)
  expect(on.bodies()).toEqual([{ to: 'bia', from: { level: 'READ' }, set: { level: 'WRITE' } }])
  expect(on.edit().value).toEqual({ level: 'READ', layers: ['silver'] })
  await waitFor(() => expect(on.edit().changed).toBe(true))
})

test('clear esquece o escolhido e a recusa', async () => {
  const on = mount(stale)
  act(() => on.edit().set('level', 'WRITE'))
  await act(() => on.edit().save())
  await waitFor(() => expect(on.edit().changed).toBe(true))
  act(() => on.edit().clear())
  expect(on.edit().dirty).toBe(false)
  await waitFor(() => expect(on.edit().changed).toBe(false))
})

test('só o `useEdit` faz o corpo de uma edição', () => {
  const send = hubMutation(setLakeCopy)
  // A type assertion: `tsc` fails if a body no `useEdit` made is taken.
  expectTypeOf<{ from: object; set: object }>().not.toExtend<
    Parameters<typeof send.mutationFn>[0]['body']
  >()
  expect(send.mutationKey).toEqual(['setLakeCopy'])
})
