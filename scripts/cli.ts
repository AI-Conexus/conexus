export function option(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index === -1 ? undefined : process.argv[index + 1]
}

/** `frontier` is a product file outside a track's own folders. */
export type Track = 'dados' | 'agentes-e-apps' | 'redesenho' | 'frontier'
