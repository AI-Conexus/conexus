/** The value, or a thrown error naming what was missing: for a lookup that the code before it guarantees. */
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) throw new Error(`${what} is missing`)
  return value
}
