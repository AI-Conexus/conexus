// Defect: a decision record does not say on its third line whether the decision stands, names a
// successor that has no record, says in its text a successor its Status: line does not (delivery L24),
// or lives outside a module folder of site/modules.json, where the site's tab would not show it.
// Refusals are proved by planting each one in check-docs.test.ts.
// Revalidate by 2027-04-21, or when the Status values in delivery L24 change.
import { basename } from 'node:path'

const DECISION = /^docs\/decisions\/.+\.md$/
const IN_FOLDER = /^docs\/decisions\/([^/]+)\/[^/]+\.md$/
const STATUS_LINE =
  /^Status: (?:Accepted|Proposed|Superseded by \[(\d{4})\]|Accepted \([^()]+\); Proposed \([^()]+\))$/
const SUPERSEDED_BY = /Superseded by\s+\[(\d{4})\]/g

export function isDecision(file: string): boolean {
  return DECISION.test(file)
}

/** The record without its Status: line, which the ceiling does not count. */
export function withoutStatusLine(text: string): string {
  return text
    .split('\n')
    .filter((line, i) => i !== 2 || !STATUS_LINE.test(line))
    .join('\n')
}

function outsideModule(file: string, folders: ReadonlySet<string>): string[] {
  if (folders.has(file.match(IN_FOLDER)?.[1] ?? '')) return []
  return [`decision-outside-module: ${file}: not in a module folder`]
}

export function decisionProblems(
  texts: ReadonlyMap<string, string>,
  folders: ReadonlySet<string>,
): string[] {
  const problems: string[] = []
  const files = [...texts.keys()]
  for (const [file, text] of texts) {
    if (!DECISION.test(file)) continue
    problems.push(...outsideModule(file, folders))
    const lines = text.split('\n')
    const status = lines[2]?.match(STATUS_LINE)
    if (!status) {
      problems.push(`decision-without-status: ${file}: line 3 is not a Status: line`)
      continue
    }
    const successor = status[1]
    if (
      successor !== undefined &&
      !files.some((other) => isDecision(other) && basename(other).startsWith(`${successor}-`))
    ) {
      problems.push(`decision-successor-missing: ${file}: [${successor}] has no record`)
    }
    for (const phrase of lines.slice(3).join('\n').matchAll(SUPERSEDED_BY)) {
      if (phrase[1] !== successor) {
        problems.push(`decision-status-differs: ${file}: ${phrase[0]} against ${lines[2]}`)
      }
    }
  }
  return problems
}
