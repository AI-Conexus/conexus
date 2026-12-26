import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { LIST, lakeRun, lakeTable, openData, SANKHYA_FOLDER } from '../test-hub.tsx'

// Dados: a folder of a layer, empty or fallen, and its line in the layer's page.
const server = hubServer()

/** The main of Dados, once the frame with its tree is up and the opening screen is gone. */
async function page() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

test('a pasta vazia diz que está vazia e de onde se move uma tabela para cá', async () => {
  openData(
    server,
    { made: { silver: ['financeiro'] } },
    `${LIST}/catalog?layer=silver&folder=financeiro`,
  )
  const main = await page()
  expect(await main.findByText('Pasta vazia')).toBeTruthy()
  expect(
    main.getByText(
      'Mova uma tabela de Prata para cá. O nome dela passa a começar com financeiro__.',
    ),
  ).toBeTruthy()
  expect(main.getByRole('button', { name: 'Nova pasta' })).toBeTruthy()
  expect(main.queryByRole('table')).toBeNull()
  // With no table in the layer to bring, whoever may move is offered no button.
  expect(main.queryByRole('button', { name: 'Mover uma tabela para cá' })).toBeNull()
})

const DAY_AGO = new Date(Date.now() - 24 * 60 * 60_000).toISOString()

for (const [said, madeAt, line] of [
  ['criada hoje diz que ainda está vazia', new Date().toISOString(), 1],
  ['de ontem não diz nada', DAY_AGO, 0],
  ['sem hora guardada não diz nada', undefined, 0],
] as const) {
  test(`a pasta vazia ${said}, e a árvore mostra "Pasta vazia" debaixo dela`, async () => {
    openData(
      server,
      { made: { silver: ['financeiro'] }, ...(madeAt !== undefined && { madeAt }) },
      `${LIST}/catalog?layer=silver&folder=financeiro`,
    )
    const main = await page()
    await main.findByText('Pasta vazia')
    expect(main.queryAllByText('Criada hoje, ainda vazia.')).toHaveLength(line)
    const tree = within(screen.getByRole('navigation', { name: 'Dados' }))
    expect(await tree.findByText('Pasta vazia')).toBeTruthy()
  })
}

test('a pasta caída diz qual sistema caiu, quantas tabelas e Religar', async () => {
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: 'sankhya__notas',
    system: null,
  })
  openData(server, { tables: [lakeTable({ lastRun })] }, SANKHYA_FOLDER)
  const main = await page()
  const notice = await main.findByRole('alert')
  expect(notice.textContent).toBe('1 tabela caiu.')
  expect(main.getByRole('link', { name: 'Copiar de novo' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/data/sources/matriz`,
  )
  expect(
    main.getByText(/^Pasta da fonte Sankhya: a cópia escreve aqui como/).textContent,
  ).toContain('bronze.sankhya__tabela')
})

test('uma linha de pasta tem as suas células: o nome, a descrição vazia e a contagem', async () => {
  openData(server, { tables: [lakeTable()] }, `${LIST}/catalog?layer=bronze`)
  const main = await page()
  const row = (await main.findByRole('link', { name: 'Sankhya' })).closest('tr')
  const cells = [...(row?.querySelectorAll('td') ?? [])].map((cell) => cell.textContent)
  expect(cells).toEqual(['Sankhya', '', '1 tabela', ''])
})
