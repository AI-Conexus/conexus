import assert from 'node:assert/strict'
import { test } from 'node:test'
import { continued, get, nextLinkOf, responseHeaders, toRequest } from '@conexus/connector-sdk'
import { armazem } from './test-connector.ts'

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
