// The lake copy of an account with tables of its own, as a person drives it: the window lists the
// account's tables, a marked one keeps its place, a round asks only those places, and the screens keep
// a table the source no longer lists. The source is Google Drive's double; its login is EXCLUSIVE until
// measured (0077), so this Hub runs it as SHAREABLE, the one change to the connector.
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import type { Connector } from '@conexus/connectors'
import { CONNECTORS } from '@conexus/connectors'
import { googleDriveFake } from '@conexus/connectors/testing'
import { ConnectionId, LakeTableName, LakeTableSummary, REDIRECT_PATH } from '@conexus/hub-api'
import { z } from 'zod'
import { TEST_ORIGIN } from '../../platform/test-database.ts'
import { completeOf, consentAt, startOf } from '../connectors/test-connections.ts'
import { call } from '../identity/test-hub.ts'
import { codeOf } from '../identity/test-library.ts'
import type { LakeCopyOn } from './test-lake-copy.ts'
import {
  DAILY,
  EXCLUIDAS,
  finished,
  lakeCopyOn,
  NOTAS,
  runsOf,
  specOf,
} from './test-lake-copy.ts'

const PRECOS = '1PrecosInventados_planilha-000000000000001'
const PRECOS_TAB = 'google_drive__precos_inventados__tabela'
const CLIENTES_TAB = 'google_drive__clientes_inventados__clientes'

const shareable: readonly Connector[] = CONNECTORS.map((connector) =>
  connector.id === 'google-drive' && connector.auth.kind === 'oauth2_code'
    ? { ...connector, auth: { ...connector.auth, credentialClass: 'SHAREABLE' } }
    : connector,
)

async function driveOn(t: TestContext) {
  const fake = googleDriveFake({ redirectUri: `${TEST_ORIGIN}${REDIRECT_PATH}` })
  const served = await fake.serve()
  t.after(() => served.close())
  const oauth = { id: 'google-drive', origin: served.origin, app: fake.app }
  const on = await lakeCopyOn(t, { catalog: shareable, oauth })
  const started = await startOf(on.hub, on.ana, on.companyId, {
    connector: 'google-drive',
    name: 'Drive',
  })
  const back = await consentAt(z.object({ url: z.string() }).parse(started.json()).url)
  const ended = await completeOf(on.hub, on.ana, on.companyId, back.signInId, { code: back.code })
  assert.equal(ended.statusCode, 200, ended.body)
  const connection = ConnectionId.parse(
    z.object({ connection: z.object({ id: z.string() }) }).parse(ended.json()).connection.id,
  )
  return { on, fake, connection }
}

type Drive = Awaited<ReturnType<typeof driveOn>>

async function window({ on, connection }: Pick<Drive, 'on' | 'connection'>) {
  return on.viewOf(await on.get(connection))
}

function tableNamed(view: Awaited<ReturnType<typeof window>>, label: string) {
  const table = view.tables.find((each) => each.label['pt-BR'] === label)
  assert.ok(table !== undefined, `${label} in ${view.tables.map((each) => each.label['pt-BR'])}`)
  return table
}

/** Marks the tables of these labels under the Hub's suggestions. */
async function mark({ on, connection }: Pick<Drive, 'on' | 'connection'>, labels: string[]) {
  const view = await window({ on, connection })
  const tables = labels.map((label) => {
    const { source, copy } = tableNamed(view, label)
    return { source, name: copy.kind === 'MARKED' ? copy.name : copy.suggested }
  })
  return on.put(connection, { tables, ...DAILY })
}

/** A new round of the connection, once the earlier one is closed. */
async function nextRound(drive: { on: LakeCopyOn; connection: string }) {
  const { on, connection } = drive
  assert.equal((await on.run(connection)).statusCode, 202)
  await on.hub.lakeRuns.idle()
  const [round] = (await runsOf(on, connection)).slice(-1)
  return specOf(on, round?.id)
}

test('a janela lista as abas das planilhas escolhidas, com os nomes das colunas e a pasta de cada uma', async (t) => {
  const drive = await driveOn(t)
  const view = await window(drive)
  assert.equal(view.account, 'LISTED')
  assert.deepEqual(view.lake, { kind: 'READY' })
  assert.deepEqual(
    view.tables.map(({ label, account, dictionary, copy }) => ({
      label: label['pt-BR'],
      account,
      names: dictionary.kind === 'FOUND' ? dictionary.names : dictionary.kind,
      suggested: copy.kind === 'UNMARKED' ? copy.suggested : copy.name,
    })),
    [
      {
        label: 'Preços inventados: Tabela',
        account: true,
        names: ['linha', 'produto', 'preco_r', 'vigencia', 'ativo'],
        suggested: PRECOS_TAB,
      },
      {
        label: 'Clientes inventados: Clientes',
        account: true,
        names: ['linha', 'nome_a1', 'nome_b1', 'cidade'],
        suggested: CLIENTES_TAB,
      },
      {
        label: "Clientes inventados: Antigos d'ontem",
        account: true,
        names: ['linha', 'nome', 'saiu_em'],
        suggested: 'google_drive__clientes_inventados__antigos_d_ontem',
      },
    ],
  )
})

test('marcar uma aba guarda o lugar dela, e a rodada pede só esse lugar', async (t) => {
  const drive = await driveOn(t)
  assert.equal((await mark(drive, ['Preços inventados: Tabela'])).statusCode, 200)
  await drive.on.hub.lakeRuns.idle()
  assert.deepEqual(await drive.on.rows(`select name, label, place from copies.lake_table`), [
    { name: PRECOS_TAB, label: 'Preços inventados: Tabela', place: PRECOS },
  ])
  const [round] = await runsOf(drive.on, drive.connection)
  const spec = specOf(drive.on, round?.id)
  assert.deepEqual(
    spec.tables.map(({ name, place }) => ({ name, place })),
    [{ name: PRECOS_TAB, place: PRECOS }],
  )
})

test('uma planilha que saiu fica fora da rodada, some da fonte e a outra segue; o nome dela continua', async (t) => {
  const drive = await driveOn(t)
  const { on, fake, connection } = drive
  const both = ['Preços inventados: Tabela', 'Clientes inventados: Clientes']
  assert.equal((await mark(drive, both)).statusCode, 200)
  await finished(on, connection, [PRECOS_TAB, CLIENTES_TAB])

  fake.switches.gone.add(PRECOS)
  const spec = await nextRound(drive)
  assert.deepEqual(
    spec.tables.map(({ name }) => name),
    [CLIENTES_TAB],
  )
  const gone = tableNamed(await window(drive), 'Preços inventados: Tabela')
  assert.equal(gone.dictionary.kind, 'MISSING')
  assert.equal(gone.copy.kind, 'MARKED')

  const data = await call(on.hub, on.ana, 'GET', `/api/companies/${on.companyId}/lake-tables`)
  const listed = z.array(LakeTableSummary).parse(data.json())
  assert.deepEqual(
    listed.map(({ name, label, missing }) => ({ name, label: label['pt-BR'], missing })),
    [
      { name: CLIENTES_TAB, label: 'Clientes inventados: Clientes', missing: null },
      {
        name: PRECOS_TAB,
        label: 'Preços inventados: Tabela',
        missing: { kind: 'TABLE' },
      },
    ],
  )
})

test('um cabeçalho que muda entra na cópia e a tabela diz quais colunas entraram e saíram', async (t) => {
  const drive = await driveOn(t)
  const { on, fake, connection } = drive
  assert.equal((await mark(drive, ['Preços inventados: Tabela'])).statusCode, 200)
  await finished(on, connection, [PRECOS_TAB])

  fake.switches.retitled.set('Preço (R$)', 'Valor')
  fake.switches.retitled.set('Vigência', '')
  await nextRound(drive)
  const table = tableNamed(await window(drive), 'Preços inventados: Tabela')
  assert.deepEqual(table.copy.kind === 'MARKED' && table.copy.columnsChanged, {
    at: table.copy.kind === 'MARKED' ? table.copy.columnsChanged?.at : null,
    added: ['valor'],
    removed: ['preco_r', 'vigencia', 'ativo'],
  })
  // `ativo` has a title after the empty one, so it is left out, and the window counts it.
  assert.deepEqual(table.dictionary, {
    kind: 'FOUND',
    columns: 3,
    names: ['linha', 'produto', 'valor'],
    skipped: 1,
  })
})

test('só uma tabela da conta, e que já tinha colunas guardadas, diz que o cabeçalho mudou', async (t) => {
  const drive = await driveOn(t)
  const { on, connection } = drive
  assert.equal((await mark(drive, ['Preços inventados: Tabela'])).statusCode, 200)
  await finished(on, connection, [PRECOS_TAB])
  const matriz = await on.linked('Matriz')
  assert.equal((await on.put(matriz, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await finished(on, matriz, [NOTAS.name, EXCLUIDAS.name])

  // The account table kept no column; the Sankhya's kept others than its dictionary's.
  await on.rows(`update copies.lake_table set columns = '[]' where connection_id = $1`, [
    connection,
  ])
  await on.rows(
    `update copies.lake_table set columns = '[{"name":"outra"}]' where connection_id = $1`,
    [matriz],
  )
  await nextRound(drive)
  await nextRound({ on, connection: matriz })
  assert.deepEqual(
    await on.rows(`select name from copies.lake_table where header_change is not null`),
    [],
  )
})

test('a fonte fora do ar mantém o que está marcado, recusa marcar outra e deixa desmarcar', async (t) => {
  const drive = await driveOn(t)
  const { on, fake, connection } = drive
  assert.equal((await mark(drive, ['Preços inventados: Tabela'])).statusCode, 200)
  await finished(on, connection, [PRECOS_TAB])
  const before = await window(drive)
  const unmarked = tableNamed(before, 'Clientes inventados: Clientes')
  const kept = tableNamed(before, 'Preços inventados: Tabela')

  fake.switches.apiOff = true
  const view = await window(drive)
  assert.equal(view.account, 'UNANSWERED')
  assert.deepEqual(
    view.tables.map(({ label, dictionary }) => [label['pt-BR'], dictionary.kind]),
    [['Preços inventados: Tabela', 'UNANSWERED']],
  )
  const wanted = [kept, unmarked].map(({ source, copy }) => ({
    source,
    name: LakeTableName.parse(copy.kind === 'MARKED' ? copy.name : copy.suggested),
  }))
  const refused = await on.put(connection, { tables: wanted, ...DAILY })
  assert.equal(refused.statusCode, 503, refused.body)
  assert.equal(codeOf(refused), 'COPY_SOURCE_UNANSWERED')
  assert.equal((await on.put(connection, { tables: [], ...DAILY })).statusCode, 200)
})
