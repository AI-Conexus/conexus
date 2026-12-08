import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { requestOf, toRequest } from '@conexus/connector-sdk'
import { runConformance } from '@conexus/connector-sdk/testing'
import { googleAgenda } from './definition.ts'
import { googleAgendaFake } from './fake.ts'
import { eventos } from './operations/eventos.ts'
import { recordedEvents, recording } from './recordings.ts'

runConformance(googleAgenda, googleAgendaFake())

describe('a leitura de eventos', () => {
  it('pede só os campos que guarda: nenhum convidado, organizador, criador ou descrição', () => {
    const request = requestOf(eventos, { maxResults: 1 }, { ref: null }, new Date())
    const url = new URL(toRequest(googleAgenda, request, 'k').url)
    assert.equal(url.pathname, '/calendar/v3/calendars/primary/events')
    assert.equal(url.searchParams.get('showDeleted'), 'true')
    assert.equal(url.searchParams.get('singleEvents'), 'false')
    assert.doesNotMatch(url.searchParams.get('fields') ?? '', /attendees|organizer|creator|desc/)
    for (const event of recordedEvents())
      for (const field of ['attendees', 'organizer', 'creator', 'description'])
        assert.equal(field in event, false, field)
  })

  it('lê a página gravada como o Google a mandou, com o cursor da seguinte', () => {
    const answered = eventos.answer(recording('eventos-completa-1'))
    assert.equal(answered.kind, 'OK')
    if (answered.kind !== 'OK') return
    assert.deepEqual(answered.value.linhas, recording('eventos-completa-1').body.items)
    assert.equal(answered.value.temMais, true)
    assert.equal(answered.value.seguinte, recording('eventos-completa-1').body.nextPageToken)
    const last = eventos.answer(recording('eventos-completa-4'))
    assert.equal(last.kind === 'OK' && last.value.temMais, false)
  })

  it('traz o evento apagado como cancelado', () => {
    const answered = eventos.answer(recording('eventos-apagado'))
    assert.equal(answered.kind, 'OK')
    if (answered.kind !== 'OK') return
    assert.deepEqual(
      answered.value.linhas.map((row) => Reflect.get(Object(row), 'status')),
      ['cancelled'],
    )
  })

  it('diz o motivo do Google na recusa sem o escopo da agenda', () => {
    const answered = eventos.answer(recording('recusa-sem-escopo'))
    assert.equal(answered.kind, 'AUTH_REFUSED')
    if (answered.kind !== 'AUTH_REFUSED') return
    assert.equal(answered.native.code, 'insufficientPermissions')
  })

  // The reasons come from Google's error guide, not from a recording: provoking the limit was refused.
  it('trata o 403 de limite de chamadas como espera', () => {
    for (const reason of ['rateLimitExceeded', 'userRateLimitExceeded']) {
      const body = { error: { code: 403, errors: [{ reason }] } }
      assert.equal(eventos.answer({ status: 403, body }).kind, 'BUSY', reason)
    }
  })
})
