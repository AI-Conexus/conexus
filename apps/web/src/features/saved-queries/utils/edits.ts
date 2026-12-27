/**
 * What the panel asks of the editor, which sits in the page beside it and shares no parent with it
 * (web W5): write a table's name at the cursor, put a whole query in place of the text, or start
 * the text over.
 */
export type Edit =
  | { kind: 'write'; text: string }
  | { kind: 'replace'; text: string }
  | { kind: 'start' }

const listeners = new Set<(edit: Edit) => void>()

export function askEdit(edit: Edit): void {
  for (const listener of listeners) listener(edit)
}

/** Listens until the returned function is called. */
export function onEdit(listener: (edit: Edit) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** `text` put where the cursor is, or in place of what is selected: the new text and where the cursor ends. */
export function written(
  current: string,
  at: { start: number; end: number },
  text: string,
): { value: string; cursor: number } {
  return {
    value: current.slice(0, at.start) + text + current.slice(at.end),
    cursor: at.start + text.length,
  }
}
