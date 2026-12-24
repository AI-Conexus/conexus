// What the check has to say: red, to answer, answered, or not checked. Nothing it did not check is
// silent.
export type Finding = {
  level: 'RED' | 'ASK' | 'ANSWERED' | 'NOT CHECKED'
  where: string
  what: string
}
export type Said = Omit<Finding, 'where'>

export function red(what: string): Said {
  return { level: 'RED', what }
}

export function unchecked(what: string): Said {
  return { level: 'NOT CHECKED', what }
}

export function at(where: string, said: Said[]): Finding[] {
  return said.map((one) => ({ ...one, where }))
}
