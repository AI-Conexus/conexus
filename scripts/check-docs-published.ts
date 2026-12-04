// Defect: a page the site publishes writes a placeholder such as <name> outside code, and CommonMark
// reads it as an HTML tag or, with a colon, as a link, so the reader gets a wrong screen text. The
// parser is the one the site builds with, so what it reads as text, code or a comment passes.
// Refusals are proved by planting each one in check-docs-published.test.ts.
// Revalidate by 2027-06-03, or when the site stops reading .md files as CommonMark with GFM.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { splitFrontmatter } from './check-docs-method.ts'
import { publishedDocuments } from './knowledge-index.ts'

const parser = unified().use(remarkParse).use(remarkGfm)
type Node = ReturnType<typeof parser.parse> | ReturnType<typeof parser.parse>['children'][number]

/** An address written between < and > that is meant as one. */
const ADDRESS = /^<(?:https?:|mailto:|[^\s:<>]+@)/

/** The source of each HTML tag and of each autolink whose "scheme" is no address. */
function bare(node: Node, text: string): string[] {
  const start = node.position?.start.offset
  const source = text.slice(start, node.position?.end.offset)
  if (node.type === 'html') return source.startsWith('<!--') ? [] : [source]
  if (node.type === 'link' && source.startsWith('<') && !ADDRESS.test(source)) return [source]
  return 'children' in node ? node.children.flatMap((child) => bare(child, text)) : []
}

/** One line for each, over every document the site publishes. */
export function publishedProblems(root: string): string[] {
  return publishedDocuments(root).flatMap((path) => {
    const text = splitFrontmatter(readFileSync(join(root, path), 'utf8')).body
    return bare(parser.parse(text), text).map((found) => `bare-angle: ${path}: ${found}`)
  })
}
