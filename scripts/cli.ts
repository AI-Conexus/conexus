export function option(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index === -1 ? undefined : process.argv[index + 1]
}

/** A card is any `.md` directly in `docs/steps/`: the one owner for the approval and docs checks (delivery L5). */
export const STEP_CARD = /^[^/]+\.md$/

/**
 * `frontier` is a card from before the three tracks of delivery L1, with no `Trilho:` line, or a
 * product file outside a track's own folders.
 */
export type Track = 'dados' | 'agentes-e-apps' | 'redesenho' | 'frontier'

// The old values are aliases of the L1 track they became.
const TRACK_NAMES: Record<string, Track> = {
  dados: 'dados',
  'agentes e apps': 'agentes-e-apps',
  'agentes-e-apps': 'agentes-e-apps',
  assistente: 'agentes-e-apps',
  harness: 'agentes-e-apps',
  redesenho: 'redesenho',
  desenho: 'redesenho',
}

const TRACK_LINE = new RegExp(`^Trilho: (${Object.keys(TRACK_NAMES).join('|')})(?![\\w-])`)

/**
 * The track a card declares (delivery L1): `pattern-` in the file name is Dados, or a `Trilho:` line
 * among the first five lines names one; a value that opens the line counts, so
 * "Trilho: agentes e apps. Why." is Agentes e Apps.
 */
export function declaredTrack(name: string, text: string): Track | undefined {
  if (name.startsWith('pattern-')) return 'dados'
  for (const line of text.split('\n').slice(0, 5)) {
    const value = line.match(TRACK_LINE)?.[1]
    if (value !== undefined) return TRACK_NAMES[value]
  }
  return undefined
}

export function trackOf(name: string, text: string): Track {
  return declaredTrack(name, text) ?? 'frontier'
}
