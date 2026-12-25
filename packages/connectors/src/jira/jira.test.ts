import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { describe, it } from 'node:test'
import type { Account } from '@conexus/connector-sdk'
import {
  AccountRef,
  authorizeUrl,
  readTablePage,
  requestOf,
  sourceOf,
  toRequest,
  whoRead,
} from '@conexus/connector-sdk'
import { runConformance, tableReachOf, walkTable } from '@conexus/connector-sdk/testing'
import { jira } from './definition.ts'
import { jiraFake } from './fake.ts'
import { campos } from './operations/campos.ts'
import { projetos } from './operations/projetos.ts'
import { tarefas } from './operations/tarefas.ts'
import { recordedIssues, recordedSite, recording } from './recordings.ts'

runConformance(jira, jiraFake())

const SITE: Account = { ref: AccountRef.parse(recordedSite().id) }

function urlOf(operation: typeof tarefas | typeof projetos | typeof campos, input: object) {
  return new URL(toRequest(jira, requestOf(operation, input, SITE, new Date()), 'k').url)
}

function whoOf(body: unknown) {
  assert.ok(jira.account.kind === 'reported')
  return whoRead(jira.account.who, body)
}

describe('o login da Atlassian', () => {
  it('pede só ler as tarefas e a renovação, na página da Atlassian com o consentimento', () => {
    assert.ok(jira.auth.kind === 'oauth2_code')
    const url = authorizeUrl(jira.auth, {
      clientId: 'app',
      redirectUri: 'https://hub.exemplo.test/integrations/return',
      state: 's',
      challenge: 'c',
    })
    assert.equal(`${url.origin}${url.pathname}`, 'https://auth.atlassian.com/authorize')
    assert.equal(url.searchParams.get('scope'), 'read:jira-work offline_access')
    assert.equal(url.searchParams.get('audience'), 'api.atlassian.com')
    assert.equal(url.searchParams.get('prompt'), 'consent')
    assert.deepEqual(jira.auth.token, {
      origin: 'https://auth.atlassian.com',
      path: '/oauth/token',
    })
  })

  it('uma conta de um site liga com o nome do site, e a ligação guarda o id do site', () => {
    const site = recordedSite()
    assert.deepEqual(whoOf(recording('sites-um').body), {
      kind: 'OK',
      account: { ref: site.id, label: site.name },
    })
  })

  it('uma conta de dois sites é recusada com a frase do conector, nunca ligada ao primeiro', () => {
    assert.deepEqual(whoOf(recording('sites-dois').body), {
      kind: 'REFUSED',
      text: {
        'pt-BR': 'Esta conta abre mais de um site do Jira. Use uma conta com um site só.',
        en: 'This account opens more than one Jira site. Use an account with a single site.',
      },
    })
  })

  it('uma conta sem site, ou uma resposta fora do formato, é ilegível', () => {
    assert.deepEqual(whoOf([]), { kind: 'UNREADABLE' })
    assert.deepEqual(whoOf([{ id: 'a/b', name: 'x' }]), { kind: 'UNREADABLE' })
  })

  it('a renovação dá outra chave de renovação e desliga a que usou', async () => {
    const fake = jiraFake()
    const verifier = 'v'.repeat(43)
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    assert.ok(jira.auth.kind === 'oauth2_code')
    const page = authorizeUrl(
      jira.auth,
      { clientId: fake.app.clientId, redirectUri: fake.redirectUri, state: 's', challenge },
      jira.origin,
    )
    const back = new URL((await fake.handle(new Request(page))).headers.get('location') ?? '')
    async function token(form: Record<string, string>) {
      const body = new URLSearchParams({ ...form, ...fakeApp(fake.app) })
      const sent = new Request(`${jira.origin}/oauth/token`, { method: 'POST', body })
      const answer = await fake.handle(sent)
      return { status: answer.status, body: Object(await answer.json()) }
    }
    const linked = await token({
      grant_type: 'authorization_code',
      code: back.searchParams.get('code') ?? '',
      redirect_uri: fake.redirectUri,
      code_verifier: verifier,
    })
    const renewed = await token({
      grant_type: 'refresh_token',
      refresh_token: linked.body.refresh_token,
    })
    assert.equal(renewed.status, 200)
    assert.notEqual(renewed.body.refresh_token, linked.body.refresh_token)
    const again = await token({
      grant_type: 'refresh_token',
      refresh_token: linked.body.refresh_token,
    })
    assert.deepEqual([again.status, again.body.error], [403, 'invalid_grant'])
  })
})

function fakeApp(app: Readonly<{ clientId: string; clientSecret: string }>) {
  return { client_id: app.clientId, client_secret: app.clientSecret }
}

describe('a leitura de tarefas', () => {
  it('sem desde, a busca vai limitada por updated >= 0, as mais antigas primeiro, no site da ligação', () => {
    const url = urlOf(tarefas, { limite: 5 })
    assert.equal(url.origin, 'https://api.atlassian.com')
    assert.equal(url.pathname, `/ex/jira/${SITE.ref}/rest/api/3/search/jql`)
    assert.equal(url.searchParams.get('jql'), 'updated >= 0 ORDER BY created ASC')
    assert.equal(url.searchParams.get('fields'), '*all')
    assert.equal(url.searchParams.get('maxResults'), '5')
  })

  it('com desde, a busca pede o instante em milissegundos', () => {
    const url = urlOf(tarefas, { desde: '2026-12-01T09:00:00.000+00:00' })
    assert.equal(url.searchParams.get('jql'), 'updated >= 1796115600000 ORDER BY created ASC')
  })

  it('lê a página gravada com o cursor da seguinte, e a última termina pela marca de fim', () => {
    const first = tarefas.answer(recording('tarefas-1'))
    assert.equal(first.kind, 'OK')
    if (first.kind !== 'OK') return
    assert.equal(first.value.temMais, true)
    assert.equal(first.value.seguinte, 'pagina-inventada-1')
    const last = tarefas.answer(recording('tarefas-2'))
    assert.deepEqual(last.kind === 'OK' && [last.value.temMais, last.value.seguinte], [
      false,
      undefined,
    ])
  })

  it('toda pessoa vira o id da conta, inclusive nos campos personalizados, e nenhum nome ou e-mail sai', () => {
    const answered = tarefas.answer(recording('tarefas-1'))
    assert.equal(answered.kind, 'OK')
    if (answered.kind !== 'OK') return
    const [row] = answered.value.linhas
    assert.deepEqual(
      [
        Reflect.get(Object(Reflect.get(Object(row), 'fields')), 'assignee'),
        Reflect.get(Object(Reflect.get(Object(row), 'personalizados')), 'customfield_10010'),
      ],
      ['5b10a2844c20165700ed0001', '5b10a2844c20165700ed0003'],
    )
    const all = JSON.stringify([answered, tarefas.answer(recording('tarefas-2'))])
    assert.doesNotMatch(all, /displayName|emailAddress|Pessoa Inventada|@exemplo\.test/)
    assert.match(JSON.stringify(recording('tarefas-1').body), /emailAddress/, 'the page had them')
  })

  it('a busca recusada é uma recusa com a mensagem do Jira, nunca zero tarefas', () => {
    const answered = tarefas.answer(recording('recusa-jql'))
    assert.equal(answered.kind, 'REFUSED')
    if (answered.kind !== 'REFUSED') return
    assert.match(answered.native.message ?? '', /JQL com limite/)
  })
})

function tableOf(source: string) {
  const table = jira.tables?.declared.find((each) => sourceOf(each) === source)
  assert.ok(table, `o conector declara a tabela ${source}`)
  return table
}

describe('a tabela Tarefas', () => {
  it('Tarefas segue o que mudou por atualizada_em; Projetos e Campos são lidos inteiros', () => {
    assert.deepEqual(
      ['tarefas', 'projetos', 'campos'].map((source) => [
        tableOf(source).name,
        tableOf(source).mode,
      ]),
      [
        ['tarefas', { kind: 'CHANGED', column: 'atualizada_em', registry: true }],
        ['projetos', { kind: 'FULL' }],
        ['campos', { kind: 'FULL' }],
      ],
    )
  })

  it('Tarefas lê todas as páginas, com a data +0000 como instante e as pessoas pelo id', async () => {
    const fake = jiraFake()
    fake.switches.pageRows = 2
    const rows = await walkTable(await tableReachOf(jira, fake), tableOf('tarefas'))
    assert.equal(rows.length, recordedIssues().length)
    const first = rows.find((row) => row.chave === 'EX-1')
    assert.deepEqual(
      [first?.atualizada_em, first?.responsavel_id, first?.situacao_grupo],
      ['2026-12-01T09:00:00.000+00:00', '5b10a2844c20165700ed0001', 'indeterminate'],
    )
    assert.equal(rows.find((row) => row.chave === 'EX-2')?.responsavel_id, null)
    assert.doesNotMatch(JSON.stringify(rows), /displayName|emailAddress|@exemplo\.test/)
    assert.deepEqual(JSON.parse(rows.find((row) => row.chave === 'EX-3')?.personalizados ?? ''), {
      customfield_10010: ['5b10a2844c20165700ed0001', '5b10a2844c20165700ed0003'],
      customfield_10011: 'Outro texto',
    })
    assert.deepEqual(fake.asked, [
      'updated >= 0 ORDER BY created ASC',
      'updated >= 0 ORDER BY created ASC',
    ])
  })

  it('a rodada seguinte traz só a tarefa que mudou, com o resumo novo', async () => {
    const fake = jiraFake()
    const [issue] = recordedIssues()
    assert.ok(issue)
    const at = Date.parse('2026-12-10T12:00:00.000Z')
    const updated = '2026-12-10T12:00:00.000+0000'
    fake.write({ ...issue, fields: { ...issue.fields, summary: 'Resumo novo', updated } }, at)
    const filter = {
      kind: 'SINCE' as const,
      column: 'atualizada_em',
      after: '2026-12-05T00:00:00.000+00:00',
    }
    const rows = await walkTable(await tableReachOf(jira, fake), tableOf('tarefas'), filter)
    assert.deepEqual(
      rows.map((row) => [row.chave, row.titulo]),
      [['EX-1', 'Resumo novo']],
    )
  })

  it('uma busca recusada para a tabela com erro, sem linhas', async () => {
    const fake = jiraFake()
    fake.switches.refuseSearch = true
    const reach = await tableReachOf(jira, fake)
    const table = tableOf('tarefas')
    const columns = table.columns.kind === 'DECLARED' ? table.columns.columns : []
    const page = await readTablePage({
      ...reach,
      table,
      columns: columns.map(({ name, type }) => ({ name, type, description: null })),
      filter: { kind: 'ALL' },
      after: null,
    })
    assert.equal(page.kind, 'FAILED')
  })
})

describe('as tabelas Projetos e Campos', () => {
  it('Projetos vem por posição até a última página, e Campos numa resposta só', async () => {
    const reach = await tableReachOf(jira, jiraFake())
    const projects = await walkTable(reach, tableOf('projetos'))
    assert.deepEqual(
      projects.map((row) => row.chave),
      ['EX', 'ABC', 'XYZ'],
    )
    const fields = await walkTable(reach, tableOf('campos'))
    assert.deepEqual(
      fields.map((row) => [row.id, row.personalizado, row.tipo]),
      [
        ['description', 'false', 'string'],
        ['summary', 'false', 'string'],
        ['customfield_10010', 'true', 'user'],
      ],
    )
  })

  it('Projetos pede a posição e o tamanho; Campos não pede nada', () => {
    const page = urlOf(projetos, { inicio: 2, limite: 2 })
    assert.equal(page.pathname, `/ex/jira/${SITE.ref}/rest/api/3/project/search`)
    assert.deepEqual(
      [page.searchParams.get('startAt'), page.searchParams.get('maxResults')],
      ['2', '2'],
    )
    const fields = urlOf(campos, {})
    assert.deepEqual(
      [fields.pathname, fields.search],
      [`/ex/jira/${SITE.ref}/rest/api/3/field`, ''],
    )
  })
})
