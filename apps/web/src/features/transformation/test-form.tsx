import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect } from 'vitest'
import { pickOption } from '../../platform/test-hub-access.tsx'
import { bound, LIST, listOf, MODEL_ID, modelOf, venda } from './test-hub.tsx'
import { accepted, notNull } from './test-tests.ts'

// The Testes section of a proposal's form, as the screen tests drive it.
export type Page = ReturnType<typeof within>

export async function openForm(label = 'Novo tratamento') {
  fireEvent.click(await screen.findByRole('button', { name: label }))
  return within(await screen.findByRole('dialog', { name: label }))
}

export function type(page: Page, label: string, value: string) {
  fireEvent.change(page.getByRole('textbox', { name: label }), { target: { value } })
}

export async function choose(page: Page, label: string, option: string) {
  await pickOption(label, option, page)
  await waitFor(() => expect(page.getByLabelText(label).textContent).toContain(option))
}

export function save(form: Page) {
  fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
}

export function withTests(tests = [notNull('nunota'), accepted('tipmov', ['V', 'P'], 'teste_2')]) {
  const active = bound({ tests })
  return {
    path: `${LIST}/treatments/venda`,
    view: {
      list: listOf({ tables: [venda({ active })] }),
      models: { [MODEL_ID]: modelOf({ versions: [active] }) },
    },
  }
}
