import { ConnectionId, TreatedTables } from '@conexus/hub-api'
import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { notas, venda } from '../../treatment/test-hub.tsx'
import {
  connection,
  LIST,
  lakeRun,
  lakeTable,
  openData,
  SANKHYA_FOLDER,
  treatedOf,
} from '../test-hub.tsx'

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
  expect(body.textContent).toContain('O dado como chegou de cada sistema, uma linha por registro.')
  expect(body.textContent).toContain('No SQL: bronze')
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
  expect(
    within(screen.getByRole('navigation', { name: 'Dados' })).getByText('1 tabela no lake'),
  ).toBeTruthy()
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
    expect(nav.getByText('1 tabela no lake')).toBeTruthy()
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
  expect(await nav.findByText('Seu papel ainda não lê nenhuma tabela.')).toBeTruthy()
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
  expect(await nav.findByText('1 tabela no lake')).toBeTruthy()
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
  openData(server, {}, `${LIST}/catalog?layer=apps`)
  const nav = within(await screen.findByRole('navigation', { name: 'Dados' }))
  expect((await nav.findByRole('link', { name: 'Apps' })).getAttribute('aria-current')).toBe('page')
  expect(await (await page()).findByText(/^As tabelas que cada app guarda/)).toBeTruthy()
  expect(nav.getByRole('link', { name: /^Ouro/ }).getAttribute('aria-current')).toBeNull()
})

test('Dados: sem nenhum sistema ligado não manda escolher o que copiar', async () => {
  openData(server, { connections: [] }, `${LIST}/catalog?layer=bronze`)
  const main = await page()
  expect(await main.findByText('Nenhum sistema ligado ainda')).toBeTruthy()
  expect(main.queryByText(/Escolha o que copiar/)).toBeNull()
})

test.each([
  [
    '?layer=bronze',
    'Bronze',
    'O dado como chegou de cada sistema, uma linha por registro.',
    'bronze',
  ],
  ['?layer=silver', 'Prata', 'O dado limpo e conferido, tabela por tabela.', 'silver'],
  ['?layer=gold', 'Ouro', 'Pronto para o negócio: as tabelas dos tratamentos aprovados.', 'gold'],
])('Dados%s: cada camada diz o nome, a frase e o nome no SQL', async (search, name, lead, area) => {
  openData(server, {}, `${LIST}/catalog${search}`)
  const main = await page()
  expect(await main.findByRole('heading', { level: 1, name })).toBeTruthy()
  expect(main.getByText(lead)).toBeTruthy()
  expect(main.getByText(area, { selector: 'code' })).toBeTruthy()
})

test('Dados: o cabeçalho da camada fica para quem não lê nenhuma tabela dela', async () => {
  openData(server, {}, `${LIST}/catalog?layer=gold`, 'member')
  const main = await page()
  expect(await main.findByRole('heading', { level: 1, name: 'Ouro' })).toBeTruthy()
  const nav = within(screen.getByRole('navigation', { name: 'Dados' }))
  expect(nav.queryByRole('link', { name: /Copiado|Tratado|Negócio/ })).toBeNull()
})

test('Dados: Apps fica com a própria introdução, sem nome no SQL', async () => {
  openData(server, {}, `${LIST}/catalog?layer=apps`)
  const main = await page()
  expect(await main.findByText(/^As tabelas que cada app guarda/)).toBeTruthy()
  expect(main.queryByText(/No SQL/)).toBeNull()
})

const RUN_STATES: readonly [string, Record<string, unknown>, RegExp][] = [
  ['COMPLETE', {}, /^Em dia · há /],
  [
    'ERROR',
    {
      outcome: 'ERROR',
      code: 'COPY_SOURCE_UNREACHABLE',
      failedTable: null,
      system: null,
      retryAt: null,
    },
    /^Caiu às \d/,
  ],
  [
    'ERROR com nova tentativa',
    {
      outcome: 'ERROR',
      code: 'COPY_SOURCE_UNREACHABLE',
      failedTable: null,
      system: null,
      retryAt: '2026-11-02T14:00:00.000Z',
    },
    /^Caiu às .* · nova tentativa às /,
  ],
  ['RUNNING', { outcome: 'RUNNING', stopping: false }, /^Copiando agora$/],
  ['RUNNING parando', { outcome: 'RUNNING', stopping: true }, /^Parando$/],
  ['INTERRUPTED', { outcome: 'INTERRUPTED', stoppedBy: null }, /^Parada às \d/],
  ['INTERRUPTED por alguém', { outcome: 'INTERRUPTED', stoppedBy: { name: 'Ana' } }, /por Ana$/],
]

test.each(RUN_STATES)(
  'frescor: a cópia %s tem o seu texto na lista da pasta',
  async (_, run, text) => {
    openData(server, { tables: [lakeTable({ lastRun: lakeRun(run) })] }, SANKHYA_FOLDER)
    const row = (await (await page()).findByRole('link', { name: 'Notas e pedidos' })).closest('tr')
    const cells = [...(row?.querySelectorAll('td') ?? [])].map((cell) => cell.textContent ?? '')
    expect(cells.some((cell) => text.test(cell))).toBe(true)
  },
)

test('frescor: sem rodada a tabela diz Ainda sem cópia', async () => {
  openData(server, { tables: [lakeTable({ lastRun: null })] }, SANKHYA_FOLDER)
  const row = (await (await page()).findByRole('link', { name: 'Notas e pedidos' })).closest('tr')
  expect(row?.textContent).toContain('Ainda sem cópia')
})

test('uma pasta com tabela caída avisa no alto com Religar', async () => {
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: null,
    system: null,
  })
  openData(server, { tables: [lakeTable({ lastRun })] }, SANKHYA_FOLDER)
  const main = await page()
  expect(await main.findByText('1 tabela caiu.')).toBeTruthy()
  expect(main.getByRole('link', { name: 'Religar' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/integrations/matriz`,
  )
})

test('o pé da pasta conta as tabelas dela', async () => {
  openData(server, { tables: [lakeTable()] }, SANKHYA_FOLDER)
  expect(await (await page()).findByText('1 tabela em Sankhya.')).toBeTruthy()
})

test('a pasta traz as colunas Nome, Descrição, Frescor e Linhas', async () => {
  openData(server, { tables: [lakeTable()] }, SANKHYA_FOLDER)
  const main = await page()
  await main.findByRole('link', { name: 'Notas e pedidos' })
  const heads = main.getAllByRole('columnheader').map((head) => head.textContent)
  expect(heads).toEqual(['Nome', 'Descrição', 'Frescor', 'Linhas'])
})

test('uma pasta que não existe mostra não encontrada e o painel continua', async () => {
  openData(server, {}, `${LIST}/catalog?layer=silver&folder=nada`)
  const main = await page()
  expect(await main.findByText('Esta pasta não existe ou você não a vê.')).toBeTruthy()
  expect(screen.getByRole('navigation', { name: 'Dados' })).toBeTruthy()
})

const AT = '2026-11-02T13:02:14.000Z'
const TREATED_RUNS: readonly [string, Record<string, unknown>, string | RegExp, string | null][] = [
  ['BUILT', { status: 'BUILT', rows: 10, at: AT }, /^Em dia · há /, '10'],
  ['FAILED', { status: 'FAILED', failure: 'x', line: null, at: AT }, /^Caiu às \d/, null],
  [
    'HELD',
    { status: 'HELD', tests: [], at: AT },
    /^Retida na última rodada · segue a versão das \d/,
    null,
  ],
  ['SKIPPED', { status: 'SKIPPED', at: AT }, 'Não rodou na última rodada', null],
]

test.each(TREATED_RUNS)(
  'frescor: a tabela da Prata %s tem o seu texto e as suas linhas',
  async (_, run, text, rows) => {
    const table = notas({
      name: 'clientes',
      label: { 'pt-BR': 'Clientes', en: 'Customers' },
      lastRun: run,
      lastBuiltAt: run.status === 'HELD' ? AT : null,
    })
    openData(server, { treated: treatedOf([table]) }, `${LIST}/catalog?layer=silver`)
    const row = (await (await page()).findByRole('link', { name: 'Clientes' })).closest('tr')
    const cells = [...(row?.querySelectorAll('td') ?? [])].map((cell) => cell.textContent ?? '')
    expect(cells.some((cell) => (typeof text === 'string' ? cell === text : text.test(cell)))).toBe(
      true,
    )
    if (rows !== null) expect(cells).toContain(rows)
  },
)

test('frescor: sem rodada a tabela do Ouro diz Ainda não tratada', async () => {
  openData(server, { treated: treatedOf([venda({ lastRun: null })]) }, `${LIST}/catalog?layer=gold`)
  const row = (await (await page()).findByText('gold.venda')).closest('tr')
  expect(row?.textContent).toContain('Ainda não tratada')
})

test('pasta da Prata para o membro: Nova pasta e Acessos desligados', async () => {
  openData(
    server,
    { treated: treatedOf([notas({ name: 'vendas__pedidos' })]) },
    `${LIST}/catalog?layer=silver&folder=vendas`,
    'developer',
  )
  const main = await page()
  await main.findByRole('heading', { level: 1, name: 'vendas' })
  const buttons = main
    .queryAllByRole('button')
    .filter((one) => ['Acessos', 'Nova pasta'].includes(one.textContent ?? ''))
  for (const button of buttons) expect(button.hasAttribute('disabled')).toBe(true)
  expect(main.queryByRole('button', { name: 'Nova pasta' })).toBeNull()
})
