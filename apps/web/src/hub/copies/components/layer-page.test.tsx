import { ConnectionId, TreatedTables } from '@conexus/hub-api'
import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { connection, LIST, lakeRun, lakeTable, openData, SANKHYA_FOLDER } from '../test-hub.tsx'

// Dados: the systems of the connections, the empty sentence, the layers in the address.
const server = hubServer()

/** The main of Dados, once the frame with its tree is up and the opening screen is gone. */
async function page() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

const LOJA = connection({
  id: ConnectionId.parse('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  connector: 'mercado-livre',
  name: 'Loja A',
})

test('Dados sem cópias: cada sistema com a frase da matriz, sem lista nem página de uma cópia (critério 73)', async () => {
  const asked: string[] = []
  server.events.on('request:start', ({ request }) => {
    if (request.url.includes('/copies')) asked.push(request.url)
  })
  openData(
    server,
    { connections: [connection(), connection({ ...LOJA, connector: 'sankhya' })] },
    `${LIST}/catalog?layer=bronze`,
  )
  const main = await page()
  expect(
    await main.findByText('Nenhuma tabela copiada. Escolha o que copiar na página da ligação.'),
  ).toBeTruthy()
  const body = main.getByRole('heading', { level: 1, name: 'Bronze' }).closest('.max-w-page')
  if (!(body instanceof HTMLElement)) throw new Error('the page under the title')
  expect(body.textContent).toContain(
    'Como chega de cada sistema. Uma pasta por fonte; a cópia escreve aqui.',
  )
  expect(within(body).queryAllByRole('button')).toEqual([])
  expect(screen.getByRole('navigation', { name: 'Dados' })).toBeTruthy()
  expect(asked).toEqual([])
})

test('Dados: nenhum sistema ligado', async () => {
  openData(server, { connections: [] }, `${LIST}/catalog?layer=bronze`)
  const main = await page()
  expect(await main.findByText('Nenhum sistema ligado ainda')).toBeTruthy()
  expect(
    screen.getByText(
      'Ligue um sistema da empresa, como o Sankhya, e as tabelas copiadas dele aparecem aqui.',
    ),
  ).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Ligar um sistema' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/integrations`,
  )
})

test('Dados: uma ligação que pede reconexão e tem tabela no lago segue mostrando as tabelas dela', async () => {
  openData(
    server,
    { connections: [connection({ state: 'NEEDS_REAUTH' })], tables: [lakeTable()] },
    SANKHYA_FOLDER,
  )
  const main = await page()
  expect(await main.findByRole('link', { name: /Notas e pedidos/ })).toBeTruthy()
  const nav = within(screen.getByRole('navigation', { name: 'Dados' }))
  expect(await nav.findByRole('link', { name: /^Bronze.*1$/ })).toBeTruthy()
})

test('Dados: uma conexão que não está ativa e sem tabela não vira sistema', async () => {
  openData(
    server,
    { connections: [connection({ state: 'NEEDS_REAUTH' })] },
    `${LIST}/catalog?layer=bronze`,
  )
  const main = await page()
  expect(await main.findByText('Nenhum sistema ligado ainda')).toBeTruthy()
  expect(main.queryByText(/Nenhuma tabela copiada/)).toBeNull()
})

test('Dados: a falha da leitura das conexões tem Tentar de novo', async () => {
  let fail = true
  openData(
    server,
    { answer: () => (fail ? refusal('DATABASE_UNAVAILABLE') : undefined) },
    `${LIST}/catalog?layer=bronze`,
  )
  const main = await page()
  const retry = await main.findByRole('button', { name: 'Tentar de novo' })
  expect(
    main.getByText(
      'Não deu para ler o catálogo agora. Nada foi apagado. Tente de novo em instantes.',
    ),
  ).toBeTruthy()
  fail = false
  fireEvent.click(retry)
  expect(
    await main.findByText('Nenhuma tabela copiada. Escolha o que copiar na página da ligação.'),
  ).toBeTruthy()
})

test.each([['member'], ['developer']])(
  'Dados: %s com acesso a uma tabela a vê na página e contada na árvore, sem o que é de quem gerencia',
  async (role) => {
    openData(
      server,
      {
        connections: [connection(), connection({ ...LOJA, connector: 'sankhya' })],
        tables: [lakeTable()],
      },
      SANKHYA_FOLDER,
      role,
    )
    const main = await page()
    expect(await main.findByRole('link', { name: 'Notas e pedidos' })).toBeTruthy()
    expect(main.queryByText(/Loja A/)).toBeNull()
    expect(main.queryByText(/Escolha o que copiar/)).toBeNull()
    expect(main.queryByText(/Seu papel ainda não lê/)).toBeNull()
    const body = main.getByRole('heading', { name: 'Sankhya' }).closest('.max-w-page')
    if (!(body instanceof HTMLElement)) throw new Error('the page of the folder')
    const buttons = within(body).queryAllByRole('button')
    expect(buttons.map((one) => [one.textContent, one.hasAttribute('disabled')])).toEqual([
      ['Acessos', true],
    ])
    const nav = within(screen.getByRole('navigation', { name: 'Dados' }))
    expect(await nav.findByRole('link', { name: /^Bronze.*1$/ })).toBeTruthy()
    expect(nav.queryByText(/Seu papel ainda não lê/)).toBeNull()
  },
)

test.each([
  ['com uma ligação', [connection()]],
  ['sem ligação', []],
])('Dados: o membro sem tabela, %s, vê a frase do papel e nada para ligar', async (_, held) => {
  openData(server, { connections: held }, `${LIST}/catalog?layer=bronze`, 'member')
  const main = await page()
  expect(
    await main.findByText(
      'Seu papel ainda não lê nenhuma tabela. Peça a quem administra a empresa.',
    ),
  ).toBeTruthy()
  expect(main.queryByText(/Matriz|Nenhum sistema ligado/)).toBeNull()
  expect(main.queryByRole('link', { name: 'Ligar um sistema' })).toBeNull()
  const nav = within(screen.getByRole('navigation', { name: 'Dados' }))
  expect(await nav.findByRole('link', { name: /^Bronze.*0$/ })).toBeTruthy()
})

test('Dados: a rodada que parou em outra tabela diz que falhou, sem o nome nem a resposta dela', async () => {
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_REFUSED',
    failedTable: null,
    system: null,
    hiddenTable: true,
    changedColumn: null,
  })
  openData(server, { tables: [lakeTable({ lastRun })] }, SANKHYA_FOLDER, 'member')
  const main = await page()
  const row = (await main.findByRole('link', { name: 'Notas e pedidos' })).closest('tr')
  expect(row?.textContent).toContain('Caiu às')
  expect(row?.textContent).not.toContain('Sankhya recusou')
})

test('Dados: a falha da leitura das tabelas do membro tem Tentar de novo, na página e na árvore', async () => {
  let fail = true
  openData(
    server,
    {
      tables: [lakeTable()],
      lakeAnswer: () => (fail ? refusal('DATABASE_UNAVAILABLE') : undefined),
    },
    SANKHYA_FOLDER,
    'member',
  )
  const main = await page()
  const retry = await main.findByRole('button', { name: 'Tentar de novo' })
  const nav = within(screen.getByRole('navigation', { name: 'Dados' }))
  expect(await nav.findByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
  expect(screen.queryByText(/Seu papel ainda não lê/)).toBeNull()
  fail = false
  fireEvent.click(retry)
  expect(await main.findByRole('link', { name: 'Notas e pedidos' })).toBeTruthy()
  expect(await nav.findByRole('link', { name: /^Bronze.*1$/ })).toBeTruthy()
})

test('Dados: o grupo Ouro abre a camada Ouro, sem o aviso dos conceitos', async () => {
  openData(server, {}, `${LIST}/catalog?layer=bronze`)
  const nav = within(await screen.findByRole('navigation', { name: 'Dados' }))
  fireEvent.click(await nav.findByRole('link', { name: /^Ouro/ }))
  const main = await page()
  expect(await main.findByText('Nenhum tratamento ainda')).toBeTruthy()
  expect(screen.queryByText(/Nenhum conceito aprovado/)).toBeNull()
  expect(screen.queryByText(/Um conceito é o significado/)).toBeNull()
})

test.each([['owner'], ['admin']])(
  'Dados: %s vê Bronze, Prata e Ouro, e abre cada camada',
  async (role) => {
    openData(server, {}, `${LIST}/catalog?layer=bronze`, role)
    const nav = within(await screen.findByRole('navigation', { name: 'Dados' }))
    expect(await nav.findByRole('link', { name: /^Bronze.*0$/ })).toBeTruthy()
    fireEvent.click(nav.getByRole('link', { name: /^Prata/ }))
    expect(
      await (await page()).findByText(/^Nenhuma tabela tratada\. As tabelas de um sistema/),
    ).toBeTruthy()
    fireEvent.click(nav.getByRole('link', { name: /^Ouro/ }))
    expect(await (await page()).findByText('Nenhum tratamento ainda')).toBeTruthy()
    expect((await page()).queryByText(/^Seu papel ainda não lê/)).toBeNull()
  },
)

test.each([
  ['silver', 'Prata'],
  ['gold', 'Ouro'],
])('Dados: outro papel vê em %s a frase do papel, sem pedir os tratamentos', async (layer) => {
  const asked: string[] = []
  server.events.on('request:start', ({ request }) => {
    if (request.url.includes('/data/treated')) asked.push(request.url)
  })
  openData(server, {}, `${LIST}/catalog?layer=${layer}`, 'member')
  const main = await page()
  expect(
    await main.findByText(
      'Seu papel ainda não lê nenhuma tabela. Peça a quem administra a empresa.',
    ),
  ).toBeTruthy()
  expect(asked).toEqual([])
})

test('Dados: com o lago numa receita anterior, Prata diz para apagar e criar de novo na Central', async () => {
  openData(
    server,
    { treated: TreatedTables.parse({ lake: 'OUTDATED', lastRun: null, tables: [] }) },
    `${LIST}/catalog?layer=silver`,
  )
  const main = await page()
  expect(await main.findByText('Apague e crie o lake de novo na Central para tratar')).toBeTruthy()
  expect(main.queryByText(/^Nenhuma tabela tratada/)).toBeNull()
})

test('Dados: a camada fica no endereço', async () => {
  openData(
    server,
    {
      appTables: () => ({
        apps: [
          {
            project: { id: 'a'.repeat(32), name: 'Arquivo' },
            tables: { kind: 'COUNTED', count: 2 },
          },
        ],
      }),
    },
    `${LIST}/catalog?layer=apps`,
  )
  const nav = within(await screen.findByRole('navigation', { name: 'Dados' }))
  expect((await nav.findByRole('link', { name: 'Apps 2' })).getAttribute('aria-current')).toBe(
    'page',
  )
  expect(await (await page()).findByText(/^O que cada app guarda/)).toBeTruthy()
  expect(nav.getByRole('link', { name: /^Ouro/ }).getAttribute('aria-current')).toBeNull()
})

test('Dados: sem nenhum sistema ligado não manda escolher o que copiar', async () => {
  openData(server, { connections: [] }, `${LIST}/catalog?layer=bronze`)
  const main = await page()
  expect(await main.findByText('Nenhum sistema ligado ainda')).toBeTruthy()
  expect(main.queryByText(/Escolha o que copiar/)).toBeNull()
})

test.each([
  ['bronze', 'Bronze', 'Como chega de cada sistema. Uma pasta por fonte; a cópia escreve aqui.'],
  ['silver', 'Prata', 'Limpo e junto. Cada tabela é a saída de um tratamento.'],
  ['gold', 'Ouro', 'Pronto para o negócio: o que agentes e apps mais leem.'],
])('Dados %s: cada camada diz o nome e a frase, sem o nome no SQL', async (layer, name, lead) => {
  openData(server, {}, `${LIST}/catalog?layer=${layer}`)
  const main = await page()
  expect(await main.findByRole('heading', { level: 1, name })).toBeTruthy()
  expect(main.getByText(lead)).toBeTruthy()
  expect(main.queryByText(/No SQL/)).toBeNull()
})

test('Dados: o cabeçalho da camada fica para quem não lê nenhuma tabela dela', async () => {
  openData(server, {}, `${LIST}/catalog?layer=gold`, 'member')
  const main = await page()
  expect(await main.findByRole('heading', { level: 1, name: 'Ouro' })).toBeTruthy()
  const nav = within(screen.getByRole('navigation', { name: 'Dados' }))
  expect(nav.queryByRole('link', { name: /Copiado|Tratado|Negócio/ })).toBeNull()
})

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
})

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
  expect(main.getByRole('link', { name: 'Religar' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/integrations/matriz`,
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

test('Dados: Apps fica com a própria introdução, sem nome no SQL', async () => {
  openData(server, {}, `${LIST}/catalog?layer=apps`)
  const main = await page()
  expect(await main.findByText(/^O que cada app guarda/)).toBeTruthy()
  expect(main.queryByText(/No SQL/)).toBeNull()
})
