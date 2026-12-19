import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  continued,
  defineOperation,
  get,
  nextLinkOf,
  requestOf,
  responseHeaders,
  toRequest,
} from '@conexus/connector-sdk'
import { armazem } from './test-connector.ts'
import { lancamentos } from './test-connector-link.ts'

const NEXT = 'https://armazem.test/lancamentos?limit=10&marca=pos%205%2Bx&%24skip=a%20b'

function sent(link: string, path: `/${string}` = '/lancamentos', double?: string): Request {
  return toRequest(armazem, continued(get(path, { limit: 3 }), link), 'tok', double)
}

test('a continuation is sent as the provider wrote it, with the query it came with and none of the request', () => {
  const request = sent(NEXT)
  assert.equal(request.url, NEXT)
  assert.equal(request.redirect, 'error')
  assert.equal(request.headers.get('authorization'), 'Bearer tok')
})

test('a request with no continuation is built as before', () => {
  assert.equal(
    toRequest(armazem, continued(get('/lancamentos', { limit: 3 }), undefined), 'tok').url,
    'https://armazem.test/lancamentos?limit=3',
  )
})

test('a continuation leaves nothing the request would refuse: another origin, scheme, port, route, userinfo or fragment, or no URL', () => {
  for (const link of [
    'https://evil.test/lancamentos?marca=1',
    'https://armazem.test.evil.test/lancamentos',
    'http://armazem.test/lancamentos?marca=1',
    'https://armazem.test:8443/lancamentos?marca=1',
    'https://armazem.test/historico?marca=1',
    'https://armazem.test/lancamentos/../historico',
    'https://armazem.test/lancamentos/sub',
    'https://user:pass@armazem.test/lancamentos?marca=1',
    'https://armazem.test/lancamentos?marca=1#frag',
    '/lancamentos?marca=1',
    'not a url',
  ])
    assert.throws(() => sent(link), /continuation refused/, link)
})

test('a continuation is checked against the origin the request goes to, a double included', () => {
  const link = 'http://127.0.0.1:4010/lancamentos?marca=1'
  assert.equal(sent(link, '/lancamentos', 'http://127.0.0.1:4010').url, link)
  assert.throws(() => sent(NEXT, '/lancamentos', 'http://127.0.0.1:4010'), /continuation refused/)
})

test('the Link header names the next page: quoted or bare rel, among others, or none', () => {
  assert.equal(
    nextLinkOf('<https://a.test/x?p=1>; rel="prev", <https://a.test/x?p=3>; rel="next"'),
    'https://a.test/x?p=3',
  )
  assert.equal(nextLinkOf('<https://a.test/x?p=3>; rel=next; title="a, b"'), 'https://a.test/x?p=3')
  assert.equal(nextLinkOf('<https://a.test/x?p=3>; rel="last next"'), 'https://a.test/x?p=3')
  assert.equal(
    nextLinkOf('<https://a.test/x?p=1>; rel="prev", <https://a.test/x?p=9>; rel="last"'),
    undefined,
  )
  assert.equal(nextLinkOf('<https://a.test/x?p=3>'), undefined)
  assert.equal(nextLinkOf(undefined), undefined)
})

test('the response headers are lower case, scrubbed of the credential, and never carry a cookie', () => {
  const headers = new Headers({ Link: '<https://a.test/?t=SECRET>; rel="next"', ETag: '"v1"' })
  headers.append('Set-Cookie', 'a=1')
  assert.deepEqual(
    responseHeaders(headers, (text) => text.replaceAll('SECRET', '[redacted]')),
    {
      etag: '"v1"',
      link: '<https://a.test/?t=[redacted]>; rel="next"',
    },
  )
  assert.equal(
    responseHeaders(new Headers({ 'set-cookie': 'a=1' }), (text) => text),
    undefined,
  )
})

// GitHub's documented example: `/repos/octocat/Spoon-Knife/issues` continues at `/repositories/1300192/issues?page=4`.
const ISSUES = '/repos/octocat/Spoon-Knife/issues'
const GITHUB_NEXT = 'https://armazem.test/repositories/1300192/issues?page=4'

function issues(base?: `/${string}`) {
  return defineOperation({
    ...lancamentos,
    id: 'issues',
    list: {
      paging: { kind: 'LINK', link: 'link', limit: 'limit', max: 10, ...(base ? { base } : {}) },
      changed: null,
    },
    request: (input) => continued(get(ISSUES, { limit: input.limit }), input.link),
  })
}

function issuesSent(operation: ReturnType<typeof issues>, link: string, double?: string): Request {
  return toRequest(
    armazem,
    requestOf(operation, { link }, { ref: null }, new Date(0)),
    'tok',
    double,
  )
}

test("GitHub's next link at another route is refused unless the paging declares a base that holds it", () => {
  assert.throws(() => issuesSent(issues(), GITHUB_NEXT), /continuation refused/)
  assert.equal(issuesSent(issues('/'), GITHUB_NEXT).url, GITHUB_NEXT)
  assert.equal(issuesSent(issues('/repositories'), GITHUB_NEXT).url, GITHUB_NEXT)
  assert.equal(issuesSent(issues('/repositories/'), GITHUB_NEXT).url, GITHUB_NEXT)
  assert.throws(() => issuesSent(issues('/repos'), GITHUB_NEXT), /continuation refused/)
})

test('a declared base holds whole path segments only, dot segments included', () => {
  const base = issues('/repositories')
  assert.throws(
    () => issuesSent(base, 'https://armazem.test/repositories-other/1/issues'),
    /continuation refused/,
  )
  assert.throws(
    () => issuesSent(base, 'https://armazem.test/repositories/../orgs/x'),
    /continuation refused/,
  )
  assert.throws(
    () => issuesSent(base, 'https://armazem.test/repositories/%2e%2e/orgs/x'),
    /continuation refused/,
  )
})

test('a declared base never widens the origin, the scheme, the userinfo or the fragment', () => {
  const wide = issues('/')
  for (const link of [
    'https://evil.test/repositories/1300192/issues?page=4',
    'https://armazem.test.evil.test/repositories/1/issues',
    'http://armazem.test/repositories/1/issues',
    'https://armazem.test:8443/repositories/1/issues',
    'https://user:pass@armazem.test/repositories/1/issues',
    'https://armazem.test/repositories/1/issues#frag',
  ])
    assert.throws(() => issuesSent(wide, link), /continuation refused/, link)
  assert.throws(
    () => issuesSent(wide, GITHUB_NEXT, 'http://127.0.0.1:4010'),
    /continuation refused/,
  )
})

test("a base comes only from the operation's paging, never from what its request returns", () => {
  const sneaky = defineOperation({
    ...lancamentos,
    id: 'sneaky',
    request: (input) => ({
      ...continued(get(ISSUES, { limit: input.limit }), input.link),
      continuationBase: '/',
    }),
  })
  assert.throws(
    () => issuesSent(sneaky as ReturnType<typeof issues>, GITHUB_NEXT),
    /continuation refused/,
  )
})

test('a base that is no path is refused when the operation is defined', () => {
  for (const base of ['/a?b=1', '/a#c'] as const)
    assert.throws(() => issues(base), /declares a base that is no path/, base)
})
