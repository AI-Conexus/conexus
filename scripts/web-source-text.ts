// What items 17 and 18 of web-deviations.test.ts read through the TypeScript parser, so that a
// comment and the text between JSX tags are no hits.
import ts from 'typescript'

function nodesOf(source: ts.SourceFile): ts.Node[] {
  const found: ts.Node[] = []
  function visit(node: ts.Node): void {
    found.push(node)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

function parse(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
}

const ACCENT = /[àáâãçéêíóôõú]/i

/** The line of each string, or part of a template, that carries a Portuguese accent. */
export function accentedStringLines(file: string, text: string): number[] {
  const source = parse(file, text)
  return nodesOf(source)
    .filter(
      (node) =>
        (ts.isStringLiteral(node) || ts.isTemplateLiteralToken(node)) && ACCENT.test(node.text),
    )
    .map((node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1)
}

function importsFailureText(node: ts.Node): boolean {
  if (!ts.isImportSpecifier(node)) return false
  const from = node.parent.parent.parent.moduleSpecifier
  return (
    ts.isStringLiteral(from) &&
    from.text === '@conexus/contracts' &&
    ['FAILURES', 'phraseOf'].includes((node.propertyName ?? node.name).text)
  )
}

function readsSentence(node: ts.Node): boolean {
  if (ts.isPropertyAccessExpression(node)) return ['phrase', 'action'].includes(node.name.text)
  return (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'phraseOf'
  )
}

/** Whether the file takes a failure's sentence from @conexus/contracts; its `actionKind` and `status` are not one. */
export function readsFailureText(file: string, text: string): boolean {
  const nodes = nodesOf(parse(file, text))
  return nodes.some(importsFailureText) && nodes.some(readsSentence)
}
