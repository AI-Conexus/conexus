// Defect: the method states one rule's sentence in two guides. Founder, 2026-10-21: "1. Sim".
// Refusals are proved by planting each one in check-docs.test.ts.
// Revalidate by 2027-04-21, or when a guide's rule format changes.

export const RULE_DEFINITION = /^- \*\*([CDLSTVWX]\d{1,3})\.\*\*/

export function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length
}

export function withoutFences(text: string): string {
  return text.replace(/^(```|~~~)[\s\S]*?^\1/gm, '')
}

/** The YAML between a document's opening fences, empty without one, and the text after them. */
export function splitFrontmatter(text: string): { header: string; body: string } {
  const match = text.match(/^---\n([\s\S]*?)\n---\n/)
  return { header: match?.[1] ?? '', body: text.slice(match?.[0].length ?? 0) }
}

type Fail = (name: string, file: string, detail: string) => void

/** A rule's sentences: the definition line and its indented continuation, split at each full stop. */
function ruleSentences(text: string): string[] {
  const rules: string[] = []
  let rule: string | undefined
  for (const line of [...text.split('\n'), '']) {
    const continues = rule !== undefined && /^ {2}\S/.test(line)
    if (continues) rule += ` ${line.trim()}`
    else if (rule !== undefined) rules.push(rule)
    if (!continues)
      rule = RULE_DEFINITION.test(line) ? line.replace(RULE_DEFINITION, '') : undefined
  }
  return rules
    .flatMap((each) => each.split(/(?<=[.!?])\s+/))
    .map((sentence) => sentence.replace(/\s+/g, ' ').trim())
    .filter((sentence) => words(sentence) >= SENTENCE_WORDS)
}

/** A sentence shorter than this, such as a founder's dated quote, may repeat. */
const SENTENCE_WORDS = 6

function ruleSentencesTwice(texts: ReadonlyMap<string, string>, fail: Fail) {
  const homes = new Map<string, string>()
  for (const [file, text] of texts) {
    if (!/^(docs\/guides|\.agents\/references)\//.test(file)) continue
    for (const sentence of new Set(ruleSentences(text))) {
      const first = homes.get(sentence)
      if (first === undefined) homes.set(sentence, file)
      else if (first !== file)
        fail('rule-sentence-twice', file, `"${sentence}" is also in ${first}`)
    }
  }
}

/** The problems of the method's own documents, one `name: file: detail` line each. */
export function methodProblems(texts: ReadonlyMap<string, string>): string[] {
  const problems: string[] = []
  const fail: Fail = (name, file, detail) => problems.push(`${name}: ${file}: ${detail}`)
  ruleSentencesTwice(texts, fail)
  return problems
}
