import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  AppHost,
  appOfHost,
  CompanyNickname,
  ConnectionSlug,
  connectionSlugOf,
  HostLabel,
  hostLabelOf,
  isReservedNickname,
  PreviewHost,
  ProjectAddressName,
  previewHostOf,
  projectAddressNameOf,
  suggestedNickname,
  TestHost,
  testAppOf,
  testAppOfHost,
} from './address.ts'

const NICK = CompanyNickname.parse('empresa-a')

test('endereço: o nome sem acento, minúsculo, cada trecho de outro caractere um hífen', () => {
  assert.equal(hostLabelOf({ name: 'Pedidos', nickname: NICK }), 'pedidos--empresa-a')
  assert.equal(hostLabelOf({ name: '  Ação & Vendas! ', nickname: NICK }), 'acao-vendas--empresa-a')
  assert.equal(
    hostLabelOf({ name: 'Acao', nickname: NICK }),
    hostLabelOf({ name: 'Ação', nickname: NICK }),
  )
})

test('endereço: menos de três letras ou números não dão endereço', () => {
  for (const name of ['TI', 'a-b', '!!!', 'x.y', 'é']) {
    assert.equal(hostLabelOf({ name, nickname: NICK }), undefined, name)
  }
  assert.equal(hostLabelOf({ name: 'R&D 2', nickname: NICK }), 'r-d-2--empresa-a')
})

test('endereço: um nome longo é cortado para caber em 55, sem hífen na ponta', () => {
  const long = hostLabelOf({ name: 'x'.repeat(100), nickname: NICK })
  assert.equal(long, `${'x'.repeat(44)}--empresa-a`)
  assert.equal(long?.length, 55)
  const atHyphen = hostLabelOf({ name: `${'a'.repeat(43)} bcd`, nickname: NICK })
  assert.equal(atHyphen, `${'a'.repeat(43)}--empresa-a`)
})

test('endereço: todo rótulo novo tem host de Prévia, de cada comprimento de apelido', () => {
  for (let length = 3; length <= 30; length += 1) {
    const nickname = CompanyNickname.parse('n'.repeat(length))
    const label = hostLabelOf({ name: 'x'.repeat(100), nickname })
    assert.ok(label !== undefined && label.length <= 55, `${length}`)
    assert.equal(previewHostOf(label), `${label}--previa`, `${length}`)
  }
})

test('endereço: um rótulo de 56 a 63 caracteres não tem host de Prévia', () => {
  for (let length = 56; length <= 63; length += 1) {
    const label = HostLabel.parse(`${'x'.repeat(length - 11)}--empresa-a`)
    assert.equal(previewHostOf(label), undefined, `${length}`)
  }
})

test('Prévia: o host é o rótulo e a marca, e o host diz o ambiente', () => {
  const label = HostLabel.parse('estoque--metal-nobre')
  const preview = previewHostOf(label)
  assert.equal(preview, 'estoque--metal-nobre--previa')
  assert.ok(preview !== undefined)
  assert.deepEqual(appOfHost(preview), { label: 'estoque--metal-nobre', environment: 'preview' })
  assert.deepEqual(appOfHost(label), { label: 'estoque--metal-nobre', environment: 'published' })
  assert.deepEqual(appOfHost(PreviewHost.parse('estoque--previa--previa')), {
    label: 'estoque--previa',
    environment: 'preview',
  })
  assert.deepEqual(appOfHost(HostLabel.parse('estoque--previa')), {
    label: 'estoque--previa',
    environment: 'published',
  })
})

test('Prévia: cada esquema recusa o host do outro ambiente e as formas fora da regra', () => {
  const refused = {
    'três partes sem previa no fim': 'estoque--metal-nobre--preview',
    'quatro partes': 'estoque--metal-nobre--previa--previa',
    'previa sozinho': 'previa',
    'uma parte com --': 'estoque----metal-nobre--previa',
    'mais de 63 caracteres': `${'x'.repeat(46)}--empresa-a--previa`,
  }
  for (const [why, host] of Object.entries(refused)) {
    assert.equal(AppHost.safeParse(host).success, false, why)
  }
  assert.equal(HostLabel.safeParse('estoque--metal-nobre--previa').success, false)
  assert.equal(PreviewHost.safeParse('estoque--metal-nobre').success, false)
  assert.equal(AppHost.safeParse('estoque--metal-nobre').success, true)
  assert.equal(AppHost.safeParse('estoque--metal-nobre--previa').success, true)
})

test('teste: o host é o rótulo e a marca; o nome com acento e espaço vira slug e dois apelidos não colidem', () => {
  const acme = hostLabelOf({
    name: 'Controle de Estoque Ação',
    nickname: CompanyNickname.parse('acme'),
  })
  const beta = hostLabelOf({
    name: 'Controle de Estoque Ação',
    nickname: CompanyNickname.parse('beta'),
  })
  assert.ok(acme && beta)
  assert.deepEqual(testAppOf(acme), {
    worker: 'teste-controle-de-estoque-acao--acme',
    label: 'controle-de-estoque-acao--acme--teste',
  })
  assert.notEqual(testAppOf(acme)?.label, testAppOf(beta)?.label)
  assert.notEqual(testAppOf(acme)?.worker, testAppOf(beta)?.worker)
})

test('teste: todo rótulo que o Hub grava cabe com a marca em 63, e a porta lê o mesmo Worker do host', () => {
  const nickname = CompanyNickname.parse('a'.repeat(30))
  const label = hostLabelOf({ name: 'x'.repeat(200), nickname })
  assert.ok(label)
  const app = testAppOf(label)
  assert.ok(app)
  assert.ok(app.label.length <= 63)
  assert.deepEqual(testAppOfHost(`${app.label}.conexusapp.tech`, 'conexusapp.tech'), app)
  assert.equal(testAppOf(HostLabel.parse(`${'x'.repeat(46)}--empresa-a`)), undefined)
})

test('teste: a porta só lê um host de três partes com a marca, um nível abaixo do domínio', () => {
  for (const host of [
    'conexusapp.tech',
    'tarefas--acme.conexusapp.tech',
    'tarefas--teste.conexusapp.tech',
    'tarefas--acme--previa.conexusapp.tech',
    'x.tarefas--acme--teste.conexusapp.tech',
    '--acme--teste.conexusapp.tech',
    'tarefas--acme--teste.conexusapp.tech.evil.test',
    'tarefas--acme--teste.other.tech',
    'a--b--c--teste.conexusapp.tech',
  ]) {
    assert.equal(testAppOfHost(host, 'conexusapp.tech'), undefined, host)
  }
  assert.equal(TestHost.safeParse('estoque--acme--previa').success, false)
  assert.equal(AppHost.safeParse('estoque--acme--teste').success, false)
})

test('apelido: a sugestão vem do nome da empresa; as palavras do Conexus são reservadas', () => {
  assert.equal(suggestedNickname('Metal Nobre Ltda.'), 'metal-nobre-ltda')
  assert.equal(suggestedNickname('Empresa A'), 'empresa-a')
  assert.equal(suggestedNickname('AB'), '')
  assert.equal(suggestedNickname('Uma Empresa de Nome Muito Comprido S.A.').length, 30)
  assert.equal(isReservedNickname(CompanyNickname.parse('conexus')), true)
  assert.equal(isReservedNickname(CompanyNickname.parse('teste')), true)
  // Words #2136 reserves ahead of their screen at the root.
  for (const word of ['assets', 'settings', 'welcome']) {
    assert.equal(isReservedNickname(CompanyNickname.parse(word)), true, word)
  }
  // A word other products keep for their own pages.
  assert.equal(isReservedNickname(CompanyNickname.parse('billing')), true)
  // A word an institutional site at the domain's root may take.
  assert.equal(isReservedNickname(CompanyNickname.parse('pricing')), true)
  assert.equal(isReservedNickname(CompanyNickname.parse('acme-teste')), false)
  assert.equal(isReservedNickname(NICK), false)
})

test('the address name of a Projeto is the first part of its label', () => {
  assert.equal(projectAddressNameOf(HostLabel.parse('acao-vendas--empresa-a')), 'acao-vendas')
  const longest = hostLabelOf({ name: 'x'.repeat(100), nickname: CompanyNickname.parse('abc') })
  assert.ok(longest !== undefined)
  assert.equal(projectAddressNameOf(longest), 'x'.repeat(50))
  for (const refused of ['', 'a--b', '-a', 'Pedidos', 'x'.repeat(51)]) {
    assert.equal(ProjectAddressName.safeParse(refused).success, false, refused)
  }
})

function slug(name: string, taken: string[] = [], connectorId = 'sankhya') {
  return connectionSlugOf({ name, connectorId, taken: new Set(taken) })
}

test('a connection slug is its name, then the connector and its name, then a number', () => {
  assert.equal(slug('Matriz São Paulo'), 'matriz-sao-paulo')
  assert.equal(slug('Matriz', ['matriz']), 'sankhya-matriz')
  assert.equal(slug('Matriz', ['matriz', 'sankhya-matriz']), 'sankhya-matriz-2')
  assert.equal(slug('Matriz', ['matriz', 'sankhya-matriz', 'sankhya-matriz-2']), 'sankhya-matriz-3')
})

test('a connection name with no letter or digit takes the connector as its slug', () => {
  assert.equal(slug('!!!', [], 'google-agenda'), 'google-agenda')
  assert.equal(slug('!!!', ['google-agenda'], 'google-agenda'), 'google-agenda-2')
})

test('every slug of a long name fits in 40 characters, with no hyphen at an end', () => {
  const name = `${'a'.repeat(39)} bcd`
  const first = slug(name)
  const second = slug(name, [first])
  const third = slug(name, [first, second])
  assert.equal(first, 'a'.repeat(39))
  assert.equal(second, `sankhya-${'a'.repeat(32)}`)
  assert.equal(third, `sankhya-${'a'.repeat(30)}-2`)
  for (const made of [first, second, third]) assert.ok(ConnectionSlug.safeParse(made).success, made)
})
