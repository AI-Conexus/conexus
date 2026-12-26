/**
 * A source's name with the preposition that agrees with it, "da Agenda Google" and "do Sankhya"
 * (card #2472): `{{system, de}}` in a Portuguese sentence, a capital where it opens one. A feminine
 * connector name goes on this list; every other takes the masculine.
 */
export const FEMININE_SOURCES: ReadonlySet<string> = new Set(['Agenda Google'])

/**
 * Each format's masculine and feminine word. The library keeps a format's name in lower case, so no
 * two may differ only in case: the one that opens a sentence says so in its name.
 */
export const ARTICLES = {
  o: ['o', 'a'],
  oStart: ['O', 'A'],
  de: ['do', 'da'],
  em: ['no', 'na'],
  emStart: ['No', 'Na'],
  a: ['ao', 'à'],
  por: ['pelo', 'pela'],
  este: ['este', 'esta'],
  neste: ['neste', 'nesta'],
} as const

/** A pronoun that stands for the name, so it agrees with it and says it no second time. */
export const PRONOUNS = {
  nele: ['nele', 'nela'],
  dele: ['dele', 'dela'],
} as const
