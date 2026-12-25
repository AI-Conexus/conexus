// The double of the invented system's PAGE read: 45 installments unless a test says how many, a page by its number, a size the provider accepts.
import { SIZES } from './test-connector-page.ts'

/** What a test flips: a 500 to every page asked larger than this size, an empty third page, how many installments there are. */
export const PAGE_SWITCHES: { failAbove: number | null; thirdIsEmpty: boolean; count: number } = {
  failAbove: null,
  thirdIsEmpty: false,
  count: 45,
}

function answer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** The route `/parcelas`: a size the provider does not take is a 400, as the invented provider documents. */
export function pageLedger(switches: typeof PAGE_SWITCHES) {
  const asked: string[] = []

  function read(url: URL): Response | null {
    if (url.pathname !== '/parcelas') return null
    asked.push(url.search)
    const page = Number(url.searchParams.get('pagina') ?? 1)
    const size = Number(url.searchParams.get('tamanho') ?? 10)
    if (!SIZES.some((each) => each === size)) return answer({ error: 'tamanho' }, 400)
    if (switches.failAbove !== null && size > switches.failAbove)
      return answer({ error: 'Erro interno.' }, 500)
    const all = Array.from({ length: switches.count }, (_, at) => ({ id: at + 1 }))
    const start = (page - 1) * size
    const items = switches.thirdIsEmpty && page === 3 ? [] : all.slice(start, start + size)
    return answer({ itens: items, itens_totais: all.length })
  }

  return { read, asked: () => [...asked] }
}
