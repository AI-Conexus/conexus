import { AdminEntryView, listAdminEntries } from '@conexus/hub-api'
import { fireEvent, screen, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { PEDIDOS, refusal } from '../../platform/test-hub.tsx'
import { BRUNO, MATRIZ, openReads, readsHub } from './test-hub.tsx'

// Configurações, Registro de dados, aba **Administração**: only the owner (card of step C, C1.4).

const OPERATOR = 'person-central'
const bruno = { personId: BRUNO.personId, name: BRUNO.name }
const gone = { personId: 'person-gone', name: null }

function line(fields: object): AdminEntryView {
  return AdminEntryView.parse({
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    actor: { ...bruno, kind: 'MEMBER' },
    subject: null,
    entry: null,
    ...fields,
  })
}

function page(entries: AdminEntryView[], next: object = { kind: 'END' }) {
  return HttpResponse.json(listAdminEntries.success.body.parse({ entries, next }))
}

function rowTexts() {
  return within(screen.getByRole('table', { name: 'Administração' }))
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      Array.from(row.querySelectorAll('td'))
        .slice(1)
        .map((cell) => cell.textContent),
    )
}

const lines = [
  line({
    subject: gone,
    entry: { kind: 'MEMBER_REMOVED', subjectPersonId: gone.personId },
  }),
  line({
    actor: { personId: OPERATOR, name: null, kind: 'OPERATOR' },
    subject: bruno,
    entry: { kind: 'MEMBER_ROLE_CHANGED', subjectPersonId: bruno.personId, role: 'admin' },
  }),
  line({
    entry: { kind: 'PROJECT_CONNECTION_GRANTED', projectId: PEDIDOS.id, connectionId: MATRIZ },
  }),
  line({
    subject: bruno,
    entry: {
      kind: 'DATA_GRANT_SET',
      subjectPersonId: bruno.personId,
      to: { kind: 'PERSON', personId: bruno.personId },
      on: {
        kind: 'CONNECTION',
        connectionId: MATRIZ,
        access: { kind: 'READ' },
        previous: { kind: 'NONE' },
      },
    },
  }),
  line({
    entry: {
      kind: 'DATA_GRANT_SET',
      to: { kind: 'COMPANY' },
      on: {
        kind: 'LAKE',
        access: {
          current: { kind: 'LAYER' },
          tratado: { kind: 'NONE' },
          negocio: { kind: 'NONE' },
        },
        previous: {
          current: { kind: 'NONE' },
          tratado: { kind: 'NONE' },
          negocio: { kind: 'NONE' },
        },
      },
    },
  }),
  line({
    subject: bruno,
    entry: {
      kind: 'APP_REASSIGNED',
      subjectPersonId: bruno.personId,
      projectId: PEDIDOS.id,
      from: gone.personId,
    },
  }),
  line({
    subject: gone,
    entry: { kind: 'APP_PUBLISHER_LEFT', subjectPersonId: gone.personId, projectIds: [PEDIDOS.id] },
  }),
  line({ actor: { ...gone, kind: 'SELF' } }),
]

test('o Dono abre Administração pela aba e lê cada ato numa frase, com quem fez', async () => {
  const asked: string[] = []
  readsHub({
    as: 'owner',
    entries: (search) => {
      asked.push(search)
      return page(lines, { kind: 'MORE', page: 'cursor-2' })
    },
  })
  const { router } = openReads()
  fireEvent.click(await screen.findByRole('tab', { name: 'Administração' }))
  await screen.findByRole('table', { name: 'Administração' })
  expect(rowTexts()).toEqual([
    ['Bruno Reis', 'Tirou uma pessoa que saiu da empresa'],
    ['Conexus', 'Mudou o papel de Bruno Reis para Administrador'],
    ['Bruno Reis', `Liberou a conexão Matriz para ${PEDIDOS.name}`],
    ['Bruno Reis', 'Mudou o que Bruno Reis usa da conexão Matriz: lê'],
    ['Bruno Reis', 'Mudou os dados que a empresa toda lê'],
    ['Bruno Reis', `Passou o app de ${PEDIDOS.name} para Bruno Reis responder`],
    [
      'Bruno Reis',
      `Com a saída de uma pessoa que saiu, ficou sem quem responda o app de ${PEDIDOS.name}`,
    ],
    ['Pessoa que saiu', 'Registro de formato antigo.'],
  ])
  expect(router.state.location.search).toEqual({ tab: 'admin' })
  fireEvent.click(screen.getByRole('link', { name: 'Ver mais: Administração' }))
  await screen.findByRole('link', { name: 'Primeira página: Administração' })
  expect(asked.at(-1)).toBe('?page=cursor-2')
})

test('antes do primeiro ato a aba diz o que vai aparecer nela', async () => {
  readsHub({ as: 'owner' })
  openReads('?tab=admin')
  expect(
    await screen.findByText('Aqui aparece cada mudança de pessoas, acessos e publicações.'),
  ).toBeTruthy()
})

test('o registro que não se lê diz isso e deixa tentar de novo', async () => {
  readsHub({ as: 'owner', entries: () => refusal('DATABASE_UNAVAILABLE') })
  openReads('?tab=admin')
  expect(await screen.findByText('Não deu para ler o registro. Tente de novo.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
})

test('quem não é o Dono não vê a aba, e o endereço dela não existe', async () => {
  readsHub({ as: 'admin' })
  const { unmount } = openReads()
  expect(await screen.findByRole('heading', { name: 'Registro de dados' })).toBeTruthy()
  await screen.findByRole('combobox', { name: 'Pessoa' })
  expect(screen.queryByRole('tab')).toBeNull()
  unmount()
  for (const role of ['admin', 'developer', 'member']) {
    readsHub({ as: role })
    const view = openReads('?tab=admin')
    expect(await screen.findByText('Não encontramos o que você procurou.'), role).toBeTruthy()
    view.unmount()
  }
})
