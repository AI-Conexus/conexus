// The double of the invented system's PAGE read: 45 installments, a page by its number, a size the provider accepts.
import { SIZES } from './test-connector-page.ts'

const INSTALLMENTS = Array.from({ length: 45 }, (_, at) => ({ id: at + 1 }))

/** What a test flips: a 500 to every page asked larger than this size, or an empty third page. */
export const PAGE_SWITCHES: { failAbove: number | null; thirdIsEmpty: boolean } = {
  failAbove: null,
  thirdIsEmpty: false,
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
    const start = (page - 1) * size
    const items = switches.thirdIsEmpty && page === 3 ? [] : INSTALLMENTS.slice(start, start + size)
    return answer({ itens: items, itens_totais: INSTALLMENTS.length })
  }

  return { read, asked: () => [...asked] }
}
