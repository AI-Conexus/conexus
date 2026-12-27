import { ModelId } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { COMPANY } from '../../../platform/fixtures.ts'
import { i18n } from '../../../platform/i18n.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import type { Answers, View } from '../test-hub.tsx'
import { choose, modelHub } from '../test-hub.tsx'

const server = hubServer()

function open(shown: View, answers: Answers = {}) {
  const hub = modelHub(shown, answers)
  server.use(...hub.handlers)
  const conexus = createConexus(
    createMemoryHistory({ initialEntries: [`/${COMPANY.nickname}/settings/model-accounts`] }),
  )
  render(<Conexus conexus={conexus} />)
  return hub
}

function view(fields: Partial<View> = {}): View {
  return {
    company: [],
    mine: [],
    order: [],
    kinds: [],
    connected: { mine: [], company: ['anthropic', 'mistral', 'openai'] },
    mayManage: true,
    ...fields,
  }
}

async function addModel(label: string) {
  await choose(screen.getByLabelText('Modelo da troca'), label)
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar à fila' }))
  expect(await screen.findByLabelText(`Tirar ${label}`)).toBeTruthy()
}

const OPUS = ModelId.parse('anthropic/claude-opus-4')
const SONNET = ModelId.parse('anthropic/claude-sonnet-4')
const GPT = ModelId.parse('openai/gpt-5')

test("in English the switch's model picker is named in English for a screen reader", async () => {
  await i18n.changeLanguage('en')
  open(view())
  const section = await screen.findByRole('region', { name: 'Automatic switch' })
  expect(within(section).getByRole('combobox', { name: /^Switch model/ })).toBeTruthy()
  expect(within(section).queryByRole('combobox', { name: /Modelo da troca/ })).toBeNull()
})

test('Troca automática: cada mudança salva uma vez, sobre o que a tela mostra, e nenhum Salvar', async () => {
  const shown = view()
  const { sent } = open(shown)
  const section = await screen.findByRole('region', { name: 'Troca automática' })
  expect(within(section).getByText('Nenhum modelo na fila')).toBeTruthy()
  expect(within(section).queryByRole('button', { name: /Salvar/ })).toBeNull()

  await addModel('Claude Sonnet 4')
  await waitFor(() => expect(shown.fallback?.chain).toEqual([SONNET]))
  await addModel('GPT 5')
  await waitFor(() => expect(shown.fallback?.chain).toEqual([SONNET, GPT]))
  fireEvent.click(await screen.findByLabelText('Subir GPT 5'))
  await waitFor(() => expect(shown.fallback?.chain).toEqual([GPT, SONNET]))
  fireEvent.click(await screen.findByRole('switch', { name: /Trocar para o próximo modelo/ }))
  await waitFor(() => expect(shown.fallback?.enabled).toBe(true))
  fireEvent.click(await screen.findByLabelText('Tirar Claude Sonnet 4'))
  await waitFor(() => expect(shown.fallback?.chain).toEqual([GPT]))

  function value(enabled: boolean, chain: ModelId[]) {
    return { fallback: { enabled, chain } }
  }
  expect(sent.map((one) => one.body)).toEqual([
    { from: value(false, []), set: value(false, [SONNET]) },
    { from: value(false, [SONNET]), set: value(false, [SONNET, GPT]) },
    { from: value(false, [SONNET, GPT]), set: value(false, [GPT, SONNET]) },
    { from: value(false, [GPT, SONNET]), set: value(true, [GPT, SONNET]) },
    { from: value(true, [GPT, SONNET]), set: value(true, [GPT]) },
  ])
  expect(
    (await screen.findByRole('switch', { name: /Trocar para o próximo modelo/ })).getAttribute(
      'aria-checked',
    ),
  ).toBe('true')
})

test('Troca automática: os controles ficam desabilitados até a resposta, e o foco volta à seta usada', async () => {
  const held = Promise.withResolvers<void>()
  const shown = view({ fallback: { enabled: true, chain: [SONNET, GPT] } })
  const { sent } = open(shown)
  const up = await screen.findByLabelText('Subir GPT 5')
  server.use(
    http.put('*/model-fallback', async () => {
      await held.promise
      return undefined
    }),
  )
  up.focus()
  fireEvent.click(up)
  await waitFor(() => expect(screen.getByLabelText('Tirar GPT 5')).toHaveProperty('disabled', true))
  expect(screen.getByRole('switch', { name: /Trocar/ }).getAttribute('aria-disabled')).toBe('true')
  held.resolve()
  await waitFor(() => expect(sent).toHaveLength(1))
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Descer GPT 5')))
})

test('Troca automática: recusada, relê, mostra o salvo, diz sob a linha clicada e espera "Ver como está agora"', async () => {
  const shown = view({ fallback: { enabled: true, chain: [GPT, OPUS] } })
  const { sent } = open(shown, { fallback: () => refusal('WRITE_STALE') })
  fireEvent.click(await screen.findByLabelText('Tirar GPT 5'))
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toBe('Isto mudou depois que você abriu. Sua alteração não foi salva.')
  expect(sent.map((one) => one.body)).toEqual([
    {
      from: { fallback: { enabled: true, chain: [GPT, OPUS] } },
      set: { fallback: { enabled: true, chain: [OPUS] } },
    },
  ])
  const remove = await screen.findByLabelText('Tirar GPT 5')
  expect(alert.closest('li')).toBe(remove.closest('li'))
  expect(remove).toHaveProperty('disabled', true)
  fireEvent.click(screen.getByRole('button', { name: 'Ver como está agora' }))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(remove).toHaveProperty('disabled', false)
})

test('Troca automática: a resposta cortada diz que não confirmou e volta ao salvo', async () => {
  const shown = view({ fallback: { enabled: false, chain: [GPT] } })
  open(shown, { fallback: () => new HttpResponse('{"enabled"', { status: 200 }) })
  fireEvent.click(await screen.findByRole('switch', { name: /Trocar/ }))
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Não confirmamos a mudança. Veja a lista.',
  )
  await waitFor(() =>
    expect(screen.getByRole('switch', { name: /Trocar/ }).getAttribute('aria-checked')).toBe(
      'false',
    ),
  )
})

test('Troca automática: uma frase liga a fila das contas à fila da troca', async () => {
  open(view())
  const section = await screen.findByRole('region', { name: 'Troca automática' })
  expect(section.textContent).toContain(
    'O Conexus e os agentes da empresa tentam as contas nesta ordem',
  )
  expect(section.textContent).toContain(
    'quando as contas de um modelo acabam, a conversa segue com o próximo modelo da fila',
  )
})

const SWITCH = /Trocar para o próximo modelo/

test('Troca automática: o foco não é tomado ao abrir e volta à chave depois de ligá-la', async () => {
  const shown = view({ fallback: { enabled: false, chain: [SONNET] } })
  const { sent } = open(shown)
  const chave = await screen.findByRole('switch', { name: SWITCH })
  expect(document.activeElement).not.toBe(chave)
  fireEvent.click(chave)
  await waitFor(() => expect(sent).toHaveLength(1))
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('switch', { name: SWITCH })),
  )
  expect(screen.getByRole('switch', { name: SWITCH }).getAttribute('aria-checked')).toBe('true')
})

test('Troca automática: depois da chave, o foco de uma seta fica na seta e não volta à chave', async () => {
  const shown = view({ fallback: { enabled: false, chain: [SONNET, GPT] } })
  const { sent } = open(shown)
  fireEvent.click(await screen.findByRole('switch', { name: SWITCH }))
  await waitFor(() => expect(sent).toHaveLength(1))
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('switch', { name: SWITCH })),
  )
  const down = await screen.findByLabelText('Descer Claude Sonnet 4')
  await waitFor(() => expect(down).toHaveProperty('disabled', false))
  down.focus()
  fireEvent.click(down)
  await waitFor(() => expect(sent).toHaveLength(2))
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByLabelText('Subir Claude Sonnet 4')),
  )
})

test('Troca automática: descer troca com o próximo, diz o lugar novo e mostra a posição de cada modelo', async () => {
  const shown = view({ fallback: { enabled: true, chain: [SONNET, GPT] } })
  const { sent } = open(shown)
  const list = within(await screen.findByRole('region', { name: 'Troca automática' })).getByRole(
    'list',
  )
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((one) => one.textContent?.[0]),
  ).toEqual(['1', '2'])
  expect(screen.getByLabelText('Subir Claude Sonnet 4')).toHaveProperty('disabled', true)
  expect(screen.getByLabelText('Descer GPT 5')).toHaveProperty('disabled', true)
  fireEvent.click(screen.getByLabelText('Descer Claude Sonnet 4'))
  await waitFor(() =>
    expect(sent.map((one) => one.body)).toEqual([
      {
        from: { fallback: { enabled: true, chain: [SONNET, GPT] } },
        set: { fallback: { enabled: true, chain: [GPT, SONNET] } },
      },
    ]),
  )
  // The status region is on the page before the move is answered, empty until then.
  const status = within(screen.getByRole('region', { name: 'Troca automática' })).getByRole(
    'status',
  )
  await waitFor(() =>
    expect(status.textContent).toBe('Claude Sonnet 4 agora é a 2ª da fila da troca.'),
  )
})

test('Troca automática: uma mudança recusada não deixa foco nem frase para a próxima', async () => {
  let recusar = true
  const shown = view({ fallback: { enabled: true, chain: [GPT, OPUS] } })
  open(shown, { fallback: () => (recusar ? refusal('WRITE_STALE') : undefined) })
  fireEvent.click(await screen.findByLabelText('Descer GPT 5'))
  await screen.findByRole('alert')
  recusar = false
  fireEvent.click(screen.getByRole('button', { name: 'Ver como está agora' }))
  await addModel('Claude Sonnet 4')
  expect(
    within(screen.getByRole('region', { name: 'Troca automática' })).getByRole('status')
      .textContent,
  ).toBe('')
})

test('Troca automática: só adiciona um modelo escolhido e que ainda não está na fila, e o campo esvazia', async () => {
  const shown = view({ fallback: { enabled: true, chain: [GPT] } })
  const { sent } = open(shown)
  const add = await screen.findByRole('button', { name: 'Adicionar à fila' })
  expect(add).toHaveProperty('disabled', true)
  await choose(screen.getByLabelText('Modelo da troca'), 'GPT 5')
  expect(add).toHaveProperty('disabled', true)
  await choose(screen.getByLabelText('Modelo da troca'), 'Claude Opus 4')
  expect(add).toHaveProperty('disabled', false)
  fireEvent.click(add)
  await waitFor(() => expect(sent).toHaveLength(1))
  await waitFor(() => expect(add).toHaveProperty('disabled', true))
  expect(screen.getByLabelText('Modelo da troca').textContent).not.toContain('Opus')
})

test('Troca automática: com a fila cheia, mais um modelo não entra', async () => {
  const full = Array.from({ length: 50 }, (_, one) => ModelId.parse(`openai/modelo-${one}`))
  open(view({ fallback: { enabled: true, chain: full } }))
  const add = await screen.findByRole('button', { name: 'Adicionar à fila' })
  await choose(screen.getByLabelText('Modelo da troca'), 'Claude Opus 4')
  expect(add).toHaveProperty('disabled', true)
})

test('Troca automática: quem não gerencia lê os nomes dos modelos, não os ids', async () => {
  open(view({ mayManage: false, fallback: { enabled: true, chain: [SONNET, GPT] } }))
  expect(await screen.findByText('Ligada: Claude Sonnet 4, GPT 5')).toBeTruthy()
})

test('Troca automática: depois de tirar ou adicionar, o foco fica na seção e não se perde', async () => {
  const shown = view({ fallback: { enabled: true, chain: [SONNET, GPT] } })
  const { sent } = open(shown)
  const section = await screen.findByRole('region', { name: 'Troca automática' })
  expect(section.getAttribute('tabindex')).toBe('-1')
  fireEvent.click(await screen.findByLabelText('Tirar GPT 5'))
  await waitFor(() => expect(sent).toHaveLength(1))
  await waitFor(() => expect(document.activeElement).toBe(section))
  section.blur()
  await addModel('Claude Opus 4')
  await waitFor(() => expect(document.activeElement).toBe(section))
})
