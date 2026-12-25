import { z } from 'zod'
import { defineOperation } from './operation.ts'
import { edit } from './write.ts'

// Never called: `npm run typecheck` fails if `defineOperation` takes a declaration of a write that
// could overwrite another person's change (card #2350, criterion 2).
const Params = z.object({ id: z.string() })
const State = z.object({ name: z.string() })
const base = {
  id: 'checked',
  summary: 'Never served.',
  path: '/api/checked',
  bodyLimit: 1024,
  success: { status: 204 },
  failures: [],
} as const
const body = z.object({ name: z.string(), seen: z.int() })
const made = edit(State, { params: Params })

export const holds = [
  defineOperation({ ...base, method: 'PUT', ...made }),
  defineOperation({
    ...base,
    method: 'PUT',
    write: { kind: 'command', reason: 'Once.' },
    input: { body },
  }),
  defineOperation({
    ...base,
    method: 'POST',
    write: { kind: 'command', onlyAt: 'seen' },
    input: { body },
  }),
  defineOperation({ ...base, method: 'POST', attemptKey: true, write: { kind: 'command' } }),
  defineOperation({
    ...base,
    method: 'PUT',
    write: { kind: 'last-writer-wins', reason: 'One choice.' },
  }),
]

export function refused(): void {
  // @ts-expect-error: a GET writes nothing.
  defineOperation({ ...base, method: 'GET', write: { kind: 'read' } })
  // @ts-expect-error: the body of an edit is the one edit() makes.
  defineOperation({
    ...base,
    method: 'PUT',
    write: { kind: 'edit', state: State },
    input: { body },
  })
  // @ts-expect-error: an edit declares its state.
  defineOperation({ ...base, method: 'PUT', write: { kind: 'edit' }, input: made.input })
  // @ts-expect-error: an edit takes no attempt key.
  defineOperation({ ...base, method: 'PUT', attemptKey: true, ...made })
  // @ts-expect-error: a write with an attempt key never acts again.
  defineOperation({
    ...base,
    method: 'POST',
    attemptKey: true,
    write: { kind: 'command', again: 'Twice.' },
  })
  // @ts-expect-error: the last write wins only with a reason.
  defineOperation({ ...base, method: 'PUT', write: { kind: 'last-writer-wins' } })
  // @ts-expect-error: a reason says something.
  defineOperation({ ...base, method: 'PUT', write: { kind: 'last-writer-wins', reason: '' } })
  // @ts-expect-error: onlyAt names a field of the body.
  defineOperation({
    ...base,
    method: 'POST',
    write: { kind: 'command', onlyAt: 'revision' },
    input: { body },
  })
  // @ts-expect-error: onlyAt needs a body.
  defineOperation({ ...base, method: 'POST', write: { kind: 'command', onlyAt: 'revision' } })
  // @ts-expect-error: outside says what is written first.
  defineOperation({ ...base, method: 'POST', write: { kind: 'command', outside: '' } })
  // @ts-expect-error: a PUT with a body is an edit, or says why not.
  defineOperation({ ...base, method: 'PUT', write: { kind: 'command' }, input: { body } })
  // @ts-expect-error: a PATCH with a body is an edit, or says why not.
  defineOperation({
    ...base,
    method: 'PATCH',
    write: { kind: 'command', reason: '' },
    input: { body },
  })
}
