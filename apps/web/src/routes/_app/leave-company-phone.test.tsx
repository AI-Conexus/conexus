import { getCompany, listCompanies, listProjects } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { Conexus, createConexus } from '../../main.tsx'
import { ANA, COMPANY } from '../../platform/fixtures.ts'
import { companyRead, homeHub, hubServer, memberView, refusal } from '../../platform/test-hub.tsx'
import { mayOf } from '../../platform/test-may.ts'

const server = hubServer()
const GREETING = /^(Bom dia|Boa tarde|Boa noite)/
const NEXT = { id: 'b'.repeat(32), name: 'Outra Empresa', nickname: 'outra-empresa' }

afterEach(() => vi.restoreAllMocks())

/** A 390 px wide screen, as `matchMedia` answers it: jsdom lays nothing out. */
function phone() {
  vi.spyOn(globalThis, 'matchMedia').mockImplementation((media: string) =>
    Object.assign(new EventTarget(), {
      matches: 390 <= Number(/max-width: (\d+)px/.exec(media)?.[1] ?? Number.NEGATIVE_INFINITY),
      media,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    }),
  )
}

/** Ana in two companies; the one she leaves stops being listed and stops answering. */
function hub() {
  let mine = [COMPANY, NEXT]
  server.use(
    http.get('*/api/companies', () =>
      HttpResponse.json(
        listCompanies.success.body.parse({
          companies: mine.map(({ id, name }) => ({ company: { id, name }, role: 'member' })),
          mayOperate: false,
          next: { kind: 'END' },
        }),
      ),
    ),
    http.get(`*/api/companies/${COMPANY.id}`, () =>
      mine.includes(COMPANY) ? undefined : refusal('NOT_FOUND'),
    ),
    ...homeHub({ signedIn: true }),
    ...companyRead({
      role: 'member',
      members: [memberView({ ...ANA, personId: ANA.id, role: 'member', mayRemove: true })],
    }),
    http.get(`*/api/companies/${NEXT.id}`, () =>
      HttpResponse.json(
        getCompany.success.body.parse({
          company: { ...COMPANY, ...NEXT },
          role: 'member',
          mayInviteAs: [],
          may: mayOf('member'),
        }),
      ),
    ),
    http.get('*/api/companies/:companyId/projects', () =>
      HttpResponse.json(
        listProjects.success.body.parse({
          projects: [],
          next: { kind: 'END' },
          databaseReady: true,
        }),
      ),
    ),
    http.post('*/api/auth/organization/leave', () => {
      mine = [NEXT]
      return HttpResponse.json({ id: 'member' })
    }),
  )
}

test('no celular a 390 px, "Sair da empresa" abre a empresa seguinte, não a que a pessoa deixou (web W12)', async () => {
  phone()
  hub()
  const conexus = createConexus(createMemoryHistory({ initialEntries: ['/'] }))
  const { router } = conexus
  render(<Conexus conexus={conexus} />)
  await screen.findByRole('heading', { name: GREETING })
  expect(router.state.location.pathname).toBe(`/${COMPANY.nickname}`)
  await router.navigate({ href: `/${COMPANY.nickname}/settings/people` })

  fireEvent.click(await screen.findByRole('button', { name: 'Sair da empresa' }))
  const dialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Sair da empresa' }))

  await waitFor(() => expect(router.state.location.pathname).not.toMatch(/settings/))
  await waitFor(() => expect(router.state.status).toBe('idle'))
  expect(router.state.location.pathname).toBe(`/${NEXT.nickname}`)
  expect(await screen.findByRole('heading', { name: GREETING })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Não encontramos o que você procurou.' })).toBeNull()
})
