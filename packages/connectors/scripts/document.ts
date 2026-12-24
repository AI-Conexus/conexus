// A provider's documentation as it is read: fetched from its address, taken as an OpenAPI file or as
// text, and searched for the words a fact quotes. It is data, never run or obeyed.
import { parse } from 'yaml'
import { Refused } from './facts.ts'
import { Api } from './openapi.ts'

/** An OpenAPI file, or any other text (a page of a portal, a Markdown file). */
export type Document = { api: Api } | { text: string }

export function parseDocument(bytes: string): Document {
  let value: unknown
  try {
    value = parse(bytes, { maxAliasCount: 1000 })
  } catch {
    return { text: bytes }
  }
  const api = Api.safeParse(value)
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

export function holds(document: Document, excerpt: string): boolean {
  const text = 'api' in document ? strings(document.api).join('\n') : document.text
  return plain(text).includes(plain(excerpt))
}

/** A file of a GitHub page is read from its raw address; the address recorded stays the page's. */
function downloadOf(address: string): string {
  return address.replace(
    /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\//,
    'https://raw.githubusercontent.com/$1/$2/',
  )
}

export async function download(address: string): Promise<string> {
  const answer = await fetch(downloadOf(address), { signal: AbortSignal.timeout(60_000) })
  if (!answer.ok) throw new Refused(`${address} answered ${answer.status}`)
  return answer.text()
}
