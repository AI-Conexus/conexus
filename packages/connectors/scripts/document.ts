// A provider's documentation as it is read: fetched from its address, taken as an OpenAPI file or as
// text, and searched for the words a fact quotes. It is data, never run or obeyed.
import { parseDocument as parseYaml } from 'yaml'
import { Refused } from './facts.ts'
import { Api } from './schema.ts'

/** An OpenAPI file, or any other text (a page of a portal, a Markdown file). */
export type Document = { api: Api } | { text: string }

export function parseDocument(bytes: string): Document {
  const read = parseYaml(bytes)
  if (read.errors.length > 0) return { text: bytes }
  const api = Api.safeParse(read.toJS({ maxAliasCount: 1000 }))
  return api.success ? { api: api.data } : { text: bytes }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function entity(whole: string, name: string): string {
  if (name === 'nbsp') return ' '
  if (name.startsWith('#x')) return String.fromCodePoint(Number.parseInt(name.slice(2), 16))
  if (name.startsWith('#')) return String.fromCodePoint(Number(name.slice(1)))
  return ENTITIES[name] ?? whole
}

/** A text with its markup, entities and line breaks gone, so an excerpt is found as it reads. */
function plain(text: string): string {
  return text
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[a-zA-Z/!][^>]*>/g, ' ')
    .replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, entity)
    .replace(/\s+/g, ' ')
    .trim()
}

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (value === null || typeof value !== 'object') return []
  return Object.values(value).flatMap(strings)
}

/**
 * The words are in the document as it is written or as it reads. They are never cleaned themselves:
 * a page would hold any `<word>` once its markup is gone.
 */
export function holds(document: Document, excerpt: string): boolean {
  const text = 'api' in document ? strings(document.api).join('\n') : document.text
  const words = excerpt.replace(/\s+/g, ' ').trim()
  return words !== '' && [text.replace(/\s+/g, ' '), plain(text)].some((one) => one.includes(words))
}

/** A file of a GitHub page is read from its raw address; the address recorded stays the page's. */
function downloadOf(address: string): string {
  return address.replace(
    /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\//,
    'https://raw.githubusercontent.com/$1/$2/',
  )
}

const LIMIT_MIB = 20

async function capped(answer: Response, address: string): Promise<string> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of answer.body ?? []) {
    size += chunk.byteLength
    if (size > LIMIT_MIB * 1024 * 1024) throw new Refused(`${address} is over ${LIMIT_MIB} MiB`)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export async function download(address: string): Promise<string> {
  try {
    const answer = await fetch(downloadOf(address), { signal: AbortSignal.timeout(60_000) })
    if (!answer.ok) throw new Refused(`${address} answered ${answer.status}`)
    return await capped(answer, address)
  } catch (error) {
    // `fetch` rejects a dead network with a TypeError and the deadline with a DOMException.
    if (!(error instanceof TypeError || error instanceof DOMException)) throw error
    throw new Refused(`${address}: ${error.message}`)
  }
}
