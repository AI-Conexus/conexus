// The double of the invented system's LINK reads: 25 entries in pages, the next page's full URL in the body or in the `Link` header.
const ENTRIES = Array.from({ length: 25 }, (_, at) => ({ id: at + 1 }))

const ORIGIN = 'https://armazem.test'

/** What a test flips: where the next link points, whether the second page links to itself, is empty, or is refused. */
export const LINK_SWITCHES = {
  linkOrigin: ORIGIN,
  secondLinksToItself: false,
  secondIsEmpty: false,
  refuseSecondPage: false,
}

function answer(body: unknown, headers: Record<string, string> = {}, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

/** The routes `/lancamentos` (the link in the body) and `/historico` (the link in the header), by the switches the double holds. */
export function linkLedger(switches: typeof LINK_SWITCHES) {
  // each request a link page got, as the URL came
  const pages: string[] = []

  /** The entries after the place `marca` names (opaque to the caller, with characters a rebuilt query would change), and the link to the page that follows. */
  function entries(url: URL): Readonly<{ items: typeof ENTRIES; next: string | null }> {
    pages.push(`${url.pathname}${url.search}`)
    const marca = url.searchParams.get('marca')
    const start = marca === null ? 0 : Number(marca.replace(/^pos (\d+)\+x$/, '$1'))
    const size = Number(url.searchParams.get('limit') ?? 10)
    const second = start === size && start > 0
    const items = switches.secondIsEmpty && second ? [] : ENTRIES.slice(start, start + size)
    const after = start + items.length
    const gap = switches.secondIsEmpty && second ? start + size : after
    const point = switches.secondLinksToItself && second ? start : gap
    const more = (switches.secondIsEmpty && second) || after < ENTRIES.length
    const next = `${switches.linkOrigin}${url.pathname}?limit=${size}&marca=${encodeURIComponent(`pos ${point}+x`)}`
    return { items, next: more ? next : null }
  }

  function read(url: URL): Response | null {
    if (url.pathname !== '/lancamentos' && url.pathname !== '/historico') return null
    const { items, next } = entries(url)
    if (switches.refuseSecondPage && url.searchParams.has('marca'))
      return answer(
        { code: 'NO_PERMISSION', message: 'Recusado.', details: 'Pelo dublê.' },
        {},
        403,
      )
    if (url.pathname === '/lancamentos')
      return answer({ items, ...(next === null ? {} : { proxima: next }) })
    const prev = `<${ORIGIN}/historico?limit=1&marca=x>; rel="prev"`
    return answer({ items }, next === null ? {} : { link: `${prev}, <${next}>; rel="next"` })
  }

  return { read, pages: () => [...pages] }
}
