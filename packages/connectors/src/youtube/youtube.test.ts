import assert from 'node:assert/strict'
import test from 'node:test'
import type { TableReach } from '@conexus/connector-sdk'
import {
  authorizeUrl,
  copiedDeclarationOf,
  discoverTables,
  requestOf,
  sourceOf,
  withAccountTables,
} from '@conexus/connector-sdk'
import { runConformance, tableReachOf, walkTable } from '@conexus/connector-sdk/testing'
import { youtube } from './definition.ts'
import { youtubeFake } from './fake.ts'
import { canais } from './operations/canais.ts'
import { desempenho } from './operations/desempenho.ts'
import { videos } from './operations/videos.ts'

runConformance(youtube, youtubeFake())

const PADARIA = 'UCinventado-padaria-0001'

async function accountReach(fake = youtubeFake()) {
  const found = await withAccountTables(await tableReachOf(youtube, fake))
  assert.ok(!('kind' in found), JSON.stringify(found))
  return found
}

/** The rows the copy reads of the table with this label. */
async function copied(reach: TableReach, label: string) {
  const listed = await discoverTables(reach)
  const found = listed.find(({ declaration }) => declaration.label['pt-BR'] === label)
  assert.ok(found?.columns, label)
  return walkTable(reach, found.declaration, { kind: 'ALL' }, found.columns)
}

test('the login asks the two read scopes and no money one, and no copy takes it yet', () => {
  assert.equal(youtube.auth.kind, 'oauth2_code')
  if (youtube.auth.kind !== 'oauth2_code') return
  const url = authorizeUrl(youtube.auth, {
    clientId: 'c',
    redirectUri: 'https://hub.exemplo.test/integrations/return',
    state: 's',
    challenge: 'x',
  })
  assert.equal(
    url.searchParams.get('scope'),
    'openid email https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly',
  )
  assert.equal(youtube.auth.credentialClass, 'EXCLUSIVE')
})

test('the channels read asks the account’s own, on the data address, with each uploads list', () => {
  const asked = requestOf(canais, { cursor: 'p', limit: 50 }, { ref: null }, new Date())
  assert.equal(asked.to, 'dados')
  assert.deepEqual(asked.query, {
    part: 'snippet,contentDetails',
    mine: 'true',
    maxResults: '50',
    pageToken: 'p',
  })
  const none = canais.answer({ status: 200, body: {} })
  assert.deepEqual(none.kind === 'OK' && none.value.linhas, [])
})

test('a video with no publishing date still reads', () => {
  const body = {
    items: [{ snippet: { title: 'Private video' }, contentDetails: { videoId: 'v' } }],
  }
  const answered = videos.answer({ status: 200, body })
  assert.deepEqual(answered.kind === 'OK' && answered.value.linhas, [
    { id: 'v', publicado_em: null, titulo: 'Private video' },
  ])
})

test('the performance read asks each metric by day, from the first row as 1', () => {
  // 03:00 UTC of the 10th is still the 9th in California.
  const at = new Date('2026-03-10T03:00:00Z')
  const asked = requestOf(desempenho, { canal: PADARIA }, { ref: null }, at)
  assert.equal(asked.to, 'relatorios')
  assert.deepEqual(asked.query, {
    ids: `channel==${PADARIA}`,
    startDate: '2024-11-15',
    endDate: '2026-03-09',
    dimensions: 'day',
    metrics:
      'views,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost,likes,comments,shares',
    sort: 'day',
    startIndex: '1',
    maxResults: '1001',
  })
  const next = requestOf(desempenho, { canal: PADARIA, offset: 1000 }, { ref: null }, at)
  assert.equal(next.query.startIndex, '1001')
})

test('a cell is read by its header’s name, and a header missing is not read as zero', () => {
  const columnHeaders = [{ name: 'views' }, { name: 'day' }]
  const answered = desempenho.answer({
    status: 200,
    body: { columnHeaders, rows: [[5, '2026-12-01']] },
  })
  assert.equal(answered.kind, 'UNREADABLE')
  const none = desempenho.answer({ status: 200, body: { columnHeaders } })
  assert.deepEqual(none.kind === 'OK' && none.value.linhas, [])
})

test('an id that would leave its place is refused before anything is asked', () => {
  for (const id of ['a/../b', 'a b', 'a&mine=true', '']) {
    assert.equal(desempenho.input.safeParse({ canal: id }).success, false, id)
    assert.equal(videos.input.safeParse({ lista: id }).success, false, id)
  }
})

test('each channel offers two tables, declared again from id and label alone', async () => {
  const declared = (await accountReach()).connector.tables?.declared ?? []
  assert.deepEqual(
    declared.map(({ label }) => label['pt-BR']),
    ['Padaria inventada', 'Loja inventada'].flatMap((channel) =>
      ['Desempenho por dia', 'Vídeos'].map((report) => `${channel}: ${report}`),
    ),
  )
  assert.equal(new Set(declared.map(sourceOf)).size, 4)
  for (const table of declared) {
    const again = copiedDeclarationOf(youtube, sourceOf(table), table.label['pt-BR'])
    assert.deepEqual(again?.columns, table.columns)
    assert.deepEqual(again?.key, table.key)
  }
})

test('the two tables of a channel are read with every column', async () => {
  const reach = await accountReach()
  const days = await copied(reach, 'Padaria inventada: Desempenho por dia')
  assert.deepEqual(days[0], {
    data: '2026-12-01',
    visualizacoes: '320',
    minutos_assistidos: '940',
    duracao_media: '176',
    inscritos_ganhos: '8',
    inscritos_perdidos: '1',
    curtidas: '25',
    comentarios: '4',
    compartilhamentos: '3',
  })
  const list = await copied(reach, 'Padaria inventada: Vídeos')
  assert.deepEqual(list[0], {
    id: 'vid-invent01',
    publicado_em: '2026-11-02T13:00:00Z',
    titulo: 'Como fazer pão',
  })
})

test('tables longer than a page are read whole, and one that fills it exactly ends', async () => {
  for (const count of [120, 1000, 1001]) {
    const fake = youtubeFake()
    fake.switches.rows = count
    const reach = await accountReach(fake)
    const days = await copied(reach, 'Padaria inventada: Desempenho por dia')
    const list = await copied(reach, 'Padaria inventada: Vídeos')
    assert.equal(new Set(days.map(({ data }) => data)).size, count)
    assert.equal(new Set(list.map(({ id }) => id)).size, count)
  }
})

test('a channel the person lost leaves the others', async () => {
  const fake = youtubeFake()
  const reach = await tableReachOf(youtube, fake)
  const whole = await withAccountTables(reach)
  assert.ok(!('kind' in whole))
  const marked = whole.found?.map(({ id, place }) => ({ source: id, place }))
  fake.switches.gone.add(PADARIA)
  const left = await withAccountTables(reach, marked)
  assert.ok(!('kind' in left), JSON.stringify(left))
  assert.deepEqual(
    [...new Set(left.found?.map(({ place }) => place))],
    ['UCinventado-loja-00000002'],
  )
})
