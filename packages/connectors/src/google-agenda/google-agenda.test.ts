import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { requestOf, sourceOf, toRequest } from '@conexus/connector-sdk'
import { runConformance, tableReachOf, walkTable } from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { googleAgenda } from './definition.ts'
import { googleAgendaFake } from './fake.ts'
import { eventos } from './operations/eventos.ts'
import { recordedEvents, recording } from './recordings.ts'

runConformance(googleAgenda, googleAgendaFake())

const Marked = z.object({ items: z.array(z.looseObject({ id: z.string(), updated: z.string() })) })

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

  it('lê a página sem eventos como o Google a mandou: uma lista vazia, sem página seguinte', () => {
    const answered = eventos.answer(recording('eventos-vazia'))
    assert.deepEqual(answered, { kind: 'OK', value: { linhas: [], temMais: false }, empty: true })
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

describe('a tabela Eventos', () => {
  const table = googleAgenda.tables?.declared.find((each) => sourceOf(each) === 'eventos')

  async function rows() {
    assert.ok(table, 'o conector declara a tabela')
    return walkTable(await tableReachOf(googleAgenda, googleAgendaFake()), table)
  }

  it('segue o que mudou desde um instante, com a chave `id` e a credencial que a cópia pode levar', () => {
    assert.equal(googleAgenda.auth.credentialClass, 'SHAREABLE')
    assert.deepEqual(
      [table?.name, table?.key, table?.mode, table?.history],
      ['eventos', ['id'], { kind: 'CHANGED', column: 'updated', registry: true }, false],
    )
  })

  it('a série semanal com uma data movida e outra cancelada dá três linhas', async () => {
    const series = (await rows()).filter(
      (row) => row.recurrence !== null || row.recurring_event_id !== null,
    )
    assert.deepEqual(
      series.map((row) => [row.status, row.original_start_at]),
      [
        ['confirmed', null],
        ['confirmed', '2026-12-15T15:00:00-03:00'],
        ['cancelled', '2026-12-22T15:00:00-03:00'],
      ],
    )
    assert.deepEqual(JSON.parse(series[0]?.recurrence ?? ''), ['RRULE:FREQ=WEEKLY;COUNT=5'])
  })

  it('o evento de dia inteiro vai nas colunas de data, e o de hora marcada nas de instante', async () => {
    const all = await rows()
    const day = all.find((row) => row.start_date !== null)
    assert.deepEqual(
      [day?.start_date, day?.end_date, day?.start_at, day?.start_time_zone],
      ['2026-12-10', '2026-12-11', null, null],
    )
    const timed = all.find((row) => row.start_at !== null)
    assert.deepEqual([timed?.start_date, timed?.start_time_zone], [null, 'America/Sao_Paulo'])
  })

  it('pede `transparency` e `visibility` ao Google, e o que não veio fica vazio', async () => {
    const request = requestOf(eventos, { maxResults: 1 }, { ref: null }, new Date())
    const fields = new URL(toRequest(googleAgenda, request, 'k').url).searchParams.get('fields')
    assert.match(fields ?? '', /[(,]transparency,visibility[,)]/)
    const [first] = await rows()
    assert.deepEqual([first?.transparency, first?.visibility], [null, null])
  })

  it('o evento criado no ano 0000 chega com `created` vazio, sem parar a tabela', async () => {
    assert.ok(table)
    const fake = googleAgendaFake()
    const [marked] = Marked.parse(recording('eventos-livre-particular').body).items
    assert.ok(marked)
    fake.write({ ...marked, created: '0000-12-29T00:00:00.000Z' }, Date.parse(marked.updated))
    const all = await walkTable(await tableReachOf(googleAgenda, fake), table)
    const row = all.find((each) => each.id === marked.id)
    assert.deepEqual([row?.created, row?.updated], [null, marked.updated])
  })

  it('o evento gravado como livre e particular chega nas duas colunas', async () => {
    assert.ok(table)
    const fake = googleAgendaFake()
    const [marked] = Marked.parse(recording('eventos-livre-particular').body).items
    assert.ok(marked)
    fake.write(marked, Date.parse(marked.updated))
    const all = await walkTable(await tableReachOf(googleAgenda, fake), table)
    const row = all.find((each) => each.id === marked.id)
    assert.deepEqual([row?.transparency, row?.visibility], ['transparent', 'private'])
  })
})

describe('o login', () => {
  it('pede só ler os eventos: openid, e-mail e calendar.events.readonly', () => {
    assert.equal(googleAgenda.auth.kind, 'oauth2_code')
    const params =
      googleAgenda.auth.kind === 'oauth2_code' ? googleAgenda.auth.authorize.params : {}
    assert.equal(
      params.scope,
      'openid email https://www.googleapis.com/auth/calendar.events.readonly',
    )
  })
})
