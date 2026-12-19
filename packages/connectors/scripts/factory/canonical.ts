import { createHash } from 'node:crypto'

/** A refusal the Factory explains to the person who ran it; the command prints it and exits 1. */
export class Refused extends Error {}

/** JSON with every object's keys sorted, so two writers of the same content write the same bytes. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`
  return JSON.stringify(value)
}

export function sha256(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex')
}

export function digestOf(value: unknown): string {
  return sha256(canonical(value))
}
