/**
 * Reads the figure an assistant's text gives, as a person reads it: Brazilian and English writing, currency, percent
 * and the scale words of both languages. The régua grades the text the app shows (founder, 2026-12-12), so this
 * reader is the part of the grade that is code.
 */

export type Quantity = { value: number; percent: boolean; plain: boolean }

/** The scale word's factor and its writing: the language it belongs to says which separator groups thousands before it. */
type Scale = { factor: number; writing: 'pt' | 'en' | 'any' }

const SCALE_WORDS: ReadonlyMap<string, Scale> = new Map([
  ['k', { factor: 1e3, writing: 'any' }],
  ['mil', { factor: 1e3, writing: 'pt' }],
  ['thousand', { factor: 1e3, writing: 'en' }],
  ['mi', { factor: 1e6, writing: 'pt' }],
  ['milhao', { factor: 1e6, writing: 'pt' }],
  ['milhoes', { factor: 1e6, writing: 'pt' }],
  ['million', { factor: 1e6, writing: 'en' }],
  ['bi', { factor: 1e9, writing: 'pt' }],
  ['bilhao', { factor: 1e9, writing: 'pt' }],
  ['bilhoes', { factor: 1e9, writing: 'pt' }],
  ['billion', { factor: 1e9, writing: 'en' }],
])

const QUANTITY = new RegExp(
  [
    String.raw`(?<![\p{L}\p{N}_])(?<!\p{L}-)`,
    '(?<sign>[-−])?',
    String.raw`(?<currency>(?:R\$|US\$|\$|€|£)\s*)?`,
    '(?<sign2>[-−])?',
    String.raw`(?<digits>\d+(?:[.,\u00a0\u202f]\d+)*)`,
    String.raw`(?<percent>\s?%)?`,
    String.raw`(?:\s?(?<scale>mil(?:h(?:ão|ões|ao|oes))?|mi|bi|bilh(?:ão|ões|ao|oes)|thousand|million|billion|k)(?![\p{L}\p{N}]))?`,
  ].join(''),
  'giu',
)

const GROUP_SPACES = /[\u00a0\u202f]/g

const DATES = [
  /\b\d{4}-\d{2}(?:-\d{2})?\b/g,
  /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g,
  /\b\d{1,2}\/\d{4}\b/g,
]
const LIST_MARKER = /^[ \t]*\d+[.)](?=\s)/gm
const ORDINALS = /\d+(?:[ºª°]|(?:st|nd|rd|th)\b)/gi

function blank(text: string, pattern: RegExp): string {
  return text.replace(pattern, (found) => ' '.repeat(found.length))
}

function groupsOfThree(token: string, separator: string): boolean {
  const [head = '', ...rest] = token.split(separator)
  return /^\d{1,3}$/.test(head) && rest.every((group) => /^\d{3}$/.test(group))
}

function parseMixedSeparators(token: string): number | null {
  const decimal = token.lastIndexOf(',') > token.lastIndexOf('.') ? ',' : '.'
  const group = decimal === ',' ? '.' : ','
  const parts = token.split(decimal)
  const [whole = '', fraction = ''] = parts
  if (parts.length !== 2 || !groupsOfThree(whole, group)) return null
  return Number(`${whole.split(group).join('')}.${fraction}`)
}

function parseOneSeparator(
  token: string,
  separator: string,
  scale: Scale | undefined,
): number | null {
  const parts = token.split(separator)
  if (parts.length > 2) return groupsOfThree(token, separator) ? Number(parts.join('')) : null
  const [head = '', tail = ''] = parts
  if (
    groupsHere(separator, scale) &&
    tail.length === 3 &&
    head.length <= 3 &&
    !head.startsWith('0')
  ) {
    return Number(head + tail)
  }
  return Number(`${head}.${tail}`)
}

/**
 * Whether a lone separator may group thousands. Without a scale word it may. After one, only the separator that its
 * language groups with may: "1.500 mil" is 1.5 million (pt-BR groups with the dot), "1,500 mil" is 1.5 thousand, and
 * "1,500 thousand" is 1.5 million (English groups with the comma). A scale word of no language ("k") never groups.
 */
function groupsHere(separator: string, scale: Scale | undefined): boolean {
  if (scale === undefined) return true
  return (
    (scale.writing === 'pt' && separator === '.') || (scale.writing === 'en' && separator === ',')
  )
}

/**
 * One written number, without sign, currency or scale. Both separators present: the last one is the decimal point.
 * One separator, repeated: it groups thousands. One separator, once: it groups thousands when exactly three digits
 * follow a head of one to three digits that does not start with zero ("1.234" and "1,234" are 1234, "0,123" is
 * 0.123), and is the decimal point otherwise. Null when the groups are not groups of three ("1.2.3"). A scale word
 * follows the number (`scale`): the separator the scale word's language does not group with is the decimal point
 * whatever follows it ("1,234 milhão" is 1.234 million, "2.345 billion" is 2.345 billion), and the one it groups
 * with follows the rule above ("1.500 mil" is 1.5 million, "1.5 mil" is 1500).
 */
export function parseQuantity(raw: string, scale?: Scale): number | null {
  const token = raw.replace(GROUP_SPACES, '')
  if (!/^\d+(?:[.,]\d+)*$/.test(token)) return null
  const dots = token.split('.').length - 1
  const commas = token.split(',').length - 1
  if (dots > 0 && commas > 0) return parseMixedSeparators(token)
  const separator = dots > 0 ? '.' : commas > 0 ? ',' : null
  return separator === null ? Number(token) : parseOneSeparator(token, separator, scale)
}

function scaleOf(word: string | undefined): Scale | undefined {
  if (word === undefined) return undefined
  const folded = word.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  return SCALE_WORDS.get(folded)
}

/** Every quantity of a text, in order. Dates, list numbers, ordinals ("1º", "3rd") and identifiers (a leading zero, or glued to letters) are no quantity. */
export function quantitiesIn(text: string): Quantity[] {
  const scanned = [...DATES, LIST_MARKER, ORDINALS].reduce(blank, text)
  const found: Quantity[] = []
  for (const match of scanned.matchAll(QUANTITY)) {
    const { sign, sign2, currency, digits = '', percent, scale } = match.groups ?? {}
    if (/^0\d+$/.test(digits)) continue
    const word = scaleOf(scale)
    const parsed = parseQuantity(digits, word)
    if (parsed === null) continue
    const magnitude = word === undefined ? parsed : Number((parsed * word.factor).toPrecision(15))
    found.push({
      value: sign || sign2 ? -magnitude : magnitude,
      percent: percent !== undefined,
      plain: !currency && !percent && scale === undefined && /^\d+$/.test(digits),
    })
  }
  return found
}

const MARKER = /^\s*(?:resposta|answer)\s*:\s*(.*)$/i

/**
 * The part of the text that is the answer: the last line that starts with "Resposta:" or "Answer:" (emphasis marks
 * ignored), without the marker, or the lines after the marker when nothing follows it on its line; the whole text
 * when no line has a marker.
 */
export function answerSegment(text: string): string {
  const lines = text.split('\n').map((line) => line.replace(/[*_`]/g, ''))
  const at = lines.findLastIndex((line) => MARKER.test(line))
  if (at < 0) return text
  const same = MARKER.exec(lines[at] ?? '')?.[1] ?? ''
  return same.trim() === '' ? lines.slice(at + 1).join('\n') : same
}

const YEARS = { from: 1900, to: 2100 }

function isYear(quantity: Quantity): boolean {
  return (
    quantity.plain &&
    Number.isInteger(quantity.value) &&
    quantity.value >= YEARS.from &&
    quantity.value <= YEARS.to
  )
}

/**
 * The quantities that can be the answer: those of the answer segment, minus a bare year when another quantity is
 * there ("Em 2026, o total foi R$ 1.200,00"), minus the figures the question itself holds when another is there
 * ("Over the last 180 days, the rate was 85.5%": the period is the question's, not the answer).
 */
export function answerQuantities(text: string, asked = ''): Quantity[] {
  const all = quantitiesIn(answerSegment(text))
  const kept = all.filter((quantity) => !isYear(quantity))
  const pool = kept.length > 0 ? kept : all
  const given = new Set(quantitiesIn(asked).map((quantity) => quantity.value))
  const fresh = pool.filter((quantity) => !given.has(quantity.value))
  return fresh.length > 0 ? fresh : pool
}

/**
 * The number the text gives as its answer. With several quantities it is the first one: a text that answers with a
 * figure puts it before the figures around it, and `among` says how many there were so a reader of a wrong grade
 * can tell a wrong figure from a right one that came second. Null when the segment has no quantity.
 */
export function answerNumber(text: string, asked = ''): { value: number; among: number } | null {
  const [first, ...others] = answerQuantities(text, asked)
  return first === undefined ? null : { value: first.value, among: others.length + 1 }
}

/** Whether two figures are the same within a tolerance relative to the wanted one. */
export function sameValue(got: number, want: number, tolerance: number): boolean {
  return Math.abs(got - want) <= Math.max(tolerance, 1e-9) * Math.abs(want)
}
