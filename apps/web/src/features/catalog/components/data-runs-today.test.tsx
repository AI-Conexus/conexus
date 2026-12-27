import type { DataRun } from '@conexus/contracts'
import { cleanup, screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { dayOfRuns, FELL, ran, treated } from '../../runs/test-runs.ts'
import { openData } from '../test-hub.tsx'

const server = hubServer()
const HOME = `/${COMPANY.nickname}/data`

function open() {
  return openData(server, {}, HOME, 'owner')
}

async function page() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

function today(...runs: DataRun[]) {
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data-runs`, () => HttpResponse.json(dayOfRuns(runs))),
  )
}

test('execuções hoje: a Visão geral conta as de hoje, diz quantas falharam e leva a Execuções', async () => {
  today(ran(), ran(), treated())
  open()
  const main = await page()
  const line = await main.findByRole('link', { name: /execuções hoje/ })
  expect(line.textContent).toContain('3 execuções hoje·nenhuma falhou')
  expect(line.getAttribute('href')).toBe(`${HOME}/runs`)
})

test('execuções hoje: com falha, a linha diz quantas falharam', async () => {
  today(ran(), ran(FELL))
  open()
  const main = await page()
  const line = await main.findByRole('link', { name: /execuções hoje/ })
  expect(line.textContent).toContain('2 execuções hoje·1 falhou')
})

test('o sinal de Execuções: o item diz "<n> falhou" só quando hoje falhou', async () => {
  today(ran(), ran(FELL))
  open()
  const panel = within(await screen.findByRole('navigation', { name: 'Dados' }))
  expect(await panel.findByRole('link', { name: /Execuções.*1 falhou/ })).toBeTruthy()
  cleanup()

  today(ran())
  open()
  await (await page()).findByRole('link', { name: /execu(ção|ções) hoje/ })
  expect(screen.queryByText(/\d+ falhou/)).toBeNull()
})

test('execuções que não deu para ler não somem do painel nem do que mudou hoje', async () => {
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data-runs`, () =>
      HttpResponse.json({}, { status: 500 }),
    ),
  )
  open()
  const panel = within(await screen.findByRole('navigation', { name: 'Dados' }))
  expect(
    await panel.findByRole('link', { name: /Execuções.*Não deu para ler/ }, { timeout: 10_000 }),
  ).toBeTruthy()
  cleanup()

  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data-runs`, () =>
      HttpResponse.json({}, { status: 500 }),
    ),
  )
  openData(server, {}, `${HOME}/catalog`, 'owner')
  const changed = within(
    await screen.findByRole('region', { name: 'O que mudou hoje' }, { timeout: 10_000 }),
  )
  expect(changed.getByRole('button', { name: /Tentar de novo/ })).toBeTruthy()
})
